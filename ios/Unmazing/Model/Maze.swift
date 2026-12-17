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

    /// One separate path of a maze that has several. They are stored in
    /// walking order, end to end: the next begins, somewhere else on the
    /// maze, at the distance where the last one finished.
    struct Loop: Decodable {
        /// Index of its first point in `points`, and how many it has.
        let start: Int
        let count: Int
        /// Distance along the whole walk at which it begins.
        let s: Double
        let length: Double
        let closed: Bool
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
    /// Present only when there is more than one; see `PreparedMaze.loops`.
    let loops: [Loop]?
    /// [s0, s1] spans that pass over another part of the walk. On a closed
    /// loop a span may run past the loop's end (it straddles the seam, and
    /// carries on from the loop's start).
    let crossings: [[Double]]
    /// For each crossing, the span it passes over, in the same form. The
    /// over-strand is drawn only where it lies on that span, and the
    /// crossings are then in drawing order, later on top. Absent from mazes
    /// exported before TubeTiles cut its crossings this way.
    let unders: [[Double]]?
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
    /// The maze's separate paths in walking order; most mazes have just one.
    let loops: [Maze.Loop]
    /// The first point of every loop: no line leads to it from the point before.
    private let starts: Set<Int>

    init(_ maze: Maze) {
        self.maze = maze
        count = maze.points.count / 2
        loops = maze.loops ?? [Maze.Loop(start: 0, count: count, s: 0, length: maze.length, closed: maze.closed)]
        starts = Set(loops.map(\.start))
        var cum = [Double](repeating: 0, count: count)
        for (n, loop) in loops.enumerated() {
            let points = loop.start..<min(count, loop.start + loop.count)
            guard points.count > 1 else { continue }
            cum[loop.start] = loop.s
            for i in points.dropFirst() {
                let dx = maze.points[i * 2] - maze.points[i * 2 - 2]
                let dy = maze.points[i * 2 + 1] - maze.points[i * 2 - 1]
                cum[i] = cum[i - 1] + (dx * dx + dy * dy).squareRoot()
            }
            // Points are stored rounded, so a loop can measure a hair off
            // its length. Settle that within the loop: the next one starts
            // exactly where this one ends.
            if maze.loops != nil {
                let end = n + 1 < loops.count ? loops[n + 1].s : maze.length
                let measured = cum[points.upperBound - 1] - loop.s
                for i in points.dropFirst() where measured > 0 {
                    cum[i] = min(end, loop.s + (cum[i] - loop.s) * (end - loop.s) / measured)
                }
            }
        }
        self.cum = cum
    }

    /// Where the loop holding distance `s` begins and ends.
    func loopSpan(at s: Double) -> ClosedRange<Double> {
        let n = loops.lastIndex { $0.s <= s } ?? 0
        return loops[n].s...(n + 1 < loops.count ? loops[n + 1].s : maze.length)
    }

    /// The loop holding distance `s`: where it begins and ends, and whether
    /// its end joins up with its beginning.
    func loop(at s: Double) -> (span: ClosedRange<Double>, closed: Bool) {
        (loopSpan(at: s), loops[loops.lastIndex { $0.s <= s } ?? 0].closed)
    }

    /// A crossing's span as stretches of the walk: two when it straddles the
    /// seam where its loop starts.
    func pieces(of span: [Double]) -> [ClosedRange<Double>] {
        guard span.count == 2 else { return [] }
        let from = max(0, span[0])
        let loop = loopSpan(at: from)
        if span[1] > loop.upperBound {
            return [
                from...loop.upperBound,
                loop.lowerBound...min(loop.upperBound, loop.lowerBound + span[1] - loop.upperBound),
            ]
        }
        return span[1] > from ? [from...span[1]] : []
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
            if starts.contains(i) {
                // `b` is where a loop ends: the next one is not part of this.
                if cum[i] >= b { return }
                path.move(to: CGPoint(x: p[i * 2], y: p[i * 2 + 1]), transform: place)
                i += 1
                continue
            }
            path.addLine(to: CGPoint(x: p[i * 2], y: p[i * 2 + 1]), transform: place)
            i += 1
        }
        path.addLine(to: point(at: b), transform: place)
    }
}
