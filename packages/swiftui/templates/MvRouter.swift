import Foundation

/// The parts of a path of the app, as `profile` and `2` of `/profile/2?tab=posts`.
private func routeParts(_ path: String) -> [Substring] {
    routePath(route: path).split(separator: "/")
}

/// Whether a path of the app, as `/profile/2`, is one of a route, as `/profile/:id`.
func routeMatches(route: String, pattern: String) -> Bool {
    let given = routeParts(route)
    let wanted = routeParts(pattern)
    guard given.count == wanted.count else { return false }
    return zip(given, wanted).allSatisfy { part, name in name.hasPrefix(":") || part.lowercased() == name.lowercased() }
}

/// What a path gives a param of its route, as `2` for `id` of `/profile/:id`.
func routeParam(route: String, pattern: String, name: String) -> String {
    let given = routeParts(route)
    guard let at = routeParts(pattern).firstIndex(of: Substring(":" + name)), at < given.count else {
        return ""
    }
    let part = String(given[at])
    return part.removingPercentEncoding ?? part
}

func routePath(route: String) -> String {
    String(route.prefix { $0 != "?" && $0 != "#" })
}

/// A NativeScript frame includes its first entry. Back never removes it, but replace can change it.
func routeStack(stack: [String], target: String, action: String, patterns: [String],
                parents: [String], clearHistory: Bool) -> [String] {
    if action == "backToRoot" { return Array(stack.prefix(1)) }
    if action == "back" { return stack.count > 1 ? Array(stack.dropLast()) : stack }
    guard target.hasPrefix("/"),
          let index = routePosition(target, patterns)
    else { return stack }
    if !clearHistory && stack.last == target { return stack }

    // Reuse the original encoded segments, including an escaped slash inside a parameter.
    var chain = [target]
    if !parents.isEmpty {
        let names = routeParts(patterns[index])
        let parts = routeParts(target)
        var parent = parents[index]
        while !parent.isEmpty, let position = patterns.firstIndex(of: parent), chain.count <= patterns.count {
            let path = routeParts(parent).map { part -> String in
                guard part.hasPrefix(":"), let i = names.firstIndex(of: part) else { return String(part) }
                return String(parts[i])
            }
            let location = "/" + path.joined(separator: "/")
            if !clearHistory && location == stack.last { break }
            chain.insert(location, at: 0)
            parent = parents[position]
        }
    }
    if clearHistory { return chain }
    let base = action == "replace" ? Array(stack.dropLast()) : stack
    return base + chain
}

/// A scalar query read is absent for a bare key or repeated key (an array in vue-router-ns).
func routeQuery(route: String, name: String) -> String? {
    let beforeHash = route.prefix { $0 != "#" }
    guard let start = beforeHash.firstIndex(of: "?") else { return nil }
    func decode(_ value: Substring) -> String {
        String(value).replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? String(value)
    }
    var found: String?
    for part in beforeHash[beforeHash.index(after: start)...].split(separator: "&") {
        let pair = part.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
        if decode(pair[0]) != name { continue }
        guard pair.count == 2, found == nil else { return nil }
        found = decode(pair[1])
    }
    return found
}

func routeNavigate(stack: [String], target: String, action: String, patterns: [String], parents: [String],
                   clearHistory: Bool, modals: [String], restricted: [String], allowed: Bool,
                   redirect: String, query: String) -> [String] {
    guard target.hasPrefix("/"), let position = routePosition(target, patterns) else { return stack }
    let pattern = patterns[position]
    if !allowed && restricted.contains(pattern) {
        let safe = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        guard let encoded = target.addingPercentEncoding(withAllowedCharacters: safe) else { return stack }
        let next = redirect + (query.isEmpty ? "" : "?" + query + "=" + encoded.replacingOccurrences(of: "%20", with: "+"))
        // A redirect cannot rebuild protected parents or discard the presenting page.
        if modals.contains(redirect) { return stack.last == next ? stack : stack + [next] }
        return routeStack(stack: stack, target: next, action: action, patterns: patterns, parents: [], clearHistory: false)
    }
    if modals.contains(pattern) { return stack.last == target ? stack : stack + [target] }
    return routeStack(stack: stack, target: target, action: action, patterns: patterns, parents: parents, clearHistory: clearHistory)
}

