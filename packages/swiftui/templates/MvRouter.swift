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
          let index = patterns.firstIndex(where: { routeMatches(route: target, pattern: $0) })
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
