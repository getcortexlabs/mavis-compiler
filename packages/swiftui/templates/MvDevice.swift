import CoreLocation
import LocalAuthentication
import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Opens a link in the app that handles it, as the browser does a web address. Gives whether it opened.
@MainActor func openUrl(url: String) async -> Bool {
    guard let address = URL(string: url) else { return false }
    #if os(macOS)
    return NSWorkspace.shared.open(address)
    #else
    return await UIApplication.shared.open(address)
    #endif
}

/// Offers a text to the apps and people the platform shares with.
@MainActor func share(text: String) {
    #if os(macOS)
    guard let view = NSApp.keyWindow?.contentView else { return }
    NSSharingServicePicker(items: [text]).show(relativeTo: .zero, of: view, preferredEdge: .minY)
    #else
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard var top = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow?.rootViewController
        ?? scenes.first?.keyWindow?.rootViewController else { return }
    while let shown = top.presentedViewController { top = shown }
    let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceView = top.view
    sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
    top.present(sheet, animated: true)
    #endif
}

/// Puts a text on the clipboard.
@MainActor func copyToClipboard(text: String) {
    #if os(macOS)
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
    #else
    UIPasteboard.general.string = text
    #endif
}

/// The text on the clipboard, when there is one.
@MainActor func readClipboard() async -> String? {
    #if os(macOS)
    return NSPasteboard.general.string(forType: .string)
    #else
    return UIPasteboard.general.string
    #endif
}

/// A tap that is felt: light, medium or heavy, the success, warning or error of something, or a selection.
@MainActor func haptic(kind: String) {
    #if os(macOS)
    NSHapticFeedbackManager.defaultPerformer.perform(kind == "selection" ? .alignment : .generic, performanceTime: .now)
    #else
    switch kind {
    case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
    case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
    case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
    case "selection": UISelectionFeedbackGenerator().selectionChanged()
    case "light": UIImpactFeedbackGenerator(style: .light).impactOccurred()
    case "heavy": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
    default: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }
    #endif
}

/// Asks the person to show it is them, with Face ID, Touch ID or the passcode. Gives whether they did.
@MainActor func confirmWithBiometrics(reason: String) async -> Bool {
    let context = LAContext()
    var unable: NSError?
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &unable) else { return false }
    return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
}

/// Where the device is, as its latitude and longitude, once the person allows it.
@MainActor func currentLocation(reason: String) async -> [Double]? {
    await MvLocator.shared.locate()
}

@MainActor final class MvLocator: NSObject, CLLocationManagerDelegate {
    static let shared = MvLocator()
    private let manager = CLLocationManager()
    private var waiting: [CheckedContinuation<[Double]?, Never>] = []

    override init() {
        super.init()
        manager.delegate = self
    }

    func locate() async -> [Double]? {
        await withCheckedContinuation { continuation in
            waiting.append(continuation)
            if waiting.count == 1 { proceed(manager.authorizationStatus) }
        }
    }

    private func proceed(_ status: CLAuthorizationStatus) {
        switch status {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .denied, .restricted: finish(nil)
        default: manager.requestLocation()
        }
    }

    private func finish(_ found: [Double]?) {
        let all = waiting
        waiting = []
        for continuation in all { continuation.resume(returning: found) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        _Concurrency.Task { @MainActor in
            if !self.waiting.isEmpty && status != .notDetermined { self.proceed(status) }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let found = locations.last.map { [$0.coordinate.latitude, $0.coordinate.longitude] }
        _Concurrency.Task { @MainActor in self.finish(found) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        _Concurrency.Task { @MainActor in self.finish(nil) }
    }
}

/// Has VoiceOver read a message out, when it is on.
@MainActor func announce(message: String) {
    AccessibilityNotification.Announcement(message).post()
}

/// Shows a short message over the app, which goes away by itself.
@MainActor func showToast(message: String) {
    MvToasts.shared.show(message)
}

@MainActor final class MvToasts: ObservableObject {
    static let shared = MvToasts()
    @Published var message: String?
    private var hiding: _Concurrency.Task<Void, Never>?

    func show(_ text: String) {
        message = text
        hiding?.cancel()
        hiding = _Concurrency.Task {
            try? await _Concurrency.Task.sleep(nanoseconds: 2_500_000_000)
            if !_Concurrency.Task.isCancelled { message = nil }
        }
    }
}

/// Where the toasts of the app show, at the bottom of its window.
struct MvToastHost: View {
    @ObservedObject private var toasts = MvToasts.shared

    var body: some View {
        Group {
            if let message = toasts.message {
                Text(verbatim: message)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 32)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring, value: toasts.message)
        .allowsHitTesting(false)
    }
}
