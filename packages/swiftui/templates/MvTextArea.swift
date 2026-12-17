import SwiftUI

/// An explicit Done action ends editing. Keep pasted multiline text intact.
struct MvDoneEditor: View {
    @Binding var text: String
    @FocusState private var editing: Bool

    var body: some View {
        TextEditor(text: Binding(get: { text }, set: { next in
            let prefix = next.commonPrefix(with: text)
            if next.dropFirst(prefix.count) == "\n" + text.dropFirst(prefix.count) {
                editing = false
            } else {
                text = next
            }
        }))
        .focused($editing)
        .submitLabel(.done)
    }
}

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
