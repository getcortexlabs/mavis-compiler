import SwiftUI
import WebKit

#if os(macOS)
typealias MvWebRepresentable = NSViewRepresentable
#else
typealias MvWebRepresentable = UIViewRepresentable
#endif

/// A web page, which loads again when its address changes.
struct MvWebView: MvWebRepresentable {
    let source: String

    private func made() -> WKWebView { WKWebView() }

    private func load(_ view: WKWebView) {
        guard let url = URL(string: source), view.url != url else { return }
        view.load(URLRequest(url: url))
    }

    #if os(macOS)
    func makeNSView(context: Context) -> WKWebView { made() }
    func updateNSView(_ view: WKWebView, context: Context) { load(view) }
    #else
    func makeUIView(context: Context) -> WKWebView { made() }
    func updateUIView(_ view: WKWebView, context: Context) { load(view) }
    #endif
}
