import Foundation

enum Endpoints {
    static let api = URL(string: "https://api.unmazing.live")!

    /// The channel to watch. `-channel debug` as a launch argument (set in
    /// the Xcode scheme) points a development run at a test channel.
    static var channelId: String {
        UserDefaults.standard.string(forKey: "channel") ?? "main"
    }

    static func channel(_ id: String, _ route: String) -> URL {
        api.appendingPathComponent("channels").appendingPathComponent(id).appendingPathComponent(route)
    }

    static func socket(_ id: String) -> URL {
        var parts = URLComponents(url: channel(id, "ws"), resolvingAgainstBaseURL: false)!
        parts.scheme = "wss"
        return parts.url!
    }

    /// The published colour schemes, colours and all.
    static let schemes = api.appendingPathComponent("schemes")

    static func maze(_ id: String) -> URL {
        api.appendingPathComponent("mazes").appendingPathComponent("\(id).json")
    }
}
