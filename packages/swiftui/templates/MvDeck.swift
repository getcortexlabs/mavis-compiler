import SwiftUI

/// Views of which one is shown at a time. The others stay as they were left, out of sight and
/// out of reach, as the tabs of the system are: on a phone this is its tabs with no bar. A Mac
/// always draws that bar, so there they are laid one over another and only one is seen.
struct MvDeck<Content: View>: View {
    let shown: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        #if os(iOS)
        TabView(selection: .constant(shown)) {
            content()
        }
        #else
        ZStack {
            content()
        }
        .environment(\.mvShown, shown)
        #endif
    }
}

extension View {
    /// One of the views of a deck, by the name that shows it.
    func mvDeckItem(_ id: String) -> some View {
        #if os(iOS)
        toolbar(.hidden, for: .tabBar).tag(id)
        #else
        modifier(MvDeckItem(id: id))
        #endif
    }
}

#if !os(iOS)
private struct MvShown: EnvironmentKey {
    static let defaultValue = ""
}

private extension EnvironmentValues {
    var mvShown: String {
        get { self[MvShown.self] }
        set { self[MvShown.self] = newValue }
    }
}

private struct MvDeckItem: ViewModifier {
    let id: String
    @Environment(\.mvShown) private var shown

    func body(content: Content) -> some View {
        content
            .opacity(shown == id ? 1 : 0)
            .allowsHitTesting(shown == id)
            .accessibilityHidden(shown != id)
    }
}
#endif
