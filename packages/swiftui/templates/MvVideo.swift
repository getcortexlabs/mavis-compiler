import AVKit
import SwiftUI

/// A video with the platform's controls, which keeps its player while its address stays the same.
struct MvVideo: View {
    let source: String
    @State private var player: AVPlayer?
    @State private var playing = ""

    var body: some View {
        VideoPlayer(player: player)
            .onAppear { prepare() }
            .onChange(of: source) { prepare() }
            .onDisappear { player?.pause() }
    }

    private func prepare() {
        guard playing != source, let url = URL(string: source) else { return }
        playing = source
        player = AVPlayer(url: url)
    }
}
