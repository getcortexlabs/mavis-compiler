import SwiftUI
import CoreText

/// Register the packaged font once, using its PostScript name regardless of the file name.
@MainActor
enum MvBundledFont {
    private static var names: [String: String] = [:]

    static func font(_ file: String, size: CGFloat, weight: Font.Weight?) -> Font {
        let name: String
        if let known = names[file] {
            name = known
        } else {
            let bundle = /* asset bundle */
            let url = bundle.url(forResource: file, withExtension: nil)
                ?? bundle.url(forResource: file, withExtension: nil, subdirectory: "Resources")
            guard let url, let provider = CGDataProvider(url: url as CFURL),
                  let font = CGFont(provider), let postScript = font.postScriptName else {
                assertionFailure("Cannot open bundled font \(file)")
                return .system(size: size, weight: weight)
            }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            name = postScript as String
            names[file] = name
        }
        let custom = Font.custom(name, size: size, relativeTo: .body)
        return weight.map { custom.weight($0) } ?? custom
    }
}
