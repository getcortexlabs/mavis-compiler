import SwiftUI

/// A marker inside the scroll content observes the enclosing native viewport.
/// Saved positions are in points, relative to the start of the content.
struct MvPageScroll: View {
    let entry: String
    let key: String
    var statusBoundary: Double? = nil
    @State private var light = true

    var body: some View {
        MvScrollMarker(position: MvScrollPosition(entry, key, statusBoundary.map { boundary in { offset, maximum in
            // For short pages the last possible scroll position is the boundary.
            let next = maximum <= 0 || offset + 0.5 < min(boundary, maximum)
            if light != next { light = next }
        } }))
            .id(entry)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            #if os(iOS)
            .preference(key: MvStatusStyle.self, value: statusBoundary == nil ? nil : light)
            #endif
    }
}

#if os(iOS)
private enum MvStatusStyle: PreferenceKey {
    static var defaultValue: Bool? { nil }
    static func reduce(value: inout Bool?, nextValue: () -> Bool?) {
        value = nextValue() ?? value
    }
}

struct MvScrollStatus: ViewModifier {
    @State private var light = true

    func body(content: Content) -> some View {
        content.clipped()
            .onPreferenceChange(MvStatusStyle.self) { light = $0 ?? true }
            .background(light ? Color.black : Color.white, ignoresSafeAreaEdges: .top)
            .preferredColorScheme(light ? .dark : .light)
    }
}
#endif

@MainActor
private final class MvScrollPosition {
    let entry: String
    let key: String
    private var pending: Double?
    private var previous: Double
    private var saving: Task<Void, Never>?

    var observe: ((Double, Double) -> Void)?

    init(_ entry: String, _ key: String, _ observe: ((Double, Double) -> Void)?) {
        self.observe = observe
        self.entry = entry
        self.key = key
        let saved = RouterStore.shared.history.readOffset(entry, key) ?? 0
        pending = saved > 0 ? saved : nil
        previous = saved
    }

    func update(_ offset: Double, maximum: Double, move: (Double) -> Void) {
        guard maximum >= 0 else { return }
        observe?(pending ?? offset, maximum)
        if let target = pending {
            guard target <= maximum + 0.5 else { return }
            pending = nil
            move(min(target, maximum))
            return
        }
        let next = min(max(offset, 0), maximum)
        guard abs(next - previous) > 0.25 else { return }
        previous = next
        RouterStore.shared.history.writeOffset(entry, key, next)
        saving?.cancel()
        saving = Task { @MainActor in
            do { try await Task.sleep(for: .milliseconds(180)) } catch { return }
            RouterStore.shared.persist()
        }
    }
}

#if canImport(UIKit)
import UIKit

private struct MvScrollMarker: UIViewRepresentable {
    let position: MvScrollPosition

    func makeUIView(context: Context) -> Marker {
        let view = Marker()
        view.position = position
        return view
    }

    func updateUIView(_ uiView: Marker, context: Context) {
        uiView.position?.observe = position.observe
    }

    final class Marker: UIView {
        var position: MvScrollPosition?
        private var observations: [NSKeyValueObservation] = []

        override func didMoveToWindow() {
            super.didMoveToWindow()
            observations.removeAll()
            guard window != nil else { return }
            var parent = superview
            while let view = parent, !(view is UIScrollView) { parent = view.superview }
            guard let scroll = parent as? UIScrollView else { return }
            observations = [
                scroll.observe(\.contentSize) { [weak self] view, _ in
                    Task { @MainActor in self?.measure(view) }
                },
                scroll.observe(\.bounds) { [weak self] view, _ in
                    Task { @MainActor in self?.measure(view) }
                },
            ]
            Task { @MainActor [weak self] in self?.measure(scroll) }
        }

        private func measure(_ scroll: UIScrollView) {
            guard window != nil, scroll.bounds.height > 0 else { return }
            let inset = scroll.adjustedContentInset
            let maximum = scroll.contentSize.height + inset.top + inset.bottom - scroll.bounds.height
            position?.update(scroll.contentOffset.y + inset.top, maximum: maximum) { target in
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: target - inset.top), animated: false)
            }
        }
    }
}
#elseif canImport(AppKit)
import AppKit

private struct MvScrollMarker: NSViewRepresentable {
    let position: MvScrollPosition

    func makeNSView(context: Context) -> Marker {
        let view = Marker()
        view.position = position
        return view
    }

    func updateNSView(_ nsView: Marker, context: Context) {}

    final class Marker: NSView {
        var position: MvScrollPosition?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            let center = NotificationCenter.default
            center.removeObserver(self)
            guard window != nil, let scroll = enclosingScrollView, let document = scroll.documentView else { return }
            scroll.contentView.postsBoundsChangedNotifications = true
            document.postsFrameChangedNotifications = true
            center.addObserver(self, selector: #selector(measure), name: NSView.boundsDidChangeNotification, object: scroll.contentView)
            center.addObserver(self, selector: #selector(measure), name: NSView.frameDidChangeNotification, object: document)
            Task { @MainActor [weak self] in self?.measure() }
        }

        @objc private func measure() {
            guard let scroll = enclosingScrollView, let document = scroll.documentView else { return }
            let clip = scroll.contentView
            let maximum = document.frame.height - clip.bounds.height
            let offset = document.isFlipped ? clip.bounds.minY : maximum - clip.bounds.minY
            position?.update(offset, maximum: maximum) { target in
                clip.scroll(to: CGPoint(x: clip.bounds.minX, y: document.isFlipped ? target : maximum - target))
                scroll.reflectScrolledClipView(clip)
            }
        }
    }
}
#endif
