import Foundation

/// How a maze gets walked. Sent on every snapshot; see shared/src/walk.ts.
struct WalkConfig: Decodable, Equatable {
    let dotCount: Int
    let dotDelayMs: Double
    let speedTubesPerSec: Double
}

enum WalkPhase: String, Decodable {
    case standby, intro, walking, linger, outro
}

/// What the channel says it is showing; see shared/src/snapshot.ts. All
/// times are milliseconds since 1970 on the channel's clock.
struct ChannelPayload: Decodable, Equatable {
    let channelId: String
    let phase: WalkPhase
    let phaseStartedAt: Double
    let phaseEndsAt: Double
    let mazeId: String?
    let nextMazeId: String?
    /// Absent from channels saved before looks existed.
    let styleId: String?
    /// Absent from channels saved before animation styles existed. The dots
    /// it calls for are already in `walk`.
    let animationId: String?
    let schemeId: String?
    let walk: WalkConfig
    let walkNumber: Int
    let sentAt: Double
}
