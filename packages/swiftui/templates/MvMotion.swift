import Observation
import QuartzCore
import SwiftUI

/// What ends a motion early: a number it was moving was taken by another motion, or stilled.
struct MvStilled: Error {}

/// A number that a view shows as it is moved, frame after frame. Only what reads it is drawn
/// again, so a view that reads it in its pose is not laid out again as it moves.
@MainActor
@Observable
final class MvMotion {
    var value: Double
    /// Which move has the number: a move that finds another one here ends early.
    @ObservationIgnored private var turn = 0
    /// How often the number was stilled, which ends the motions that wait to move it.
    @ObservationIgnored private var stills = 0
    /// How fast the spring that moves it goes, in units a second, which the next spring starts at.
    @ObservationIgnored private var speed = 0.0
    @ObservationIgnored private var isSprung = false

    init(_ value: Double) {
        self.value = value
    }

    /// Stops what moves the number, which stays as it is.
    func still() {
        turn += 1
        stills += 1
        speed = 0
        isSprung = false
    }

    /// Moves the number to another, and returns once it is there.
    func move(to target: Double, _ curve: MvCurve) async throws {
        turn += 1
        let mine = turn
        let from = value
        switch curve {
        case .tween(let milliseconds, let easing):
            speed = 0
            isSprung = false
            let duration = max(0, milliseconds) / 1000
            let start = CACurrentMediaTime()
            while true {
                try await MvFrames.shared.next()
                guard turn == mine else { throw MvStilled() }
                let elapsed = CACurrentMediaTime() - start
                if elapsed >= duration { break }
                value = from + (target - from) * easing.at(elapsed / duration)
            }
            value = target
        case .spring(let stiffness, let damping, let mass, let velocity, let clamped):
            let initial = -(isSprung ? speed : velocity)
            isSprung = true
            let zeta = damping / (2 * (stiffness * mass).squareRoot())
            let omega0 = (stiffness / mass).squareRoot()
            let omega1 = omega0 * max(0, 1 - zeta * zeta).squareRoot()
            let x0 = target - from
            var time = 0.0
            var last = CACurrentMediaTime()
            while true {
                try await MvFrames.shared.next()
                guard turn == mine else { throw MvStilled() }
                let now = CACurrentMediaTime()
                time += min(now - last, 0.064)
                last = now
                let position: Double
                if zeta < 1 {
                    let envelope = exp(-zeta * omega0 * time)
                    let swing = (initial + zeta * omega0 * x0) / omega1
                    position = target - envelope * (swing * sin(omega1 * time) + x0 * cos(omega1 * time))
                    speed = zeta * omega0 * envelope * (sin(omega1 * time) * swing + x0 * cos(omega1 * time))
                        - envelope * (cos(omega1 * time) * (initial + zeta * omega0 * x0) - omega1 * x0 * sin(omega1 * time))
                } else {
                    let envelope = exp(-omega0 * time)
                    position = target - envelope * (x0 + (initial + omega0 * x0) * time)
                    speed = envelope * (initial * (time * omega0 - 1) + time * x0 * omega0 * omega0)
                }
                let isPast = clamped && (from < target ? position > target : position < target)
                if isPast || (abs(speed) <= 0.001 && abs(target - position) <= 0.001) { break }
                value = position
            }
            value = target
            speed = 0
            isSprung = false
        }
    }

    /// Waits in a motion, which ends early when one of the numbers it goes on to move is stilled.
    static func wait(_ milliseconds: Double, heeding moved: [MvMotion] = []) async throws {
        let before = moved.map(\.stills)
        let end = CACurrentMediaTime() + max(0, milliseconds) / 1000
        if moved.isEmpty {
            try await _Concurrency.Task.sleep(nanoseconds: UInt64(max(1, milliseconds) * 1_000_000))
            return
        }
        repeat {
            try await MvFrames.shared.next()
            if zip(moved, before).contains(where: { $0.stills != $1 }) { throw MvStilled() }
        } while CACurrentMediaTime() < end
    }

