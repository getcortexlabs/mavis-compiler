import SwiftUI

/// Size intrinsic and fixed tracks first. Divide the remaining space among the flexible tracks.
struct MvWeightedStack: Layout {
    let axis: Axis
    let weights: [CGFloat]

    private func tracks(_ proposal: ProposedViewSize, _ subviews: Subviews) -> [CGFloat] {
        let horizontal = axis == .horizontal
        let available = horizontal ? proposal.width : proposal.height
        let natural = horizontal
            ? ProposedViewSize(width: nil, height: proposal.height)
            : ProposedViewSize(width: proposal.width, height: nil)
        let intrinsic = subviews.enumerated().map { index, view -> CGFloat in
            if weights[index] > 0, available?.isFinite == true { return 0 }
            let size = view.sizeThatFits(natural)
            return horizontal ? size.width : size.height
        }
        let unit: CGFloat
        if let available, available.isFinite {
            unit = max(0, available - intrinsic.reduce(0, +)) / weights.reduce(0, +)
        } else {
            unit = zip(intrinsic, weights).map { size, weight in weight > 0 ? size / weight : 0 }.max() ?? 0
        }
        return zip(intrinsic, weights).map { size, weight in weight > 0 ? unit * weight : size }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = tracks(proposal, subviews)
        let horizontal = axis == .horizontal
        let cross = zip(subviews, sizes).map { view, length -> CGFloat in
            if horizontal {
                return view.sizeThatFits(.init(width: length, height: proposal.height)).height
            }
            return view.sizeThatFits(.init(width: proposal.width, height: length)).width
        }.max() ?? 0
        let length = sizes.reduce(0, +)
        return horizontal ? CGSize(width: length, height: cross) : CGSize(width: cross, height: length)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var offset: CGFloat = 0
        for (view, length) in zip(subviews, tracks(ProposedViewSize(bounds.size), subviews)) {
            if axis == .horizontal {
                view.place(at: CGPoint(x: bounds.minX + offset + length / 2, y: bounds.midY),
                           anchor: .center, proposal: .init(width: length, height: bounds.height))
            } else {
                view.place(at: CGPoint(x: bounds.midX, y: bounds.minY + offset + length / 2),
                           anchor: .center, proposal: .init(width: bounds.width, height: length))
            }
            offset += length
        }
    }
}
