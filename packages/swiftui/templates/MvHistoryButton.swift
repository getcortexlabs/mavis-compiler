import SwiftUI

struct MvHistoryButton<Label: View>: View {
    let hold: Bool
    let title: String
    let cancel: String
    let rules: [(Bool, String, String)]
    let param: String
    let entries: [(String, String)]
    let fallback: String
    @ViewBuilder let label: () -> Label
    @State private var open = false

    private func caption(_ route: String) -> String {
        let path = routePath(route: route)
        for (suffix, value, name) in rules {
            if suffix ? path.hasSuffix(value) : path == value { return name }
        }
        guard let pattern = RouterStore.shared.mvPatterns.first(where: { routeMatches(route: path, pattern: $0) }) else { return fallback }
        let key = routeParam(route: path, pattern: pattern, name: param)
        return entries.first(where: { $0.0 == key })?.1 ?? fallback
    }

    private func choices(_ stack: [String]) -> some View {
        ForEach(Array(stack.indices.dropLast().reversed()), id: \.self) { index in
            Button {
                guard RouterStore.shared.mvStack == stack else { return }
                RouterStore.shared.mvStack = Array(stack.prefix(index + 1))
            } label: { Text(verbatim: caption(stack[index])) }
        }
    }

    var body: some View {
        let stack = RouterStore.shared.mvStack
        if hold {
            Button {
                if stack.count > 1 { RouterStore.shared.mvStack = Array(stack.dropLast()) }
            } label: { label() }
            .contextMenu { Section(title) { choices(stack) } }
        } else {
            Button { open = true } label: { label() }
                .confirmationDialog(title, isPresented: $open, titleVisibility: .visible) {
                    choices(stack)
                    Button(cancel, role: .cancel) {}
                }
                .onChange(of: stack) { open = false }
        }
    }
}
