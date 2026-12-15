import Foundation

/// Mazes, fetched from the channel worker as they are needed and kept: in memory
/// for this run, and on disk so a maze seen once still plays offline.
/// New mazes reach the app without an update.
@MainActor
final class MazeStore {
    private var ready: [String: PreparedMaze] = [:]
    private var loading: Set<String> = []

    /// The maze if it has arrived; never waits.
    func peek(_ id: String) -> PreparedMaze? { ready[id] }

    /// Starts fetching a maze unless it is here or on its way.
    func load(_ id: String) {
        guard ready[id] == nil, !loading.contains(id) else { return }
        loading.insert(id)
        Task {
            let maze = await Self.fetch(id)
            loading.remove(id)
            if let maze { ready[id] = maze }
        }
    }

    private nonisolated static func fetch(_ id: String) async -> PreparedMaze? {
        let saved = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("maze-\(id).json")
        var data: Data?
        if let (body, response) = try? await URLSession.shared.data(from: Endpoints.maze(id)),
           (response as? HTTPURLResponse)?.statusCode == 200 {
            data = body
            try? body.write(to: saved, options: .atomic)
        } else {
            data = try? Data(contentsOf: saved)
        }
        guard let data, let maze = try? JSONDecoder().decode(Maze.self, from: data), maze.points.count >= 4 else {
            return nil
        }
        return PreparedMaze(maze)
    }
}
