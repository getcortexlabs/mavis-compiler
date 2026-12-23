import SwiftUI

/// Children with the room they leave shared between them, as justifyContent has it.
struct MvSpreadStack: Layout {
    enum Spread { case between, around, evenly }

    let axis: Axis
    let spacing: CGFloat
    let spread: Spread
    var alignment: Alignment = .center

    private func length(_ size: CGSize) -> CGFloat { axis == .horizontal ? size.width : size.height }
    private func depth(_ size: CGSize) -> CGFloat { axis == .horizontal ? size.height : size.width }

    private func proposal(_ length: CGFloat?, _ depth: CGFloat?) -> ProposedViewSize {
        axis == .horizontal ? .init(width: length, height: depth) : .init(width: depth, height: length)
    }

    /// What grows without end shares what the others leave. When they do not fit, the last give way.
    private func lengths(_ available: CGFloat?, _ depth: CGFloat?, _ subviews: Subviews) -> [CGFloat] {
        let natural = subviews.map { length($0.sizeThatFits(proposal(nil, depth))) }
        guard let available, available.isFinite else { return natural }
        let grows = subviews.map { length($0.sizeThatFits(proposal(.infinity, depth))) == .infinity }
        let fixed = zip(natural, grows).map { $1 ? 0 : $0 }.reduce(0, +)
        var left = max(0, available - spacing * CGFloat(max(0, subviews.count - 1)))
        let share = max(0, left - fixed) / CGFloat(max(1, grows.filter { $0 }.count))
        return zip(subviews, zip(natural, grows)).map { view, track in
            let wanted = track.1 ? share : track.0
            let given = wanted <= left ? wanted : length(view.sizeThatFits(proposal(left, depth)))
            left = max(0, left - given)
            return given
        }
    }

    func sizeThatFits(proposal given: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let available = axis == .horizontal ? given.width : given.height
        let across = axis == .horizontal ? given.height : given.width
        let tracks = lengths(available, across, subviews)
        let deepest = zip(subviews, tracks).map { depth($0.sizeThatFits(proposal($1, across))) }.max() ?? 0
        let natural = tracks.reduce(0, +) + spacing * CGFloat(max(0, subviews.count - 1))
        let along = available.map { $0.isFinite ? max($0, natural) : natural } ?? natural
        return axis == .horizontal ? CGSize(width: along, height: deepest) : CGSize(width: deepest, height: along)
    }

    func placeSubviews(in bounds: CGRect, proposal given: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let across = depth(bounds.size)
        let tracks = lengths(length(bounds.size), across, subviews)
        let count = CGFloat(subviews.count)
        let used = tracks.reduce(0, +) + spacing * max(0, count - 1)
        let free = max(0, length(bounds.size) - used)
        let gap: CGFloat
        let edge: CGFloat
        switch spread {
        case .between: (gap, edge) = (count > 1 ? free / (count - 1) : 0, 0)
        case .around: (gap, edge) = (free / max(1, count), free / max(1, count) / 2)
        case .evenly: (gap, edge) = (free / (count + 1), free / (count + 1))
        }
        let isFirst = alignment == .leading || alignment == .top
        let side: CGFloat = isFirst ? 0 : alignment == .center ? 0.5 : 1
        var offset = edge
        for (view, track) in zip(subviews, tracks) {
            let middle = offset + track / 2
            let point = axis == .horizontal
                ? CGPoint(x: bounds.minX + middle, y: bounds.minY + across * side)
                : CGPoint(x: bounds.minX + across * side, y: bounds.minY + middle)
            let anchor = axis == .horizontal ? UnitPoint(x: 0.5, y: side) : UnitPoint(x: side, y: 0.5)
            view.place(at: point, anchor: anchor, proposal: proposal(track, across))
            offset += track + spacing + gap
        }
    }
}
