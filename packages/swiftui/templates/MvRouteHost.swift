import SwiftUI

/// Each sheet owns a navigation stack. Dismissal removes its whole suffix, while a
/// swipe in the navigation stack only removes pages belonging to that presentation.
private struct MvRouteStep: Hashable {
    let index: Int
    let location: String
}

struct MvRouteHost<Page: View>: View {
    @Binding var stack: [String]
    @Namespace private var zoom
    @State private var links = MvZoomLinks()
    let routes: [(String, MvRouteModal?)]
    var offset = 0
    @ViewBuilder let page: (String, Bool, Int) -> Page

    private func style(_ route: String) -> MvRouteModal? {
        routes.first { routeMatches(route: route, pattern: $0.0) }?.1
    }

    var body: some View {
        let boundary = stack.indices.dropFirst().first { style(stack[$0]) != nil } ?? stack.count
        let visible = Array(stack.prefix(boundary))
        let modal = stack.dropFirst(boundary).first
        let steps = visible.enumerated().dropFirst().map { MvRouteStep(index: offset + $0.offset, location: $0.element) }
        let path = Binding(get: { steps }, set: { next in
            if stack == visible { stack = Array(visible.prefix(1)) + next.map(\.location) }
        })
        NavigationStack(path: path) {
            ZStack {
                if let root = visible.first {
                    page(root, false, offset).id(root)
                        .environment(\.mvZoom, MvZoomContext(namespace: zoom, depth: offset, links: links))
                }
            }
            .navigationDestination(for: MvRouteStep.self) { step in
                let key = MvZoomKey(depth: step.index, route: step.location)
                page(step.location, true, step.index)
                    .environment(\.mvZoom, MvZoomContext(namespace: zoom, depth: step.index, links: links))
                    .modifier(MvZoomDestination(source: links.sources[key], namespace: zoom))
            }
        }
        .sheet(isPresented: Binding(get: { modal != nil }, set: { isShown in
            if !isShown, modal != nil, stack.dropFirst(boundary).first == modal { stack = visible }
        })) {
            if let modal, let options = style(modal) {
                let suffix = Binding(get: { Array(stack.dropFirst(boundary)) }, set: { next in
                    if stack.dropFirst(boundary).first == modal { stack = visible + next }
                })
                let host = AnyView(MvRouteHost(stack: suffix, routes: routes, offset: offset + boundary, page: page))
                    .id(modal)
                #if os(iOS)
                let indicator: Visibility = options.grabber.map { $0 ? .visible : .hidden } ?? .automatic
                if options.medium {
                    host.presentationDetents([.medium, .large]).presentationDragIndicator(indicator)
                } else if options.large {
                    host.presentationDetents([.large]).presentationDragIndicator(indicator)
                } else {
                    host.presentationDragIndicator(indicator)
                }
                #else
                host
                #endif
            }
        }
    }
}

struct MvRouteModal {
    var large: Bool
    var grabber: Bool?
    var medium = false
}
