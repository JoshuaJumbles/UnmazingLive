import CoreGraphics
import Foundation

/// A maze record, as served from the worker's /mazes/<id>.json; see shared/src/maze.ts.
/// Everything placed along the walk is an arc-length distance from the
/// start of `points`.
struct Maze: Decodable {
    struct Room: Decodable {
        let x: Double
        let y: Double
        let r: Double
        let rOuter: Double
        let s: Double?
    }

    struct Bounds: Decodable {
        let x: Double
        let y: Double
        let width: Double
        let height: Double
        let drawn: Bool
        let strokeWidth: Double
    }

    let id: String
    let width: Double
    let height: Double
    let tubeWidth: Double
    let wallWidth: Double
    let length: Double
    let closed: Bool
    /// Flat [x0, y0, x1, y1, ...] polyline of the whole walk.
    let points: [Double]
    /// [s0, s1] spans that pass over another part of the walk. On a closed
    /// walk a span may run past `length` (it straddles the seam).
    let crossings: [[Double]]
    let rooms: [Room]
    let bounds: Bounds?
    let cells: [[Double]]
}

/// A maze plus the lookup needed to find places along its walk.
final class PreparedMaze {
    let maze: Maze
    let count: Int
    /// cum[i] = arc length from the start of the walk to point i.
    let cum: [Double]

    init(_ maze: Maze) {
        self.maze = maze
        count = maze.points.count / 2
        var cum = [Double](repeating: 0, count: count)
        for i in 1..<max(count, 1) {
            let dx = maze.points[i * 2] - maze.points[i * 2 - 2]
            let dy = maze.points[i * 2 + 1] - maze.points[i * 2 - 1]
            cum[i] = cum[i - 1] + (dx * dx + dy * dy).squareRoot()
        }
        self.cum = cum
    }

    /// Index of the last point at or before distance `s`.
    private func index(at s: Double) -> Int {
        var lo = 0
        var hi = count - 1
        while lo < hi {
            let mid = (lo + hi + 1) >> 1
            if cum[mid] <= s { lo = mid } else { hi = mid - 1 }
        }
        return min(lo, count - 2)
    }

    /// The point at distance `s` along the walk, in maze coordinates.
    func point(at s: Double) -> CGPoint {
        let p = maze.points
        let i = index(at: s)
        let span = cum[i + 1] - cum[i]
        let t = span > 0 ? min(1, max(0, (s - cum[i]) / span)) : 0
        return CGPoint(x: p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t, y: p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t)
    }

    /// Adds the stretch of the walk between distances `a` and `b` to `path`.
    func trace(_ path: CGMutablePath, from a: Double, to b: Double, using place: CGAffineTransform) {
        let p = maze.points
        path.move(to: point(at: a), transform: place)
        let last = index(at: b)
        var i = index(at: a) + 1
        while i <= last {
            path.addLine(to: CGPoint(x: p[i * 2], y: p[i * 2 + 1]), transform: place)
            i += 1
        }
        path.addLine(to: point(at: b), transform: place)
    }
}
