import SwiftUI

struct MvRoutePreparation: ViewModifier {
    let route: String
    let threshold: Double
    let delay: Double
    let prepare: () -> Void
    @GestureState private var touching = false
    @State private var active = false
    @State private var moved = false
    @State private var timer: Task<Void, Never>?

    private func cancel() {
        timer?.cancel()
        timer = nil
        if active { routeRelease(route: route) }
        active = false
    }

    func body(content: Content) -> some View {
        content.simultaneousGesture(DragGesture(minimumDistance: 0)
            .updating($touching) { _, down, _ in down = true }
            .onChanged { event in
                if moved { return }
                if !active {
                    active = true
                    prepare()
                }
                if hypot(event.translation.width, event.translation.height) > threshold {
                    moved = true
                    cancel()
                }
            }
            .onEnded { _ in
                if active {
                    timer = Task { @MainActor in
                        try? await Task.sleep(for: .milliseconds(delay))
                        if !Task.isCancelled { cancel() }
                    }
                }
            })
            .onChange(of: touching) { _, down in
                if down && timer != nil { timer?.cancel(); timer = nil; prepare() }
                if !down {
                    if timer == nil { cancel() }
                    moved = false
                }
            }
            .onDisappear { cancel() }
    }
}