func routePrune(stack: [String], patterns: [String], restricted: [String], initial: String) -> [String] {
    let visible = stack.prefix { location in
        guard let pattern = patterns.first(where: { routeMatches(route: location, pattern: $0) }) else { return false }
        return !restricted.contains(pattern)
    }
    return visible.isEmpty ? [initial] : Array(visible)
}

/// Validate escapes before parsing. Keep the original encoding of params, query and hash.
func routeLink(url: String, scheme: String, patterns: [String]) -> String {
    let text = url.trimmingCharacters(in: .whitespacesAndNewlines)
    guard text.lowercased().hasPrefix(scheme + ":"),
          !text.contains(where: { $0.isWhitespace || $0 == "\\" || $0.asciiValue.map { $0 < 32 || $0 == 127 } == true }),
          text.removingPercentEncoding != nil else { return "" }
    let rest = text.dropFirst(scheme.count + 1)
    let path = rest.prefix { $0 != "?" && $0 != "#" }
    if path.hasPrefix("//") && path.dropFirst(2).prefix(while: { $0 != "/" }).contains("@") { return "" }
    let route = "/" + path.split(separator: "/").joined(separator: "/") + String(rest.dropFirst(path.count))
    return patterns.contains { routeMatches(route: route, pattern: $0) } ? route : ""
}

func routeFrame(route: String, frames: [String], fallback: String) -> String {
    guard let first = routeParts(route).first, frames.contains(String(first)) else { return fallback }
    return String(first)
}

/// Native pages and catalogs ship in the binary. Explicit preparation on the
/// calling thread warms only indices. The two bounded caches never retain rows.
final class MvRouteIndices: @unchecked Sendable {
    private struct Entry {
        let key: [String]
        let index: Int
        let expires: TimeInterval
    }
    private let lock = NSLock()
    private var entries: [Entry] = []

    func put(_ key: [String], _ index: Int, capacity: Int, ttl: Int, now: TimeInterval = ProcessInfo.processInfo.systemUptime) {
        lock.lock()
        defer { lock.unlock() }
        guard capacity > 0 && ttl > 0 else { return }
        entries.removeAll { $0.key == key || $0.expires <= now }
        if entries.count >= capacity { entries.removeFirst(entries.count - capacity + 1) }
        entries.append(Entry(key: key, index: index, expires: now + Double(ttl) / 1000))
    }

    func remove(_ matches: ([String]) -> Bool) {
        lock.lock()
        defer { lock.unlock() }
        entries.removeAll { matches($0.key) }
    }

    func clear() {
        lock.lock()
        defer { lock.unlock() }
        entries.removeAll()
    }

    func get(_ key: [String], now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        return entries.first { $0.expires > now && $0.key == key }?.index
    }
}
private let preparedRoutes = MvRouteIndices()
private let preparedCatalogs = MvRouteIndices()

func routePreload(route: String, patterns: [String], capacity: Double, ttl: Double) {
    guard route.hasPrefix("/"), let index = patterns.firstIndex(where: { routeMatches(route: route, pattern: $0) }) else { return }
    preparedRoutes.put([routePath(route: route)] + patterns, index, capacity: Int(capacity), ttl: Int(ttl))
}

private func routePosition(_ route: String, _ patterns: [String]) -> Int? {
    preparedRoutes.get([routePath(route: route)] + patterns) ?? patterns.firstIndex { routeMatches(route: route, pattern: $0) }
}

func routePreloadData(route: String, pattern: String, param: String, prefix: String, keys: [String], capacity: Double, ttl: Double) {
    guard routePath(route: route).hasPrefix(prefix), routeMatches(route: route, pattern: pattern) else { return }
    let id = routeParam(route: route, pattern: pattern, name: param)
    if let index = keys.firstIndex(of: id) {
        preparedCatalogs.put([pattern, id], index, capacity: Int(capacity), ttl: Int(ttl))
    }
}

func routeFind<Row>(rows: [Row], pattern: String, id: String, matches: (Row) -> Bool) -> Row? {
    if let index = preparedCatalogs.get([pattern, id]), rows.indices.contains(index), matches(rows[index]) {
        return rows[index]
    }
    return rows.first(where: matches)
}

func routeClearPreloads() {
    preparedRoutes.clear()
    preparedCatalogs.clear()
}

func routeRelease(route: String) {
    preparedRoutes.remove { $0.first == routePath(route: route) }
    preparedCatalogs.remove { key in
        key.count == 2 && routeMatches(route: route, pattern: key[0]) &&
            routeParts(route).contains(Substring(key[1]))
    }
}