    /// Starts a motion, which goes on by itself until it ends or its view leaves the screen.
    static func run(
        in motions: MvMotions,
        _ work: @escaping @MainActor () async throws -> Void,
        ended: (@MainActor (Bool) async throws -> Void)? = nil
    ) {
        let id = motions.next()
        let task = _Concurrency.Task { @MainActor [weak motions] in
            defer { motions?.forget(id) }
            var finished = true
            do { try await work() }
            catch is MvStilled { finished = false }
            catch is CancellationError { return }
            catch {
                MvLog.error("Mavis", "Unhandled error: \(error.localizedDescription)")
                return
            }
            if _Concurrency.Task.isCancelled { return }
            do { try await ended?(finished) }
            catch is CancellationError {}
            catch { MvLog.error("Mavis", "Unhandled error: \(error.localizedDescription)") }
        }
        motions.keep(id, task)
    }

    /// Runs the parts of a motion at the same time. When one ends early, all of them do.
    static func atOnce(_ parts: [@MainActor () async throws -> Void]) async throws {
        let together = MvTogether()
        together.tasks = parts.map { part in
            _Concurrency.Task { @MainActor in
                do { try await part() }
                catch is CancellationError {}
                catch { together.fail(error) }
            }
        }
        let tasks = together.tasks
        await withTaskCancellationHandler {
            for task in tasks { await task.value }
        } onCancel: {
            for task in tasks { task.cancel() }
        }
        if let failure = together.failure { throw failure }
        try _Concurrency.Task.checkCancellation()
    }
}

/// The parts of a motion that run at the same time, and what ended the first that ended early.
@MainActor
private final class MvTogether {
    var tasks: [_Concurrency.Task<Void, Never>] = []
    var failure: Error?

    func fail(_ error: Error) {
        guard failure == nil else { return }
        failure = error
        for task in tasks { task.cancel() }
    }
}

/// The motions a view started, which end when the view leaves the screen.
@MainActor
final class MvMotions {
    private var count = 0
    private var running: [Int: _Concurrency.Task<Void, Never>] = [:]

    func next() -> Int {
        count += 1
        return count
    }

    func keep(_ id: Int, _ task: _Concurrency.Task<Void, Never>) {
        running[id] = task
    }

    func forget(_ id: Int) {
        running[id] = nil
    }

    func leave() {
        for task in running.values { task.cancel() }
        running = [:]
    }
}

/// How a number gets where it goes: over a time, eased, or as a weight on a spring would.
enum MvCurve {
    case tween(Double, MvEasing)
    case spring(stiffness: Double, damping: Double, mass: Double, velocity: Double, clamped: Bool)
}

/// How far along a number is, from 0 to 1, at each fraction of its time.
struct MvEasing {
    enum Shape {
        case linear
        case power(Double)
        case sine
        case circle
        case exponential
        case back(Double)
        case elastic(Double)
        case bounce
        case bezier(Double, Double, Double, Double)
    }

    enum Side {
        case forward
        case backward
        case both
    }

    let shape: Shape
    let side: Side

    init(_ shape: Shape, _ side: Side = .forward) {
        self.shape = shape
        self.side = side
    }

    func at(_ time: Double) -> Double {
        let t = min(1, max(0, time))
        switch side {
        case .forward: return along(t)
        case .backward: return 1 - along(1 - t)
        case .both: return t < 0.5 ? along(t * 2) / 2 : 1 - along((1 - t) * 2) / 2
        }
    }

