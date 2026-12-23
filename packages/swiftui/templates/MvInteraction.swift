import SwiftUI

struct MvPressStyle: ButtonStyle {
    var dims = true
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(enabled || !dims ? (configuration.isPressed ? 0.65 : 1) : 0.38)
    }
}

struct MvFieldFocus: ViewModifier {
    let requested: Bool?
    let onFocus: () -> Void
    let onBlur: () -> Void
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content.focused($focused)
            .onChange(of: requested, initial: true) { _, next in
                if let next, next != focused { focused = next }
            }
            .onChange(of: focused) { _, next in
                if next { onFocus() } else { onBlur() }
            }
    }
}

struct MvMaxWidth: ViewModifier {
    let fraction: CGFloat

    private struct Cap: Layout {
        let fraction: CGFloat
        func proposal(_ offered: ProposedViewSize) -> ProposedViewSize {
            ProposedViewSize(width: offered.width.flatMap { $0.isFinite ? $0 * fraction : nil }, height: offered.height)
        }
        func sizeThatFits(proposal offered: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            let limit = proposal(offered)
            let size = subviews[0].sizeThatFits(limit)
            return CGSize(width: min(size.width, limit.width ?? size.width), height: size.height)
        }
        func placeSubviews(in bounds: CGRect, proposal offered: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            subviews[0].place(at: bounds.origin, anchor: .topLeading, proposal: proposal(offered))
        }
    }

    func body(content: Content) -> some View { Cap(fraction: fraction) { content }.clipped() }
}

struct MvNavigationFocus: ViewModifier {
    @AccessibilityFocusState private var focused: Bool
    func body(content: Content) -> some View {
        content.accessibilityFocused($focused).onAppear { focused = true }
    }
}
