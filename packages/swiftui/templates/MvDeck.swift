import SwiftUI

/// Views of which one is shown at a time. The others stay as they were left, out of sight and
/// out of reach, as the tabs of the system are: this is its tabs with no bar.
struct MvDeck<Content: View>: View {
    let shown: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        TabView(selection: .constant(shown)) {
            content()
        }
    }
}

extension View {
    /// One of the views of a deck, by the name that shows it.
    func mvDeckItem(_ id: String) -> some View {
        toolbar(.hidden, for: .tabBar).tag(id)
    }
}
