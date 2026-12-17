import SwiftUI

/// Each navigation stack owns its own namespace. A link on a nested page
/// cannot steal the source of a previous push to the same location.
struct MvZoomKey: Hashable {
    let depth: Int
    let route: String
}

struct MvZoomID: Hashable {
    let key: MvZoomKey
    let tag: String
}

@MainActor
final class MvZoomLinks {
    var sources: [MvZoomKey: MvZoomID] = [:]
}

struct MvZoomContext {
    let namespace: Namespace.ID
    let depth: Int
    let links: MvZoomLinks
}

private enum MvZoomEnvironment: EnvironmentKey {
    static let defaultValue: MvZoomContext? = nil
}

extension EnvironmentValues {
    var mvZoom: MvZoomContext? {
        get { self[MvZoomEnvironment.self] }
        set { self[MvZoomEnvironment.self] = newValue }
    }
}

struct MvZoomSource: ViewModifier {
    let route: String
    let tag: String
    @Environment(\.mvZoom) private var scope
    @Environment(\.accessibilityReduceMotion) private var reduced

    func body(content: Content) -> some View {
        #if os(iOS)
        if #available(iOS 18.0, *), let scope, !reduced, !tag.isEmpty {
            let key = MvZoomKey(depth: scope.depth + 1, route: route)
            let id = MvZoomID(key: key, tag: tag)
            content.matchedTransitionSource(id: id, in: scope.namespace)
                .onChange(of: id, initial: true) { old, next in
                    if scope.links.sources[old.key] == old { scope.links.sources[old.key] = nil }
                    scope.links.sources[next.key] = next
                }
                .onDisappear {
                    if scope.links.sources[key] == id { scope.links.sources[key] = nil }
                }
        } else { content }
        #else
        content
        #endif
    }
}

struct MvZoomDestination: ViewModifier {
    // Keep the source ID for the interactive pop even when the card disappears.
    @State var source: MvZoomID?
    let namespace: Namespace.ID
    @Environment(\.accessibilityReduceMotion) private var reduced

    func body(content: Content) -> some View {
        #if os(iOS)
        if #available(iOS 18.0, *), let source, !reduced {
            content.navigationTransition(.zoom(sourceID: source, in: namespace))
        } else { content }
        #else
        content
        #endif
    }
}
