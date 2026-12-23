import SwiftUI

/// As wide as what it holds, and no wider than the room there is: text goes on to another line.
struct MvHug: ViewModifier {
    func body(content: Content) -> some View { MvHugLayout { content } }
}

private struct MvHugLayout: Layout {
    private func fitted(_ view: LayoutSubview, _ given: ProposedViewSize) -> ProposedViewSize {
        let natural = view.sizeThatFits(.unspecified).width
        return .init(width: min(natural, given.width ?? natural), height: given.height)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first.map { $0.sizeThatFits(fitted($0, proposal)) } ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for view in subviews { view.place(at: bounds.origin, proposal: fitted(view, proposal)) }
    }
}
