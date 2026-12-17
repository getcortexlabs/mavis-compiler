import Foundation

/// Version 2 of the vue-router-ns recording. Retain only matched patterns,
/// declared frame names and opaque IDs. Never keep the live path or query.
@MainActor
final class MvRouteDiagnostics {
    private let patterns: [String]
    private let maxEvents: Int, maxRecords: Int, maxBytes: Int
    private let routerId = UUID().uuidString
    private let captureId = UUID().uuidString
    private let startedAt = Int(Date().timeIntervalSince1970 * 1000)
    private let origin = ProcessInfo.processInfo.systemUptime
    private var time: Int { Int((ProcessInfo.processInfo.systemUptime - origin) * 1000) }
    private var sequence = 0, eventId = 0
    private var totalMs = 0.0, maxMs = 0.0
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

    func event(_ name: String, _ location: String, _ operation: String = "push") {
        let route = pattern(location)
        if events.count == maxEvents { events.removeFirst() }
        events.append(route)
        guard maxRecords > 0 else { return }
        let start = ProcessInfo.processInfo.systemUptime
        eventId += 1
        let now = time
        let event: [String: Any] = ["id": eventId, "routerId": routerId, "time": now,
            "stackId": name, "phase": "navigation", "status": "event", "operation": operation,
            "outcome": "success", "route": route]
        append(["kind": "event", "event": event, "time": now], start)
    }

    func capture(_ boundary: String, _ frames: [(String, [String], Bool)]) {
        guard maxRecords > 0 else { return }
        let start = ProcessInfo.processInfo.systemUptime
        let now = time
        let stacks: [[String: Any]] = frames.map { name, paths, _ in
            let logical: [[String: Any]] = paths.enumerated().map { index, path in
                ["id": "\(name):\(index)", "route": pattern(path), "active": index == paths.count - 1,
                 "awaitingResult": false]
            }
            return ["id": name, "name": name, "modal": false, "busy": false, "logical": logical, "native": []]
        }
        let snapshot: [String: Any] = ["routerId": routerId, "time": now, "stopped": false,
                                       "stacks": stacks, "issues": []]
        let observations: [[String: Any]] = frames.map { name, _, selected in
            ["stackId": name, "closed": false, "selected": selected, "routerFocused": selected,
             "inputFocused": NSNull(), "hostVisible": NSNull(), "tab": NSNull()]
        }
        var record: [String: Any] = ["kind": "checkpoint", "time": now, "boundary": boundary,
                                     "snapshot": snapshot, "observations": observations]
        if boundary == "event" { record["eventId"] = eventId }
        append(record, start)
    }

    private func append(_ fields: [String: Any], _ start: TimeInterval) {
        sequence += 1
        var record = fields
        record["sequence"] = sequence
        record["epoch"] = 0
        guard var data = try? JSONSerialization.data(withJSONObject: record, options: .withoutEscapingSlashes) else { return }
        if data.count + 2 > maxBytes {
            var gap: [String: Any] = ["kind": "gap", "reason": "oversized", "sequence": sequence, "epoch": 0]
            gap["time"] = fields["time"]
            gap["boundary"] = fields["boundary"]
            gap["eventId"] = (fields["event"] as? [String: Any])?["id"] ?? fields["eventId"]
            guard let compact = try? JSONSerialization.data(withJSONObject: gap) else { return }
            data = compact
        }
        while !records.isEmpty && (records.count >= maxRecords || retainedBytes + data.count + 1 > maxBytes) {
            retainedBytes -= records.removeFirst().count + (records.isEmpty ? 0 : 1)
            droppedRecords += 1
        }
        retainedBytes += data.count + (records.isEmpty ? 0 : 1)
        records.append(data)
        let elapsed = (ProcessInfo.processInfo.systemUptime - start) * 1000
        totalMs += elapsed
        maxMs = max(maxMs, elapsed)
    }

    func export() -> String {
        let header: [String: Any] = ["version": 2, "captureId": captureId, "routerId": routerId,
            "clock": "monotonic", "startedAt": startedAt, "stopped": false, "epoch": 0,
            "limits": ["maxRecords": maxRecords, "maxBytes": maxBytes],
            "droppedRecords": droppedRecords, "clearedRecords": 0, "retainedBytes": retainedBytes,
            "overhead": ["samples": sequence, "totalMs": totalMs, "maxMs": maxMs] as [String: Any]]
        guard let json = try? JSONSerialization.data(withJSONObject: header) else { return "{}" }
        let rows = records.map { String(decoding: $0, as: UTF8.self) }.joined(separator: ",")
        return String(decoding: json.dropLast(), as: UTF8.self) + ",\"records\":[" + rows + "]}"
    }

    func metric(_ key: String) -> Double {
        Double(key == "records" ? records.count : key == "retainedBytes" ? retainedBytes : droppedRecords)
    }
}

@MainActor func routeCheckpoint() { RouterStore.shared.capture("manual") }
@MainActor func routeMetric(metric: String) -> Double { RouterStore.shared.diagnostics.metric(metric) }
@MainActor func routeSnapshot() -> String { RouterStore.shared.diagnostics.export() }

@MainActor func routeRecords(kinds: Bool) -> [String] {
    RouterStore.shared.diagnostics.records.map { data in
        if !kinds { return String(decoding: data, as: UTF8.self) }
        let record = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        return record?["kind"] as? String ?? "gap"
    }
}
