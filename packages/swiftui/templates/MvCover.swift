import SwiftUI

/// How a cover comes and goes: at once, up from the bottom of the screen, or by fading.
enum MvArrival { case none, slide, fade }

/// What is shown over the whole screen while `open` holds, over the bars too. It takes no room
/// where it is written. Nothing closes it but the app, so the system never asks to.
struct MvCover<Content: View>: View {
    let open: Bool
    var clear = false
    var arrives = MvArrival.none
    @ViewBuilder let content: () -> Content
    @State private var presented = false
    @State private var seen = false

    var body: some View {
        Color.clear
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .mvCovered(Binding(get: { presented }, set: { presented = $0 })) {
                content()
                    .opacity(arrives == .fade && !seen ? 0 : 1)
                    .presentationBackground(clear ? Color.clear : Color.white)
                    .onAppear { withAnimation(.easeInOut(duration: 0.25)) { seen = true } }
                    .onDisappear { seen = false }
            }
            .onAppear { if open { show() } }
            .onChange(of: open) { _, now in
                if now { show() } else { leave() }
            }
    }

    private func plainly(_ change: () -> Void) {
        var plain = Transaction()
        plain.disablesAnimations = true
        withTransaction(plain, change)
    }

    private func show() {
        if presented {
            withAnimation(.easeInOut(duration: 0.25)) { seen = true }
        } else if arrives == .slide {
            presented = true
        } else {
            plainly { presented = true }
        }
    }

    private func leave() {
        switch arrives {
        case .slide:
            presented = false
        case .none:
            plainly { presented = false }
        case .fade:
            withAnimation(.easeInOut(duration: 0.25)) { seen = false }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                if !open { plainly { presented = false } }
            }
        }
    }
}

private extension View {
    /// Over the whole screen of a phone. A Mac has no such thing: there it is a sheet of the window.
    @ViewBuilder
    func mvCovered<Shown: View>(_ presented: Binding<Bool>, @ViewBuilder shown: @escaping () -> Shown) -> some View {
        #if os(iOS)
        fullScreenCover(isPresented: presented, content: shown)
        #else
        sheet(isPresented: presented, content: shown)
        #endif
    }
}
