import Foundation

/// Where everything is at one instant of a walk. Ports of walkerDistances
/// (shared/src/walk.ts) and sceneAt (web/src/render/scene.ts): the same
/// arithmetic as the web, so the two show the same thing at the same time.
struct WalkScene {
    /// How far along the walk each dot is: 0 = not set off, length = arrived.
    let walkers: [Double]
    /// 0...1: the maze fading in from, or out into, the background.
    let opacity: Double

    static func at(maze: Maze, phase: WalkPhase, elapsedMs: Double, durationMs: Double, walk: WalkConfig) -> WalkScene {
        let t = min(1, max(0, elapsedMs / max(1, durationMs)))
        let ease = { (x: Double) in x * x * (3 - 2 * x) }
        switch phase {
        case .standby:
            return WalkScene(walkers: distances(maze: maze, elapsedMs: 0, walk: walk), opacity: 0)
        case .intro:
            // Fade in over the first half, then rest unworked.
            return WalkScene(walkers: distances(maze: maze, elapsedMs: 0, walk: walk), opacity: ease(min(1, t * 2)))
        case .walking:
            return WalkScene(walkers: distances(maze: maze, elapsedMs: elapsedMs, walk: walk), opacity: 1)
        case .linger:
            return WalkScene(walkers: distances(maze: maze, elapsedMs: .infinity, walk: walk), opacity: 1)
        case .outro:
            return WalkScene(walkers: distances(maze: maze, elapsedMs: .infinity, walk: walk), opacity: 1 - ease(t))
        }
    }

    static func distances(maze: Maze, elapsedMs: Double, walk: WalkConfig) -> [Double] {
        let unitsPerMs = walk.speedTubesPerSec * maze.tubeWidth / 1000
        return (0..<walk.dotCount).map { i in
            min(maze.length, max(0, (elapsedMs - Double(i) * walk.dotDelayMs) * unitsPerMs))
        }
    }
}
