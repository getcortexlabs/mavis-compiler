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
    val index = routePosition(target, patterns)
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
    val pattern = patterns.getOrNull(routePosition(target, patterns)) ?: return stack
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

/** Validate escapes strictly without decoding a slash inside a path parameter. */
fun routeLink(url: String, scheme: String, patterns: List<String>): String {
    val text = url.trim()
    if (!text.startsWith(scheme + ":", ignoreCase = true) ||
        text.any { it.isWhitespace() || it == '\\' || it.code < 32 || it.code == 127 }) return ""
    if ('%' in text) {
        val bytes = java.io.ByteArrayOutputStream()
        var i = 0
        while (i < text.length) {
            if (text[i++] != '%') {
                bytes.write(0)
                continue
            }
            if (i + 2 > text.length) return ""
            val high = text[i++].digitToIntOrNull(16) ?: return ""
            val low = text[i++].digitToIntOrNull(16) ?: return ""
            bytes.write(high * 16 + low)
        }
        if (runCatching { bytes.toByteArray().decodeToString(throwOnInvalidSequence = true) }.isFailure) return ""
    }
    val rest = text.substring(scheme.length + 1)
    val path = routePath(rest)
    if (path.startsWith("//") && '@' in path.drop(2).substringBefore('/')) return ""
    val route = "/" + routeParts(path).joinToString("/") + rest.drop(path.length)
    return if (patterns.any { routeMatches(route, it) }) route else ""
}

fun routeFrame(route: String, frames: List<String>, fallback: String): String =
    routeParts(route).firstOrNull()?.takeIf { it in frames } ?: fallback

/** Preparation is synchronous. Cache indices only, never catalog objects. */
internal class MvRouteIndices {
    private val entries = linkedMapOf<List<String>, Pair<Int, Long>>()

    @Synchronized fun put(key: List<String>, index: Int, capacity: Long, ttl: Long, now: Long = System.nanoTime() / 1_000_000) {
        if (capacity <= 0 || ttl <= 0) return
        entries.remove(key)
        entries.values.removeAll { it.second <= now }
        while (entries.size >= capacity) entries.remove(entries.keys.first())
        entries[key] = index to now + ttl
    }

    @Synchronized fun clear() = entries.clear()
    @Synchronized fun remove(matches: (List<String>) -> Boolean) { entries.keys.removeAll(matches) }

    @Synchronized fun get(key: List<String>, now: Long = System.nanoTime() / 1_000_000): Int? =
        entries[key]?.takeIf { it.second > now }?.first
}

private val preparedRoutes = MvRouteIndices()
private val preparedCatalogs = MvRouteIndices()

fun routePreload(route: String, patterns: List<String>, capacity: Double, ttl: Double) {
    if (!route.startsWith('/')) return
    val index = patterns.indexOfFirst { routeMatches(route, it) }
    if (index >= 0) preparedRoutes.put(listOf(routePath(route)) + patterns, index, capacity.toLong(), ttl.toLong())
}

private fun routePosition(route: String, patterns: List<String>): Int =
    preparedRoutes.get(listOf(routePath(route)) + patterns) ?: patterns.indexOfFirst { routeMatches(route, it) }

fun routePreloadData(route: String, pattern: String, param: String, prefix: String, keys: List<String>, capacity: Double, ttl: Double) {
    if (!routePath(route).startsWith(prefix) || !routeMatches(route, pattern)) return
    val id = routeParam(route, pattern, param)
    val index = keys.indexOf(id)
    if (index >= 0) preparedCatalogs.put(listOf(pattern, id), index, capacity.toLong(), ttl.toLong())
}

fun <Row> routeFind(rows: List<Row>, pattern: String, id: String, matches: (Row) -> Boolean): Row? {
    val index = preparedCatalogs.get(listOf(pattern, id))
    if (index != null && index in rows.indices && matches(rows[index])) return rows[index]
    return rows.firstOrNull(matches)
}

fun routeClearPreloads() {
    preparedRoutes.clear()
    preparedCatalogs.clear()
}

fun routeRelease(route: String) {
    preparedRoutes.remove { it.firstOrNull() == routePath(route) }
    preparedCatalogs.remove { it.size == 2 && routeMatches(route, it[0]) && it[1] in routeParts(route) }
}
