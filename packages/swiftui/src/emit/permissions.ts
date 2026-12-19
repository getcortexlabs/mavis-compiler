import type * as ir from '@getcortexlabs/mavis-compiler-ir'

/** What each permission imports, and how it is asked for, given the reason that it shows. */
const ASKING: Readonly<
  Record<ir.Permission, { imports: string; asks: (reason: string) => string }>
> = {
  camera: {
    imports: 'AVFoundation',
    asks: () => 'return await AVCaptureDevice.requestAccess(for: .video)',
  },
  microphone: {
    imports: 'AVFoundation',
    asks: () => 'return await AVCaptureDevice.requestAccess(for: .audio)',
  },
  location: {
    imports: 'CoreLocation',
    asks: () => 'return await MvLocationPermission().request()',
  },
  photos: {
    imports: 'Photos',
    asks: () => `let status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        return status == .authorized || status == .limited`,
  },
  contacts: {
    imports: 'Contacts',
    asks: () => 'return (try? await CNContactStore().requestAccess(for: .contacts)) ?? false',
  },
  calendar: {
    imports: 'EventKit',
    asks: () => 'return (try? await EKEventStore().requestFullAccessToEvents()) ?? false',
  },
  bluetooth: {
    imports: 'CoreBluetooth',
    asks: () => 'return await MvBluetoothPermission().request()',
  },
  motion: {
    imports: 'CoreMotion',
    asks: () => `#if os(iOS)
        if CMMotionActivityManager.authorizationStatus() == .authorized { return true }
        let manager = CMMotionActivityManager()
        let granted = await withCheckedContinuation { continuation in
            manager.queryActivityStarting(from: Date(), to: Date(), to: .main) { _, _ in
                continuation.resume(returning: CMMotionActivityManager.authorizationStatus() == .authorized)
            }
        }
        withExtendedLifetime(manager) {}
        return granted
        #else
        return false
        #endif`,
  },
  biometrics: {
    imports: 'LocalAuthentication',
    asks: (reason) => `let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return false }
        return (try? await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: ${JSON.stringify(reason)})) ?? false`,
  },
  speech: {
    imports: 'Speech',
    asks: () => `return await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status == .authorized)
            }
        }`,
  },
}

const LOCATION = `
@MainActor
private final class MvLocationPermission: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var waiting: CheckedContinuation<Bool, Never>?

    func request() async -> Bool {
        if let known = Self.granted(manager.authorizationStatus) { return known }
        return await withCheckedContinuation { continuation in
            waiting = continuation
            manager.delegate = self
            manager.requestWhenInUseAuthorization()
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated { settle() }
    }

    private func settle() {
        guard let known = Self.granted(manager.authorizationStatus), let waiting else { return }
        self.waiting = nil
        waiting.resume(returning: known)
    }

    private nonisolated static func granted(_ status: CLAuthorizationStatus) -> Bool? {
        switch status {
        case .notDetermined: return nil
        case .denied, .restricted: return false
        default: return true
        }
    }
}
`

const BLUETOOTH = `
@MainActor
private final class MvBluetoothPermission: NSObject, CBCentralManagerDelegate {
    private var manager: CBCentralManager?
    private var waiting: CheckedContinuation<Bool, Never>?

    func request() async -> Bool {
        if let known = Self.granted(CBManager.authorization) { return known }
        return await withCheckedContinuation { continuation in
            waiting = continuation
            manager = CBCentralManager(delegate: self, queue: .main)
        }
    }

    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
        MainActor.assumeIsolated { settle() }
    }

    private func settle() {
        guard let known = Self.granted(CBManager.authorization), let waiting else { return }
        self.waiting = nil
        waiting.resume(returning: known)
    }

    private nonisolated static func granted(_ authorization: CBManagerAuthorization) -> Bool? {
        switch authorization {
        case .notDetermined: return nil
        case .allowedAlways: return true
        default: return false
        }
    }
}
`

/**
 * requestPermission, for the permissions that the app declares and no other: an app that links
 * an API it gives no reason for is turned away by the App Store.
 */
export function permissionsSource(
  permissions: readonly { name: ir.Permission; reason: string }[],
): string {
  const imports = [
    ...new Set(['Foundation', ...permissions.map(({ name }) => ASKING[name].imports)]),
  ]
  const cases = permissions.map(
    ({ name, reason }) => `    case ${JSON.stringify(name)}:\n        ${ASKING[name].asks(reason)}`,
  )
  const asked = new Set(permissions.map(({ name }) => name))
  return `// Generated by Mavis Compiler

${imports.map((name) => `import ${name}`).join('\n')}

/** Asks the person for a permission, once, and gives whether it is granted. */
@MainActor
func requestPermission(permission: String) async -> Bool {
    switch permission {
${cases.join('\n')}
    default:
        return false
    }
}
${asked.has('location') ? LOCATION : ''}${asked.has('bluetooth') ? BLUETOOTH : ''}`
}
