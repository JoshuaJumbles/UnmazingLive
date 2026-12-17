import Foundation

enum Endpoints {
    /// `-api http://localhost:8789` as a launch argument points a
    /// development run at a local worker.
    static let api: URL = {
        #if DEBUG
        if let local = UserDefaults.standard.string(forKey: "api").flatMap(URL.init(string:)) { return local }
        #endif
        return URL(string: "https://api.unmazing.live")!
    }()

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
        parts.scheme = parts.scheme == "http" ? "ws" : "wss"
        return parts.url!
    }

    /// The published colour schemes, colours and all.
    static let schemes = api.appendingPathComponent("schemes")

    static func maze(_ id: String) -> URL {
        api.appendingPathComponent("mazes").appendingPathComponent("\(id).json")
    }
}

/// This device's own choice of look, which wins over whatever the channel
/// plays: `-style neon -animation gradient -scheme tide` as launch
/// arguments. The same as the website's ?style=, ?animation= and ?scheme=.
enum Look {
    static let styleId = UserDefaults.standard.string(forKey: "style")
    static let animationId = UserDefaults.standard.string(forKey: "animation")
    static let schemeId = UserDefaults.standard.string(forKey: "scheme")
}
