import UIKit

/// A colour scheme, ready to draw with; see shared/src/scheme.ts.
final class ColorScheme {
    let id: String
    let background: UIColor
    let wall: UIColor
    let path: UIColor
    let cell: UIColor
    let trail: [UIColor]
    let dots: [UIColor]
    /// What the gradient animation runs through.
    let gradient: [UIColor]

    init(_ data: SchemeData) {
        id = data.id
        background = UIColor(css: data.background)
        wall = UIColor(css: data.wall)
        path = UIColor(css: data.path)
        cell = UIColor(css: data.cell)
        trail = data.trail.map(UIColor.init(css:))
        dots = data.dots.map(UIColor.init(css:))
        gradient = (data.gradient ?? data.trail).map(UIColor.init(css:))
    }

    /// The scheme with this id, or the default while it is unknown: a
    /// scheme published a moment ago plays in a look this build knows until
    /// the list arrives. See SchemeStore.
    @MainActor static func named(_ id: String?) -> ColorScheme {
        SchemeStore.shared.scheme(id)
    }
}

/// How one style draws, as settings for MazeLayers. A port of
/// web/src/render/styles.ts; widths are in maze units.
final class MazeStyle {
    let id: String
    let room: (ColorScheme) -> UIColor
    let lineWidth: (Maze) -> Double
    /// Whether the whole path sits on a wall-coloured outline.
    let walled: Bool
    /// What an over-strand is backed with, so the strand beneath reads as
    /// passing under it.
    let backingWidth: (Maze) -> Double
    let backing: (ColorScheme) -> UIColor
    /// Width of the soft light a trail gives off, or nil for none.
    let glowWidth: ((Maze) -> Double)?
    /// Whether the tiling and frame behind the maze are drawn.
    let tiling: Bool
    /// Rooms as solid discs, or as rings.
    let ringRooms: Bool
    let dotRadius: (Maze) -> Double

    private init(
        id: String, room: @escaping (ColorScheme) -> UIColor, lineWidth: @escaping (Maze) -> Double, walled: Bool,
        backingWidth: @escaping (Maze) -> Double, backing: @escaping (ColorScheme) -> UIColor,
        glowWidth: ((Maze) -> Double)?, tiling: Bool, ringRooms: Bool, dotRadius: @escaping (Maze) -> Double
    ) {
        self.id = id
        self.room = room
        self.lineWidth = lineWidth
        self.walled = walled
        self.backingWidth = backingWidth
        self.backing = backing
        self.glowWidth = glowWidth
        self.tiling = tiling
        self.ringRooms = ringRooms
        self.dotRadius = dotRadius
    }

    /// Fat tubes with black walls, weaving over and under each other.
    static let tube = MazeStyle(
        id: "tube", room: { $0.background }, lineWidth: { $0.tubeWidth }, walled: true,
        backingWidth: { $0.wallWidth }, backing: { $0.wall }, glowWidth: nil, tiling: true, ringRooms: false,
        dotRadius: { $0.tubeWidth * 0.62 }
    )

    /// Thin lines in a dark room; walked stretches light up and glow.
    static let neon = MazeStyle(
        id: "neon", room: { $0.wall }, lineWidth: { $0.tubeWidth * 0.3 }, walled: false,
        backingWidth: { $0.tubeWidth * 0.95 }, backing: { $0.wall }, glowWidth: { $0.tubeWidth * 0.9 }, tiling: false,
        ringRooms: true, dotRadius: { $0.tubeWidth * 0.42 }
    )

    private static let all = [tube, neon]

    /// The style with this id, or the default; see ColorScheme.named.
    static func named(_ id: String?) -> MazeStyle {
        all.first { $0.id == id } ?? tube
    }
}

extension UIColor {
    /// "#rrggbb" or "rgba(r, g, b, a)", the two forms the schemes use.
    convenience init(css: String) {
        if css.hasPrefix("#"), let value = UInt32(css.dropFirst(), radix: 16) {
            self.init(
                red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
                blue: CGFloat(value & 0xFF) / 255, alpha: 1
            )
            return
        }
        let parts = css.drop { $0 != "(" }.dropFirst().prefix { $0 != ")" }
            .split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
        if parts.count >= 3 {
            self.init(
                red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, alpha: parts.count > 3 ? parts[3] : 1
            )
        } else {
            self.init(white: 0.5, alpha: 1)
        }
    }
}
