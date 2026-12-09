import Foundation

/// A live connection to one channel. Holds the channel's latest snapshot
/// and the offset between this device's clock and the channel's, which
/// together are all a renderer needs: see `now()`.
///
/// A port of web/src/lib/channelConnection.ts. The socket delivers a
/// snapshot on connect and on every change; if it drops, the last snapshot
/// keeps playing while this reconnects.
@MainActor
final class ChannelClient: ObservableObject {
    @Published private(set) var payload: ChannelPayload?
    @Published private(set) var connected = false

    private let channelId: String
    private let session = URLSession(configuration: .default)
    private var socket: URLSessionWebSocketTask?
    private var offsetMs: Double = 0
    private var retryDelay: TimeInterval = 0.5
    private var retry: Task<Void, Never>?
    private var watcher: Timer?
    private var lastPingAt = Date()
    private var lastRefetchAt = Date.distantPast
    private var running = false

    /// How long past a phase's end before asking again what is happening.
    private let overdueMs = 2_500.0
    private let pingEvery: TimeInterval = 30

    init(channelId: String) {
        self.channelId = channelId
    }

    /// The channel's clock, in milliseconds since 1970.
    func now() -> Double {
        Date().timeIntervalSince1970 * 1000 + offsetMs
    }

    /// Call when the app comes to the front.
    func resume() {
        running = true
        if socket == nil { connect() }
        // A phase may have changed while the app was suspended.
        refetch()
        watcher?.invalidate()
        watcher = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.watch() }
        }
    }

    /// Call when the app leaves the front.
    func pause() {
        running = false
        watcher?.invalidate()
        watcher = nil
        retry?.cancel()
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        connected = false
    }

    private func connect() {
        guard running else { return }
        let task = session.webSocketTask(with: Endpoints.socket(channelId))
        socket = task
        lastPingAt = Date()
        task.resume()
        listen(to: task)
    }

    private func listen(to task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.socket === task else { return }
                switch result {
                case .success(let message):
                    self.connected = true
                    self.retryDelay = 0.5
                    if case .string(let text) = message, text != "pong" { self.decode(Data(text.utf8)) }
                    self.listen(to: task)
                case .failure:
                    self.dropped()
                }
            }
        }
    }

    private func dropped() {
        socket = nil
        connected = false
        guard running else { return }
        let delay = retryDelay
        retryDelay = min(retryDelay * 2, 8)
        retry = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            if !Task.isCancelled { self?.connect() }
        }
    }

    private func decode(_ data: Data) {
        guard let next = try? JSONDecoder().decode(ChannelPayload.self, from: data) else { return }
        // A REST answer and a broadcast can cross; never step backwards.
        if let payload, next.sentAt < payload.sentAt { return }
        offsetMs = next.sentAt - Date().timeIntervalSince1970 * 1000
        payload = next
    }

    private func refetch() {
        guard Date().timeIntervalSince(lastRefetchAt) > 2 else { return }
        lastRefetchAt = Date()
        Task {
            guard let (data, response) = try? await session.data(from: Endpoints.channel(channelId, "snapshot")),
                  (response as? HTTPURLResponse)?.statusCode == 200 else { return }
            decode(data)
        }
    }

    private func watch() {
        if let payload, payload.phase != .standby, now() > payload.phaseEndsAt + overdueMs { refetch() }
        if let socket, connected, Date().timeIntervalSince(lastPingAt) > pingEvery {
            lastPingAt = Date()
            // Answered at the edge without waking the channel.
            socket.send(.string("ping")) { _ in }
        }
    }
}
