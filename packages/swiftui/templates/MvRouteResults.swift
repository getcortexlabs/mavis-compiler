import Foundation

/// The reply belongs to the exact stack prefix that was pushed in one frame.
/// Back gestures, replacement and guard pruning finish any abandoned waiters.
@MainActor
enum MvRouteResults {
    private struct Pending {
        let frame: String
        let stack: [String]
        let resume: (Any?) -> Void
        var answer: Any?
    }
    private static var pending: [UUID: Pending] = [:]

    static func wait<T: Sendable>(_ frame: String, _ stack: [String], _ previous: [String], _ target: String) async -> T? {
        guard stack.count == previous.count + 1, stack.starts(with: previous), stack.last == target else { return nil }
        let id = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                pending[id] = Pending(frame: frame, stack: stack, resume: { continuation.resume(returning: $0 as? T) })
            }
        } onCancel: {
            Task { @MainActor in pending.removeValue(forKey: id)?.resume(nil) }
        }
    }

    static func reply(_ frame: String, _ stack: [String], _ value: Any) {
        if let id = pending.first(where: { $0.value.frame == frame && $0.value.stack == stack })?.key {
            pending[id]?.answer = value
        }
    }

    static func changed(_ frame: String, _ stack: [String]) {
        for (id, entry) in pending where entry.frame == frame && !stack.starts(with: entry.stack) {
            pending.removeValue(forKey: id)
            entry.resume(entry.answer)
        }
    }
}

@MainActor func routeWaitBoolean(frame: String, stack: [String], previous: [String], target: String) async -> Bool? {
    await MvRouteResults.wait(frame, stack, previous, target)
}

@MainActor func routeReplyBoolean(frame: String, stack: [String], value: Bool) {
    MvRouteResults.reply(frame, stack, value)
}

@MainActor func routeWaitString(frame: String, stack: [String], previous: [String], target: String) async -> String? {
    await MvRouteResults.wait(frame, stack, previous, target)
}

@MainActor func routeReplyString(frame: String, stack: [String], value: String) {
    MvRouteResults.reply(frame, stack, value)
}

@MainActor func routeWaitDouble(frame: String, stack: [String], previous: [String], target: String) async -> Double? {
    await MvRouteResults.wait(frame, stack, previous, target)
}

@MainActor func routeReplyDouble(frame: String, stack: [String], value: Double) {
    MvRouteResults.reply(frame, stack, value)
}
