import SwiftUI

/// The whole app is one screen: the maze being walked, edge to edge.
struct ContentView: View {
    @StateObject private var client = ChannelClient(channelId: Endpoints.channelId)
    @State private var mazes = MazeStore()
    @StateObject private var glow = GlowLink()
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            MazeStage(client: client, mazes: mazes, glow: glow)
                .ignoresSafeArea()
            // The trails' light: drawn solid by the stage, softened and added here.
            GlowHost(link: glow)
                .blur(radius: glow.blur)
                .blendMode(.screen)
                .ignoresSafeArea()
                .allowsHitTesting(false)
            // Until the channel answers there is nothing to draw.
            if client.payload == nil {
                Text("UNMAZING")
                    .font(.system(size: 13, weight: .medium))
                    .tracking(4)
                    .foregroundStyle(Color(white: 0.42))
            }
        }
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .onChange(of: scenePhase, initial: true) { _, phase in
            let watching = phase == .active
            if watching { client.resume() } else { client.pause() }
            // Something to watch, not to operate: don't let the screen sleep.
            UIApplication.shared.isIdleTimerDisabled = watching
        }
    }
}

#Preview {
    ContentView()
}
