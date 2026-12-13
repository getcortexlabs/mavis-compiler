import SwiftUI

/// The system font at a size in points, which grows with the text size the person chose as the
/// body text does. `.dynamicTypeSize(.large)` around it keeps it at that size.
struct MvFont: ViewModifier {
    @ScaledMetric private var scaled: CGFloat
    private let size: CGFloat?
    private let weight: Font.Weight?

    init(size: CGFloat?, weight: Font.Weight? = nil) {
        _scaled = ScaledMetric(wrappedValue: size ?? 17, relativeTo: .body)
        self.size = size
        self.weight = weight
    }

    @ViewBuilder func body(content: Content) -> some View {
        if size != nil {
            content.font(.system(size: scaled, weight: weight))
        } else {
            content.fontWeight(weight)
        }
    }
}
