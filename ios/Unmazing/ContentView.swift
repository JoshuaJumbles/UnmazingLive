import SwiftUI

/// The whole app is one screen: the maze being walked, edge to edge.
struct ContentView: View {
    var body: some View {
        ZStack {
            Color(red: 0x17 / 255, green: 0x17 / 255, blue: 0x1A / 255)
                .ignoresSafeArea()
            Text("UNMAZING")
                .font(.system(size: 13, weight: .medium))
                .tracking(4)
                .foregroundStyle(Color(white: 0.42))
        }
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        // Something to watch, not to operate: don't let the screen sleep.
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
    }
}

#Preview {
    ContentView()
}
