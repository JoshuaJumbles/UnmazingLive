import SwiftUI
import UIKit

/// The picture, and the only animation loop: every frame it works out
/// what the channel is showing right now and moves the layers to match.
struct MazeStage: UIViewRepresentable {
    let client: ChannelClient
    let mazes: MazeStore
    let glow: GlowLink

    func makeUIView(context: Context) -> MazeStageView {
        MazeStageView(client: client, mazes: mazes, glow: glow)
    }

    func updateUIView(_ view: MazeStageView, context: Context) {}
}

/// Where the stage hands its glow to be blurred. Core Animation has no
/// blur of its own to offer, but SwiftUI does: the stage draws the glow
/// solid into `view`, and ContentView blurs that view and adds it on top.
@MainActor
final class GlowLink: ObservableObject {
    let view = UIView()
    @Published var blur: CGFloat = 0
}

struct GlowHost: UIViewRepresentable {
    let link: GlowLink

    func makeUIView(context: Context) -> UIView {
        link.view.isUserInteractionEnabled = false
        return link.view
    }

    func updateUIView(_ view: UIView, context: Context) {}
}

final class MazeStageView: UIView {
    private let client: ChannelClient
    private let mazes: MazeStore
    private let glow: GlowLink
    private var link: CADisplayLink?
    /// What the current layers were built for; rebuilt when any part changes.
    private var built: (maze: PreparedMaze, scheme: ColorScheme, style: MazeStyle, rect: CGRect, animationId: String, dots: Int, layers: MazeLayers)?

    init(client: ChannelClient, mazes: MazeStore, glow: GlowLink) {
        self.client = client
        self.mazes = mazes
        self.glow = glow
        super.init(frame: .zero)
        backgroundColor = ColorScheme.named(nil).background
        isUserInteractionEnabled = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        link?.invalidate()
        link = nil
        guard window != nil else { return }
        link = CADisplayLink(target: self, selector: #selector(tick))
        link?.add(to: .main, forMode: .common)
    }

    @objc private func tick() {
        // Layers are placed exactly each frame; nothing should ease on its own.
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }

        guard let payload = client.payload else { return hide() }
        // Have this maze, and the one after it so the hand-off never waits.
        if let id = payload.mazeId { mazes.load(id) }
        if let id = payload.nextMazeId { mazes.load(id) }
        guard payload.phase != .standby, let id = payload.mazeId, let maze = mazes.peek(id) else { return hide() }

        let duration = payload.phaseEndsAt - payload.phaseStartedAt
        // Hold at the end of a phase until the channel says what comes next.
        let elapsed = min(duration, max(0, client.now() - payload.phaseStartedAt))
        // An animation style this build has never heard of plays in the default.
        let dotsIn = GeneratedLooks.animationDots
        let animationId = [Look.animationId, payload.animationId].compactMap { $0 }.first { dotsIn[$0] != nil }
            ?? GeneratedLooks.defaultAnimationId
        var walk = payload.walk
        if animationId != payload.animationId, animationId == Look.animationId, let dots = dotsIn[animationId] {
            walk = WalkConfig(dotCount: dots, dotDelayMs: walk.dotDelayMs, speedTubesPerSec: walk.speedTubesPerSec)
        }
        let scene = WalkScene.at(maze: maze.maze, phase: payload.phase, elapsedMs: elapsed, durationMs: duration, walk: walk)

        let scheme = ColorScheme.named(Look.schemeId ?? payload.schemeId)
        let style = MazeStyle.named(Look.styleId ?? payload.styleId)
        let rect = bounds.inset(by: safeAreaInsets)
        guard rect.width > 0, rect.height > 0 else { return }

        if built == nil || built!.maze !== maze || built!.scheme !== scheme || built!.style !== style
            || built!.rect != rect || built!.animationId != animationId || built!.dots != scene.walkers.count {
            built?.layers.root.removeFromSuperlayer()
            built?.layers.glow?.removeFromSuperlayer()
            // A new maze is a good moment to hear about new or changed schemes.
            SchemeStore.shared.refresh()
            let layers = MazeLayers(
                prepared: maze, scheme: scheme, style: style, animationId: animationId, in: rect, dotCount: scene.walkers.count
            )
            layer.addSublayer(layers.root)
            if let light = layers.glow { glow.view.layer.addSublayer(light) }
            if glow.blur != layers.glowBlur { glow.blur = layers.glowBlur }
            built = (maze, scheme, style, rect, animationId, scene.walkers.count, layers)
            // The room changes colour with the look, eased across.
            let room = style.room(scheme)
            CATransaction.setCompletionBlock { [weak self] in
                UIView.animate(withDuration: 1.5) { self?.backgroundColor = room }
            }
        }

        built?.layers.update(walkers: scene.walkers)
        built?.layers.root.opacity = Float(scene.opacity)
        built?.layers.glow?.opacity = Float(scene.opacity)
    }

    private func hide() {
        built?.layers.root.opacity = 0
        built?.layers.glow?.opacity = 0
    }
}
