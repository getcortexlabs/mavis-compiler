import Foundation

/// An object used as a dictionary, as `Record<string, T>` is: string keys, in the order each was
/// first given a value, as JavaScript keeps them.
struct MvMap<Value> {
    // A computed value holds this token. Detach on the next write, even for an
    // existing key. Model values in the record need no Hashable conformance.
    final class Revision: Hashable, Sendable {
        static func == (a: Revision, b: Revision) -> Bool { a === b }
        func hash(into hasher: inout Hasher) { hasher.combine(ObjectIdentifier(self)) }
    }
    private(set) var revision = Revision()
    private(set) var keys: [String] = []
    private var storage: [String: Value] = [:]

    init() {}

    init(_ entries: [(String, Value)]) {
        for (key, value) in entries { self[key] = value }
    }

    subscript(key: String) -> Value? {
        get { storage[key] }
        set {
            if !isKnownUniquelyReferenced(&revision) { revision = Revision() }
            if let newValue {
                if storage.updateValue(newValue, forKey: key) == nil { keys.append(key) }
            } else if storage.removeValue(forKey: key) != nil {
                keys.removeAll { $0 == key }
            }
        }
    }

    var values: [Value] { keys.map { storage[$0]! } }

    var entries: [(String, Value)] { keys.map { ($0, storage[$0]!) } }

    func has(_ key: String) -> Bool { storage[key] != nil }

    func with(_ key: String, _ value: Value) -> MvMap {
        var copy = self
        copy[key] = value
        return copy
    }

    /// The input is enumerated before appending the new pair. JS puts array indices first.
    func refreshing(_ key: String, _ value: Value, keeping limit: Int) -> MvMap {
        func index(_ text: String) -> UInt32 {
            guard let n = UInt32(text), String(n) == text else { return .max }
            return n
        }
        let others = keys.filter { $0 != key }.sorted { index($0) < index($1) }
        var result = MvMap()
        for name in others.suffix(limit - 1) { result[name] = storage[name] }
        result[key] = value
        return result
    }

    func merging(_ other: MvMap) -> MvMap {
        var copy = self
        for key in other.keys { copy[key] = other.storage[key] }
        return copy
    }
}

extension MvMap: Equatable where Value: Equatable {
    static func == (a: MvMap, b: MvMap) -> Bool { a.keys == b.keys && a.storage == b.storage }
}

extension MvMap: Hashable where Value: Hashable {
    func hash(into hasher: inout Hasher) {
        hasher.combine(keys)
        for key in keys { hasher.combine(storage[key]) }
    }
}

extension MvMap: Sendable where Value: Sendable {}

/// JSON gives no order to the keys of an object here, so a record read from JSON has them sorted.
extension MvMap: Codable where Value: Codable {
    private struct Key: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        for key in container.allKeys.sorted(by: { $0.stringValue < $1.stringValue }) {
            self[key.stringValue] = try container.decode(Value.self, forKey: key)
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: Key.self)
        for key in keys { try container.encode(storage[key]!, forKey: Key(stringValue: key)) }
    }
}
