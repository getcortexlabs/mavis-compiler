import Foundation
#if os(iOS)
import PhotosUI
import UIKit
#else
import AppKit
import UniformTypeIdentifiers
#endif

enum MvPhotos {
    /// Keeps a photo in the app's cache, and gives its file URL.
    static func kept(_ data: Data, _ extension: String) -> String? {
        guard let base = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask,
                                                       appropriateFor: nil, create: true) else { return nil }
        let folder = base.appendingPathComponent("Mavis Photos", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(`extension`)
        do { try data.write(to: file, options: .atomic) } catch { return nil }
        return file.absoluteString
    }
}

#if os(iOS)
@MainActor
final class MvPhotoPicker: NSObject, @preconcurrency PHPickerViewControllerDelegate,
    @preconcurrency UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    private static var showing: MvPhotoPicker?
    private var continuation: CheckedContinuation<String?, Never>?

    private static var top: UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap(\.windows)
        var top = (windows.first { $0.isKeyWindow } ?? windows.first)?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }

    static func show(_ make: (MvPhotoPicker) -> UIViewController?) async -> String? {
        guard showing == nil, let top else { return nil }
        let picker = MvPhotoPicker()
        guard let controller = make(picker) else { return nil }
        showing = picker
        return await withCheckedContinuation { continuation in
            picker.continuation = continuation
            top.present(controller, animated: true)
        }
    }

    private func finish(_ file: String?) {
        continuation?.resume(returning: file)
        continuation = nil
        MvPhotoPicker.showing = nil
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else {
            return finish(nil)
        }
        provider.loadObject(ofClass: UIImage.self) { image, _ in
            let data = (image as? UIImage)?.jpegData(compressionQuality: 0.9)
            _Concurrency.Task { @MainActor in self.finish(data.flatMap { MvPhotos.kept($0, "jpg") }) }
        }
    }

    func imagePickerController(_ picker: UIImagePickerController,
                               didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        let data = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9)
        finish(data.flatMap { MvPhotos.kept($0, "jpg") })
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        finish(nil)
    }
}

/// Lets the person choose a photo from their library, and gives the file URL of a copy of it.
@MainActor
func pickPhoto() async -> String? {
    await MvPhotoPicker.show { picker in
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = 1
        let controller = PHPickerViewController(configuration: configuration)
        controller.delegate = picker
        return controller
    }
}

/// Lets the person take a photo with the camera, and gives the file URL of it.
@MainActor
func takePhoto(reason: String) async -> String? {
    guard UIImagePickerController.isSourceTypeAvailable(.camera) else { return nil }
    return await MvPhotoPicker.show { picker in
        let controller = UIImagePickerController()
        controller.sourceType = .camera
        controller.delegate = picker
        return controller
    }
}
#else
/// Lets the person choose an image file, and gives the file URL of a copy of it.
@MainActor
func pickPhoto() async -> String? {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.image]
    panel.allowsMultipleSelection = false
    guard panel.runModal() == .OK, let url = panel.url, let data = try? Data(contentsOf: url) else { return nil }
    return MvPhotos.kept(data, url.pathExtension.isEmpty ? "jpg" : url.pathExtension.lowercased())
}

/// A computer takes no photos.
@MainActor
func takePhoto(reason: String) async -> String? { nil }
#endif
