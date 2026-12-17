import SwiftUI
import ImageIO

/// An image from the app's bundle or a URL, decoded off the main thread at the size it is shown
/// at, and kept for the whole app: a row that scrolls back into view shows it at once.
struct MvPicture: View {
    enum Source: Hashable, Sendable { case asset(String), uri(String) }
    let source: Source
    let alt: String
    let fill: Bool
    @Environment(\.displayScale) private var scale
    @State private var size = CGSize.zero
    @State private var loaded: (source: Source, image: CGImage)?

    var body: some View {
        let shown = loaded?.source == source ? loaded?.image : MvPictureCache.shared.image(for: source)?.image
        Group {
            if let shown {
                let image = SwiftUI.Image(decorative: shown, scale: 1).resizable()
                if fill {
                    // An aspect-fill image must not enlarge its cell beyond the proposed width.
                    Color.clear.overlay { image.scaledToFill() }.clipped()
                } else { image.scaledToFit() }
            } else { Color.clear }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: alt))
        .accessibilityAddTraits(.isImage)
        .accessibilityHidden(alt.isEmpty)
        .task(id: MvPictureRequest(source: source, pixels: pixels)) {
            let pixels = self.pixels
            guard pixels.width > 0, pixels.height > 0 else { return }
            if let kept = MvPictureCache.shared.image(for: source), kept.covers(pixels, fill: fill) {
                loaded = (source, kept.image)
                return
            }
            guard let image = await Self.load(source, pixels: pixels, fill: fill), !_Concurrency.Task.isCancelled else { return }
            loaded = (source, image)
        }
    }

    /// The size on screen in pixels, rounded up to a step so that small changes keep the image.
    private var pixels: CGSize {
        let step: CGFloat = 64
        return CGSize(width: (size.width * scale / step).rounded(.up) * step,
                      height: (size.height * scale / step).rounded(.up) * step)
    }

    nonisolated private static func load(_ source: Source, pixels: CGSize, fill: Bool) async -> CGImage? {
        let url: URL?
        switch source {
        case .asset(let name):
            guard !name.isEmpty else { return nil }
            let bundle = /* asset bundle */
            url = bundle.url(forResource: name, withExtension: nil)
                ?? bundle.url(forResource: name, withExtension: nil, subdirectory: "Resources")
        case .uri(let value):
            url = URL(string: value)
        }
        guard let url else { return nil }
        do {
            let bytes: Data
            switch url.scheme?.lowercased() {
            case "https", "http":
                let (data, response) = try await URLSession.shared.data(from: url)
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return nil }
                bytes = data
            case "file", "data":
                bytes = try Data(contentsOf: url)
            default: return nil
            }
            try _Concurrency.Task.checkCancellation()
            guard let decoded = MvPictureCache.decode(bytes, pixels: pixels, fill: fill) else { return nil }
            MvPictureCache.shared.keep(decoded, for: source)
            return decoded.image
        } catch { return nil }
    }
}

private struct MvPictureRequest: Hashable {
    let source: MvPicture.Source
    let pixels: CGSize
    func hash(into hasher: inout Hasher) {
        hasher.combine(source)
        hasher.combine(pixels.width)
        hasher.combine(pixels.height)
    }
}

/// A decoded image, and whether it has every pixel of the original.
final class MvDecodedPicture {
    let image: CGImage
    let complete: Bool
    init(image: CGImage, complete: Bool) {
        self.image = image
        self.complete = complete
    }

    /// Whether it has as many pixels as a frame of this size shows of it.
    func covers(_ pixels: CGSize, fill: Bool) -> Bool {
        if complete { return true }
        let across = pixels.width / CGFloat(image.width), down = pixels.height / CGFloat(image.height)
        return (fill ? max(across, down) : min(across, down)) <= 1
    }
}

/// The images of the whole app, which the system empties as it runs short of memory.
final class MvPictureCache: @unchecked Sendable {
    static let shared = MvPictureCache()
    private let images = NSCache<NSString, MvDecodedPicture>()

    private init() { images.totalCostLimit = 96 * 1024 * 1024 }

    func image(for source: MvPicture.Source) -> MvDecodedPicture? {
        images.object(forKey: Self.key(source))
    }

    func keep(_ decoded: MvDecodedPicture, for source: MvPicture.Source) {
        if let kept = image(for: source), kept.complete || kept.image.width >= decoded.image.width { return }
        images.setObject(decoded, forKey: Self.key(source), cost: decoded.image.bytesPerRow * decoded.image.height)
    }

    private static func key(_ source: MvPicture.Source) -> NSString {
        switch source {
        case .asset(let name): return "asset:\(name)" as NSString
        case .uri(let value): return "uri:\(value)" as NSString
        }
    }

    /// Decodes no more pixels than a frame of this size shows, and no more than 4096 across.
    static func decode(_ bytes: Data, pixels: CGSize, fill: Bool) -> MvDecodedPicture? {
        guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              var width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
              var height = properties[kCGImagePropertyPixelHeight] as? CGFloat,
              width > 0, height > 0 else { return nil }
        if let orientation = properties[kCGImagePropertyOrientation] as? UInt32, orientation >= 5 {
            swap(&width, &height)
        }
        let across = pixels.width / width, down = pixels.height / height
        let scale = min(fill ? max(across, down) : min(across, down), 1)
        let longest = max(width, height)
        let target = min((longest * scale).rounded(.up), 4096)
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                        kCGImageSourceCreateThumbnailWithTransform: true,
                                        kCGImageSourceShouldCacheImmediately: true,
                                        kCGImageSourceThumbnailMaxPixelSize: max(target, 1)]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return MvDecodedPicture(image: image, complete: target >= longest)
    }
}
