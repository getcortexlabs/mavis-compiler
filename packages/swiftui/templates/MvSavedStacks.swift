import Foundation

/// A single versioned snapshot for the window. Sheets (including login redirects)
/// are transient. Validate the complete envelope before considering any frame.
final class MvSavedStacks {
    init(patterns: [String], modals: [String], restricted: [String], maxAge: Double) {
        self.patterns = patterns
        self.modals = modals
        self.restricted = restricted
        self.maxAge = maxAge
    }

    private enum Scalar: Codable {
        case text(String)
        case number(Double)

        init(from decoder: Decoder) throws {
            let data = try decoder.singleValueContainer()
            if let text = try? data.decode(String.self) { self = .text(text) }
            else { self = .number(try data.decode(Double.self)) }
        }

        func encode(to encoder: Encoder) throws {
            var data = encoder.singleValueContainer()
            switch self {
            case .text(let text): try data.encode(text)
            case .number(let offset): try data.encode(offset)
            }
        }
    }
    private struct Draft: Codable {
        let version: Int
        let value: [String: Scalar]
    }
    private struct Page: Codable {
        let key: String
        let state: [String: Draft]
    }
    private var pages: [String: [String: Draft]] = [:]

    // Intercept only the removal of a live entry. A sheet above it keeps its owner.
    typealias Leave = (@escaping () -> Void) -> Bool
    private var guards: [String: Leave] = [:]
    func guardLeave(_ entry: String, check: Leave?) { guards[entry] = check }

    func blocked(_ frame: String, _ old: [String], _ next: [String], resume: @escaping () -> Void) -> Bool {
        for index in old.indices.reversed() where !next.indices.contains(index) || next[index] != old[index] {
            let entry = Self.key(frame, index, old[index])
            if let check = guards[entry], check({ [weak self] in
                self?.guards[entry] = nil
                resume()
            }) { return true }
        }
        return false
    }

    static func key(_ frame: String, _ index: Int, _ path: String) -> String {
        "\(frame.utf8.count):\(frame):\(index):\(path)"
    }

    func read(_ entry: String, _ key: String, _ field: String, _ limit: Int) -> String? {
        guard let draft = pages[entry]?[key], draft.version == 1, case .text(let text) = draft.value[field] else { return nil }
        return String(decoding: text.utf16.prefix(limit), as: UTF16.self)
    }

    func readOffset(_ entry: String, _ key: String) -> Double? {
        guard let draft = pages[entry]?[key], draft.version == 1, case .number(let offset) = draft.value["offset"],
              offset.isFinite, offset >= 0 else { return nil }
        return offset
    }

    func writeOffset(_ entry: String, _ key: String, _ offset: Double) {
        guard offset.isFinite, offset >= 0 else { return }
        store(entry, key, "offset", .number(offset))
    }

    func write(_ entry: String, _ key: String, _ field: String, _ value: String) {
        store(entry, key, field, .text(value))
    }

    private func store(_ entry: String, _ key: String, _ field: String, _ value: Scalar) {
        pages[entry, default: [:]][key] = Draft(version: 1, value: [field: value])
        if let data = try? JSONEncoder().encode(pages[entry]), data.count > 8192 { pages[entry] = nil }
    }

    private struct Snapshot: Codable {
        let version: Int
        let savedAt: Double
        let stacks: [String: [String]]
        var windowKey: String?
        var entries: [String: [Page]]?
    }

    let patterns: [String]
    let modals: [String]
    let restricted: [String]
    let maxAge: Double

    func load(_ raw: String?, allowed: Bool, now: Double = Date().timeIntervalSince1970 * 1000) -> [String: [String]] {
        pages.removeAll()
        guard let raw, let state = try? JSONDecoder().decode(Snapshot.self, from: Data(raw.utf8)),
              state.windowKey == nil, state.version == 2, state.savedAt <= now,
              now - state.savedAt <= maxAge else { return [:] }
        let visible: [String: [String]] = state.stacks.compactMapValues { paths in
            var stack: [String] = []
            for path in paths {
                guard path.hasPrefix("/"), let pattern = patterns.first(where: { routeMatches(route: path, pattern: $0) })
                else { return nil }
                if modals.contains(pattern) || (!allowed && restricted.contains(pattern)) { break }
                stack.append(path)
            }
            return stack.isEmpty ? nil : stack
        }
        for (name, stack) in visible {
            guard let entries = state.entries?[name], entries.count == state.stacks[name]?.count else { continue }
            for (i, path) in stack.enumerated() {
                let key = Self.key(name, i, path)
                let page = entries[i]
                if page.key == key, !page.state.isEmpty,
                   let data = try? JSONEncoder().encode(page.state), data.count <= 8192 { pages[key] = page.state }
            }
        }
        return visible
    }

    func save(_ frames: [String: [String]], now: Double = Date().timeIntervalSince1970 * 1000) -> String? {
        let paths = frames.mapValues { stack in
            Array(stack.prefix { path in
                !modals.contains { routeMatches(route: path, pattern: $0) }
            })
        }
        var entries: [String: [Page]] = [:]
        var kept: [String: [String: Draft]] = [:]
        for (name, stack) in paths where !pages.isEmpty {
            entries[name] = stack.enumerated().map { i, path in
                let key = Self.key(name, i, path)
                kept[key] = pages[key]
                return Page(key: key, state: pages[key] ?? [:])
            }
        }
        pages = kept
        let snapshot = Snapshot(version: 2, savedAt: now.rounded(.down), stacks: paths, entries: kept.isEmpty ? nil : entries)
        return (try? JSONEncoder().encode(snapshot)).map { String(decoding: $0, as: UTF8.self) }
    }
}
