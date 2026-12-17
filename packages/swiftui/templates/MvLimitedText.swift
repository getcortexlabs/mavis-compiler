import SwiftUI

/// Bound edits by UTF-16 length without splitting a surrogate pair.
func mvLimitedText(_ source: Binding<String>, _ limit: Int) -> Binding<String> {
    Binding(get: { source.wrappedValue }, set: { next in
        let units = next.utf16
        guard units.count > limit else {
            source.wrappedValue = next
            return
        }
        var prefix = units.prefix(limit)
        if let last = prefix.last, (0xD800...0xDBFF).contains(last) { prefix = prefix.dropLast() }
        source.wrappedValue = String(decoding: prefix, as: UTF16.self)
    })
}
