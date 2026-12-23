import SwiftUI

/// How far a view stands from a side of the box it is laid over: points, and a share of that side
/// of the box, where 1 is all of it, added up.
struct MvInset {
    var points: CGFloat = 0
    var share: CGFloat = 0

    func length(of side: CGFloat) -> CGFloat { points + share * side }
}

/// A view laid over the box of what holds it, as far from its sides as told. Along an axis with
/// both sides, it is as large as what they leave. Along one with neither, it stands at the start,
/// in the middle or at the end.
struct MvPinned<Content: View>: View {
    var top: MvInset? = nil
    var bottom: MvInset? = nil
    var leading: MvInset? = nil
    var trailing: MvInset? = nil
    var horizontal: HorizontalAlignment = .leading
    var vertical: VerticalAlignment = .top
    @ViewBuilder var content: () -> Content

    var body: some View {
        GeometryReader { box in
            let width = box.size.width
            let height = box.size.height
            let left = leading?.length(of: width)
            let right = trailing?.length(of: width)
            let above = top?.length(of: height)
            let below = bottom?.length(of: height)
            content()
                .frame(
                    width: left.flatMap { left in right.map { max(0, width - left - $0) } },
                    height: above.flatMap { above in below.map { max(0, height - above - $0) } }
                )
                .frame(
                    width: width,
                    height: height,
                    alignment: Alignment(
                        horizontal: left != nil ? .leading : right != nil ? .trailing : horizontal,
                        vertical: above != nil ? .top : below != nil ? .bottom : vertical
                    )
                )
                .offset(x: left ?? -(right ?? 0), y: above ?? -(below ?? 0))
        }
    }
}
