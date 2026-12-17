import Foundation

extension MvJSON {
    func record<T: Decodable>(_ type: T.Type, limit: Int?, accept: (String, T) -> Bool) -> MvMap<T> {
        guard let fields = raw as? [String: Any] else { return MvMap() }
        let decoder = JSONDecoder()
        var entries: [(String, T)] = []
        for key in keys {
            guard let value = fields[key],
                  let data = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed),
                  let item = try? decoder.decode(type, from: data), accept(key, item) else { continue }
            entries.append((key, item))
        }
        return MvMap(Array(entries.suffix(limit ?? entries.count)))
    }

    // Preserve insertion order for stores that keep the last N entries.
    static func encodeRecord<T: Encodable>(_ value: MvMap<T>) -> String? {
        var entries: [String] = []
        for (key, item) in value.entries {
            guard let name = encode(key), let body = encode(item) else { return nil }
            entries.append(name + ":" + body)
        }
        return "{" + entries.joined(separator: ",") + "}"
    }
}
