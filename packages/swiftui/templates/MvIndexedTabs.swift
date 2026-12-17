import SwiftUI

/// NativeScript's selectedIndex is a number, even in a store that also holds fractions.
func mvTabIndex(_ value: Binding<Int>) -> Binding<Int> { value }

func mvTabIndex(_ value: Binding<Double>) -> Binding<Int> {
    Binding(get: { Int(exactly: value.wrappedValue) ?? 0 },
            set: { value.wrappedValue = Double($0) })
}

func mvTabIndex(_ value: Binding<String>, _ ids: [String]) -> Binding<Int> {
    Binding(get: { ids.firstIndex(of: value.wrappedValue) ?? 0 },
            set: { if ids.indices.contains($0) { value.wrappedValue = ids[$0] } })
}

func mvTabBadge(_ value: String?) -> String? { value?.isEmpty == false ? value : nil }
func mvTabBadge(_ value: Int?) -> String? { value.flatMap { $0 == 0 ? nil : String($0) } }
func mvTabBadge(_ value: Double?) -> String? {
    value.flatMap { number in
        guard number != 0 else { return nil }
        return Int(exactly: number).map(String.init) ?? String(number)
    }
}

struct MvIndexedTabs<Content: View>: View {
    let titles: [String]
    var selection: Binding<Int>? = nil
    var initial = 0
    var icons: [String?] = []
    var badges: [String?] = []
    var hidden: [Bool] = []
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

    private var showBar: Bool {
        let active = index.wrappedValue
        return !hidden.indices.contains(active) || !hidden[active]
    }

    var body: some View {
        VStack(spacing: 0) {
            #if os(macOS)
            if showBar { bar }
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
            if showBar { bar }
            #endif
        }
    }

    private var bar: some View {
        HStack(spacing: 0) {
            ForEach(titles.indices, id: \.self) { tab in
                let active = index.wrappedValue == tab
                Button { index.wrappedValue = tab } label: {
                    VStack(spacing: 3) {
                        if icons.indices.contains(tab), let icon = icons[tab] {
                            Image(systemName: icon).accessibilityHidden(true)
                        }
                        HStack(spacing: 4) {
                            Text(verbatim: titles[tab])
                            if badges.indices.contains(tab), let badge = badges[tab] {
                                Text(verbatim: badge).foregroundStyle(.white)
                                    .padding(.horizontal, 4).background(.red, in: Capsule())
                            }
                        }
                        .font(size.map { .system(size: $0) } ?? .caption)
                    }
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