    private func along(_ t: Double) -> Double {
        switch shape {
        case .linear: return t
        case .power(let exponent): return pow(t, exponent)
        case .sine: return 1 - cos(t * .pi / 2)
        case .circle: return 1 - (1 - t * t).squareRoot()
        case .exponential: return pow(2, 10 * (t - 1))
        case .back(let overshoot): return t * t * ((overshoot + 1) * t - overshoot)
        case .elastic(let bounciness): return 1 - pow(cos(t * .pi / 2), 3) * cos(t * bounciness * .pi)
        case .bounce:
            if t < 1 / 2.75 { return 7.5625 * t * t }
            if t < 2 / 2.75 {
                let u = t - 1.5 / 2.75
                return 7.5625 * u * u + 0.75
            }
            if t < 2.5 / 2.75 {
                let u = t - 2.25 / 2.75
                return 7.5625 * u * u + 0.9375
            }
            let u = t - 2.625 / 2.75
            return 7.5625 * u * u + 0.984375
        case .bezier(let x1, let y1, let x2, let y2):
            func curve(_ s: Double, _ a: Double, _ b: Double) -> Double {
                let r = 1 - s
                return 3 * r * r * s * a + 3 * r * s * s * b + s * s * s
            }
            var low = 0.0
            var high = 1.0
            var s = t
            for _ in 0..<24 {
                let x = curve(s, x1, x2)
                if abs(x - t) < 0.00001 { break }
                if x < t { low = s } else { high = s }
                s = (low + high) / 2
            }
            return curve(s, y1, y2)
        }
    }
}

/// Wakes what waits for the next frame, and rests while nothing waits.
@MainActor
final class MvFrames: NSObject {
    static let shared = MvFrames()
    private var waiting: [CheckedContinuation<Void, Never>] = []
    #if canImport(UIKit)
    private var link: CADisplayLink?
    #else
    private var timer: Timer?
    #endif

    func next() async throws {
        try _Concurrency.Task.checkCancellation()
        await withCheckedContinuation { continuation in
            waiting.append(continuation)
            start()
        }
        try _Concurrency.Task.checkCancellation()
    }

    private func start() {
        #if canImport(UIKit)
        guard link == nil else { return }
        let made = CADisplayLink(target: self, selector: #selector(tick))
        made.add(to: .main, forMode: .common)
        link = made
        #else
        guard timer == nil else { return }
        let made = Timer(timeInterval: 1.0 / 60, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        RunLoop.main.add(made, forMode: .common)
        timer = made
        #endif
    }

    @objc private func tick() {
        let woken = waiting
        waiting = []
        if woken.isEmpty {
            #if canImport(UIKit)
            link?.invalidate()
            link = nil
            #else
            timer?.invalidate()
            timer = nil
            #endif
        }
        for continuation in woken { continuation.resume() }
    }
}

/// How a view is drawn apart from where it is laid: scaled, then turned, then moved.
struct MvPose {
    var opacity: Double = 1
    var x: Double = 0
    var y: Double = 0
    var scaleX: Double = 1
    var scaleY: Double = 1
    var rotation: Double = 0
}

/// A view in a pose that is worked out where it is drawn, so that a number that moves draws the
/// view again without laying out the view that holds it.
struct MvPosed<Content: View>: View {
    let content: Content
    let pose: () -> MvPose

    var body: some View {
        let drawn = pose()
        content
            .scaleEffect(x: drawn.scaleX, y: drawn.scaleY)
            .rotationEffect(.degrees(drawn.rotation))
            .offset(x: drawn.x, y: drawn.y)
            .opacity(drawn.opacity)
    }
}

extension View {
    func mvPose(_ pose: @escaping () -> MvPose) -> some View {
        MvPosed(content: self, pose: pose)
    }

    /// Ends the motions of a view when the view leaves the screen for good.
    func mvMotions(_ motions: MvMotions) -> some View {
        background(MvMotionAnchor(motions: motions))
    }
}

#if canImport(UIKit)
import UIKit

private struct MvMotionAnchor: UIViewRepresentable {
    let motions: MvMotions

    func makeCoordinator() -> MvMotions { motions }

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        view.isAccessibilityElement = false
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {}

    static func dismantleUIView(_ view: UIView, coordinator: MvMotions) {
        coordinator.leave()
    }
}
#else
import AppKit

private struct MvMotionAnchor: NSViewRepresentable {
    let motions: MvMotions

    func makeCoordinator() -> MvMotions { motions }

    func makeNSView(context: Context) -> NSView { NSView() }

    func updateNSView(_ view: NSView, context: Context) {}

    static func dismantleNSView(_ view: NSView, coordinator: MvMotions) {
        coordinator.leave()
    }
}
#endif
