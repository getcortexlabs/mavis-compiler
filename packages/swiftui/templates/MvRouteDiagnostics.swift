import Foundation

/// Only route patterns and declared frame names reach the buffers. Never retain the
/// live stack, its resolved parameters, its query, or state from a page.
@MainActor
final class MvRouteDiagnostics {
    private let patterns: [String]
    private let maxEvents: Int, maxRecords: Int, maxBytes: Int
    private var sequence = 0
    private(set) var events: [String] = []
    private(set) var records: [Data] = []
    private(set) var retainedBytes = 2
    private(set) var droppedRecords = 0

    init(patterns: [String], maxEvents: Int, maxRecords: Int, maxBytes: Int) {
        self.patterns = patterns
        self.maxEvents = maxEvents
        self.maxRecords = maxRecords
        self.maxBytes = maxBytes
    }

    private func pattern(_ location: String) -> String {
        patterns.first { routeMatches(route: location, pattern: $0) } ?? "?"
    }

    func event(_ name: String, _ location: String) {
        let route = pattern(location)
        if events.count == maxEvents { events.removeFirst() }
        events.append(route)
        append(["kind": "event", "stack": name, "route": route])
    }

    func capture(_ boundary: String, _ frames: [(String, [String], Bool)]) {
        guard maxRecords > 0 else { return }
        let stacks: [[String: Any]] = frames.map { name, paths, selected in
            ["name": name, "selected": selected, "routes": paths.map(pattern)]
        }
        append(["kind": "checkpoint", "boundary": boundary, "stacks": stacks])
    }

    private func append(_ fields: [String: Any]) {
        guard maxRecords > 0 else { return }
        sequence += 1
        var record = fields
        record["sequence"] = sequence
        guard var data = try? JSONSerialization.data(withJSONObject: record, options: .withoutEscapingSlashes) else { return }
        if data.count + 2 > maxBytes {
            data = Data("{\"kind\":\"gap\",\"reason\":\"oversized\",\"sequence\":\(sequence)}".utf8)
        }
        while !records.isEmpty && (records.count >= maxRecords || retainedBytes + data.count + 1 > maxBytes) {
            retainedBytes -= records.removeFirst().count + (records.isEmpty ? 0 : 1)
            droppedRecords += 1
        }
        retainedBytes += data.count + (records.isEmpty ? 0 : 1)
        records.append(data)
    }

    func metric(_ key: String) -> Double {
        Double(key == "records" ? records.count : key == "retainedBytes" ? retainedBytes : droppedRecords)
    }
}

@MainActor func routeCheckpoint() { RouterStore.shared.capture("manual") }
@MainActor func routeMetric(metric: String) -> Double { RouterStore.shared.diagnostics.metric(metric) }

@MainActor func routeRecords(kinds: Bool) -> [String] {
    RouterStore.shared.diagnostics.records.map { data in
        if !kinds { return String(decoding: data, as: UTF8.self) }
        let record = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        return record?["kind"] as? String ?? "gap"
    }
}
