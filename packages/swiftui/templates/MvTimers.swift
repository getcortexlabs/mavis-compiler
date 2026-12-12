import Foundation

/// What `setTimeout` and `setInterval` start: work that runs later on the main actor, once or
/// again and again, until it is stopped by its number or its view leaves the screen.
@MainActor
enum MvTimers {
    private static var next = 0
    private static var running: [Int: _Concurrency.Task<Void, Never>] = [:]

    static func start(
        after milliseconds: Double,
        repeats: Bool,
        in bag: MvTimerBag? = nil,
        _ work: @escaping @MainActor () async throws -> Void
    ) -> Int {
        next += 1
        let id = next
        let wait = UInt64(max(0, milliseconds) * 1_000_000)
        let task = _Concurrency.Task { @MainActor in
            repeat {
                try? await _Concurrency.Task.sleep(nanoseconds: wait)
                if _Concurrency.Task.isCancelled { return }
                do { try await work() } catch {
                    MvLog.error("Mavis", "Unhandled error: \(error.localizedDescription)")
                }
            } while repeats && !_Concurrency.Task.isCancelled
            running[id] = nil
        }
        running[id] = task
        bag?.keep(task)
        return id
    }

    static func stop(_ id: Int?) {
        guard let id else { return }
        running.removeValue(forKey: id)?.cancel()
    }

    static func stop(_ id: Double?) {
        stop(id.map { Int($0) })
    }

    /// What `await new Promise((resolve) => setTimeout(resolve, ms))` waits.
    static func sleep(_ milliseconds: Double) async {
        try? await _Concurrency.Task.sleep(nanoseconds: UInt64(max(0, milliseconds) * 1_000_000))
    }
}

/// The timers a view started, which stop when SwiftUI lets go of the view's state.
final class MvTimerBag: @unchecked Sendable {
    private var tasks: [_Concurrency.Task<Void, Never>] = []

    func keep(_ task: _Concurrency.Task<Void, Never>) {
        tasks.removeAll { $0.isCancelled }
        tasks.append(task)
    }

    deinit {
        for task in tasks { task.cancel() }
    }
}
