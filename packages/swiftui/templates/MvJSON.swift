import Foundation
import CoreFoundation

/// Parsed JSON stays opaque until a guard proves the primitive type. In particular, an
/// NSNumber wrapping a Boolean must never pass a numeric guard, even for true and false.
struct MvJSON {
    let raw: Any?
    private let original: String?
    static func isInteger(_ n: Double) -> Bool { n.isFinite && n.rounded(.towardZero) == n }

    static func parse(_ source: String) throws -> Self {
        let value = try JSONSerialization.jsonObject(with: Data(source.utf8), options: .fragmentsAllowed)
        return Self(raw: value, original: source)
    }

    static func encode<T: Encodable>(_ value: T) -> String? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
        guard let data = try? encoder.encode(value) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    func field(_ key: String) -> Self { Self(raw: (raw as? [String: Any])?[key], original: nil) }

    /// Only look at keys of the outer object. Foundation's decoded dictionary has lost their order.
    var keys: [String] {
        guard let original else { return [] }
        let bytes = Array(original.utf8)
        var index = 0, depth = 0
        var result: [String] = []
        var seen = Set<String>()
        while index < bytes.count {
            switch bytes[index] {
            case 123, 91: depth += 1
            case 125, 93: depth -= 1
            case 34:
                let start = index
                index += 1
                while index < bytes.count && bytes[index] != 34 {
                    if bytes[index] == 92 { index += 1 }
                    index += 1
                }
                if depth == 1, index < bytes.count {
                    var next = index + 1
                    while next < bytes.count && [9, 10, 13, 32].contains(bytes[next]) { next += 1 }
                    if next < bytes.count && bytes[next] == 58,
                       let key = try? JSONDecoder().decode(String.self, from: Data(bytes[start...index])),
                       seen.insert(key).inserted { result.append(key) }
                }
            default: break
            }
            index += 1
        }
        func order(_ key: String) -> UInt32 {
            guard let number = UInt32(key), String(number) == key else { return .max }
            return number
        }
        return result.sorted { order($0) < order($1) }
    }

    var typeOf: String {
        if raw == nil { return "undefined" }
        if raw is String { return "string" }
        if let n = raw as? NSNumber {
            return CFGetTypeID(n) == CFBooleanGetTypeID() ? "boolean" : "number"
        }
        return "object"
    }

    var isArray: Bool { raw is [Any] }
    var strings: [String] { (raw as? [Any])?.compactMap { $0 as? String } ?? [] }
    var text: String { raw as? String ?? "" }
    var number: Double { (raw as? NSNumber)?.doubleValue ?? .nan }
    var flag: Bool { (raw as? NSNumber)?.boolValue ?? false }
    var finite: Bool { typeOf == "number" && number.isFinite }
    var integer: Bool { finite && number.rounded(.towardZero) == number }
    var truthy: Bool {
        switch typeOf {
        case "number": return number != 0 && !number.isNaN
        case "string": return !text.isEmpty
        case "boolean": return flag
        default: return raw != nil && !(raw is NSNull)
        }
    }
    var render: String {
        guard let raw, let data = try? JSONSerialization.data(withJSONObject: raw, options: .fragmentsAllowed)
            else { return "undefined" }
        return String(decoding: data, as: UTF8.self)
    }
}
