import Foundation

/// The colour schemes this app knows: the ones it was built with, replaced
/// and added to by whatever the service has published. Drawing never waits
/// on the network, and the last list fetched is kept on disk, so a scheme
/// seen once still plays offline. New schemes reach the app without an
/// update.
@MainActor
final class SchemeStore {
    static let shared = SchemeStore()

    private var data: [String: SchemeData] = [:]
    private var schemes: [String: ColorScheme] = [:]
    private var askedAt = Date.distantPast
    private var asking = false

    /// Not asked again sooner than this, however often it is prompted.
    private static let askAgain: TimeInterval = 30

    private static let saved = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("schemes.json")

    private init() {
        adopt(GeneratedLooks.schemes)
        if let body = try? Data(contentsOf: Self.saved), let list = Self.decode(body) { adopt(list) }
        refresh()
    }

    /// The scheme with this id, or the default while it is unknown.
    func scheme(_ id: String?) -> ColorScheme {
        if let id, let scheme = schemes[id] { return scheme }
        if id != nil { refresh() }
        return schemes[GeneratedLooks.defaultSchemeId]!
    }

    /// Fetches the published schemes. Safe to call often.
    func refresh() {
        guard !asking, Date().timeIntervalSince(askedAt) > Self.askAgain else { return }
        asking = true
        askedAt = Date()
        Task {
            defer { asking = false }
            guard let (body, response) = try? await URLSession.shared.data(from: Endpoints.schemes),
                  (response as? HTTPURLResponse)?.statusCode == 200,
                  let list = Self.decode(body)
            else { return }
            adopt(list)
            try? body.write(to: Self.saved, options: .atomic)
        }
    }

    /// Takes these schemes over the ones held under the same ids. A scheme
    /// whose colours have not changed keeps its object, so a stage showing
    /// it is not rebuilt.
    private func adopt(_ list: [SchemeData]) {
        for entry in list where data[entry.id] != entry {
            data[entry.id] = entry
            schemes[entry.id] = ColorScheme(entry)
        }
    }

    private struct Listing: Decodable {
        let schemes: [SchemeData]
    }

    /// The schemes in a response, leaving out any that are not whole.
    private nonisolated static func decode(_ body: Data) -> [SchemeData]? {
        guard let listing = try? JSONDecoder().decode(Listing.self, from: body) else { return nil }
        return listing.schemes.filter { $0.trail.count == 3 && $0.dots.count == 3 }
    }
}
