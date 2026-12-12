import Foundation
import SwiftUI

/// A WebSocket that a screen keeps open while it shows, and opens again after it closes, a
/// second later at first and up to half a minute later as it keeps failing.
@MainActor
struct MvSocket: ViewModifier {
    let url: String
    var headers: [(String, String)] = []
    var sending: String? = nil
    var trigger: Double = 0
    let open: () -> Void
    let message: (String) -> Void
    let close: () -> Void
    let error: (String) -> Void
    @State private var connection = Connection()

    func body(content: Content) -> some View {
        connection.latest = self
        return content
            .task(id: url) { await connection.run(url: url, headers: headers) }
            .onChange(of: trigger) { _, _ in connection.send(sending) }
    }

    @MainActor
    final class Connection: NSObject, URLSessionWebSocketDelegate {
        var latest: MvSocket?
        private var task: URLSessionWebSocketTask?
        private var opened = false

        func run(url: String, headers: [(String, String)]) async {
            var wait: Double = 1
            while !_Concurrency.Task.isCancelled {
                guard let address = URL(string: url), ["ws", "wss"].contains(address.scheme?.lowercased() ?? "") else {
                    latest?.error("\(url) is not a ws:// or wss:// URL")
                    return
                }
                var request = URLRequest(url: address)
                for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
                let session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
                let socket = session.webSocketTask(with: request)
                task = socket
                opened = false
                socket.resume()
                var failure: Error?
                do {
                    try await withTaskCancellationHandler {
                        while true {
                            switch try await socket.receive() {
                            case .string(let text): latest?.message(text)
                            case .data(let data): latest?.message(String(decoding: data, as: UTF8.self))
                            @unknown default: break
                            }
                        }
                    } onCancel: {
                        socket.cancel(with: .goingAway, reason: nil)
                    }
                } catch {
                    failure = error
                }
                session.invalidateAndCancel()
                task = nil
                if _Concurrency.Task.isCancelled { return }
                let wasOpen = opened
                opened = false
                if let failure, socket.closeCode == .invalid { latest?.error(failure.localizedDescription) }
                if wasOpen {
                    wait = 1
                    latest?.close()
                }
                try? await _Concurrency.Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
                wait = min(wait * 2, 30)
            }
        }

        func send(_ text: String?) {
            guard let text else { return }
            guard let task, opened else {
                latest?.error("The socket is not open")
                return
            }
            task.send(.string(text)) { failure in
                guard let failure else { return }
                _Concurrency.Task { @MainActor in self.latest?.error(failure.localizedDescription) }
            }
        }

        nonisolated func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
                                    didOpenWithProtocol protocol: String?) {
            _Concurrency.Task { @MainActor in
                guard webSocketTask === self.task else { return }
                self.opened = true
                self.latest?.open()
            }
        }
    }
}
