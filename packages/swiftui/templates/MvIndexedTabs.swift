import SwiftUI

/// NativeScript's selectedIndex is a number, even in a store that also holds fractions.
func mvTabIndex(_ value: Binding<Int>) -> Binding<Int> { value }

func mvTabIndex(_ value: Binding<Double>) -> Binding<Int> {
    Binding(get: { Int(exactly: value.wrappedValue) ?? 0 },
            set: { value.wrappedValue = Double($0) })
}

struct MvIndexedTabs<Content: View>: View {
    let titles: [String]
    var selection: Binding<Int>? = nil
    var initial = 0
    var selected: Color = .accentColor
    var normal: Color = .secondary
    var background: Color = .clear
    var size: CGFloat? = nil
    @ViewBuilder var content: (Int) -> Content
    @State private var local: Int?
    #if os(macOS)
    @State private var visited: Set<Int> = []
    #endif

    private var index: Binding<Int> {
        Binding(get: {
            let current = selection?.wrappedValue ?? local ?? initial
            return titles.indices.contains(current) ? current : 0
        }, set: { next in
            if let selection { selection.wrappedValue = next }
            else { local = next }
        })
    }

    var body: some View {
        VStack(spacing: 0) {
            #if os(macOS)
            bar
            ZStack {
                ForEach(titles.indices, id: \.self) { tab in
                    let active = index.wrappedValue == tab
                    if active || visited.contains(tab) {
                        content(tab)
                            .opacity(active ? 1 : 0)
                            .allowsHitTesting(active)
                            .accessibilityHidden(!active)
                            .disabled(!active)
                            .onAppear { visited.insert(tab) }
                    }
                }
            }
            #else
            TabView(selection: index) {
                ForEach(titles.indices, id: \.self) { tab in
                    content(tab)
                        .toolbar(.hidden, for: .tabBar)
                        .tag(tab)
                }
            }
            bar
            #endif
        }
    }

    private var bar: some View {
        HStack(spacing: 0) {
            ForEach(titles.indices, id: \.self) { tab in
                let active = index.wrappedValue == tab
                Button { index.wrappedValue = tab } label: {
                    Text(verbatim: titles[tab])
                        .font(size.map { .system(size: $0) } ?? .caption)
                        .foregroundStyle(active ? selected : normal)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(active ? .isSelected : [])
            }
        }
        .background(background)
    }
}
