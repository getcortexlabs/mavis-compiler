package mavis.generated

import java.net.URLDecoder

/** The parts of a path of the app, as `profile` and `2` of `/profile/2?tab=posts`. */
private fun routeParts(path: String): List<String> =
    routePath(path).split('/').filter { it.isNotEmpty() }

/** Whether a path of the app, as `/profile/2`, is one of a route, as `/profile/:id`. */
fun routeMatches(route: String, pattern: String): Boolean {
    val given = routeParts(route)
    val wanted = routeParts(pattern)
    return given.size == wanted.size && given.zip(wanted).all { (part, name) -> name.startsWith(":") || part.equals(name, ignoreCase = true) }
}

/** What a path gives a param of its route, as `2` for `id` of `/profile/:id`. */
fun routeParam(route: String, pattern: String, name: String): String {
    val given = routeParts(route)
    val at = routeParts(pattern).indexOf(":$name")
    if (at < 0 || at >= given.size) return ""
    return runCatching { URLDecoder.decode(given[at].replace("+", "%2B"), "UTF-8") }.getOrDefault(given[at])
}

fun routePath(route: String): String = route.substringBefore('?').substringBefore('#')

/** Keep the root in the frame so replacing it does not leave a spurious back entry. */
fun routeStack(stack: List<String>, target: String, action: String, patterns: List<String>,
               parents: List<String>, clearHistory: Boolean): List<String> {
    if (action == "backToRoot") return stack.take(1)
    if (action == "back") return if (stack.size > 1) stack.dropLast(1) else stack
    if (!target.startsWith('/') || (!clearHistory && stack.lastOrNull() == target)) return stack
    val index = patterns.indexOfFirst { routeMatches(target, it) }
    if (index < 0) return stack

    val chain = mutableListOf(target)
    if (parents.isNotEmpty()) {
        val names = routeParts(patterns[index])
        val parts = routeParts(target)
        var parent = parents[index]
        while (parent.isNotEmpty() && chain.size <= patterns.size) {
            val position = patterns.indexOf(parent)
            if (position < 0) break
            val location = routeParts(parent).joinToString("/", prefix = "/") { part ->
                if (part.startsWith(':')) parts.getOrNull(names.indexOf(part)) ?: part else part
            }
            if (!clearHistory && location == stack.lastOrNull()) break
            chain.add(0, location)
            parent = parents[position]
        }
    }
    if (clearHistory) return chain
    return (if (action == "replace") stack.dropLast(1) else stack) + chain
}

/** A scalar query read is absent for a bare key or a repeated key. */
fun routeQuery(route: String, name: String): String? {
    fun decode(value: String) = runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
    var found: String? = null
    for (part in route.substringBefore('#').substringAfter('?', "").split('&')) {
        if (decode(part.substringBefore('=')) != name) continue
        if ('=' !in part || found != null) return null
        found = decode(part.substringAfter('='))
    }
    return found
}

fun routeNavigate(stack: List<String>, target: String, action: String, patterns: List<String>,
                  parents: List<String>, clearHistory: Boolean, modals: List<String>,
                  restricted: List<String>, allowed: Boolean, redirect: String, query: String): List<String> {
    if (!target.startsWith('/')) return stack
    val pattern = patterns.firstOrNull { routeMatches(target, it) } ?: return stack
    if (!allowed && pattern in restricted) {
        val encoded = java.net.URLEncoder.encode(target, "UTF-8").replace("%21", "!").replace("%27", "'")
            .replace("%28", "(").replace("%29", ")").replace("%7E", "~")
        val next = redirect + if (query.isEmpty()) "" else "?$query=$encoded"
        // A redirect cannot rebuild protected parents or discard the presenting page.
        if (redirect in modals) return if (stack.lastOrNull() == next) stack else stack + next
        return routeStack(stack, next, action, patterns, emptyList(), false)
    }
    if (pattern in modals) return if (stack.lastOrNull() == target) stack else stack + target
    return routeStack(stack, target, action, patterns, parents, clearHistory)
}

fun routePrune(stack: List<String>, patterns: List<String>, restricted: List<String>, initial: String): List<String> =
    stack.takeWhile { location ->
        val pattern = patterns.firstOrNull { routeMatches(location, it) }
        pattern != null && pattern !in restricted
    }.ifEmpty { listOf(initial) }
