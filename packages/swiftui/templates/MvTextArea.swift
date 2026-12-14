import SwiftUI

struct MvTextArea<Field: View>: View {
    let value: String
    let hint: String
    var hintColor: Color? = nil
    @ViewBuilder var field: () -> Field

    var body: some View {
        ZStack(alignment: .topLeading) {
            field()
                .accessibilityLabel(Text(verbatim: hint))
            if value.isEmpty {
                Text(verbatim: hint)
                    .foregroundStyle(hintColor.map(AnyShapeStyle.init) ?? AnyShapeStyle(.secondary))
                    .padding(.horizontal, 5)
                    .padding(.top, 8)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .frame(minHeight: 80)
    }
}
