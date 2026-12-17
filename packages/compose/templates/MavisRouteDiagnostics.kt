package mavis.generated

import mavis.generated.platform.routeMatches

/** The buffer owns only static patterns, frame names and selection flags. */
internal class MvRouteDiagnostics(private val patterns: List<String>, private val maxEvents: Int,
                                  private val maxRecords: Int, private val maxBytes: Int) {
    private var sequence = 0L
    val events = ArrayDeque<String>()
    val records = ArrayDeque<ByteArray>()
    var retainedBytes = 2
        private set
    var droppedRecords = 0L
        private set

    private fun pattern(location: String) = patterns.firstOrNull { routeMatches(location, it) } ?: "?"

    private fun quote(text: String) = buildString {
        append('"')
        for (c in text) when {
            c == '"' || c == '\\' -> append('\\').append(c)
            c < ' ' -> append("\\u").append(c.code.toString(16).padStart(4, '0'))
            else -> append(c)
        }
        append('"')
    }

    fun event(name: String, location: String) {
        val route = pattern(location)
        if (events.size == maxEvents) events.removeFirst()
        events.addLast(route)
        appendRecord("\"kind\":\"event\",\"stack\":" + quote(name) + ",\"route\":" + quote(route))
    }

    fun capture(boundary: String, frames: List<Triple<String, List<String>, Boolean>>) {
        if (maxRecords == 0) return
        val stacks = frames.joinToString(",", "[", "]") { (name, paths, selected) ->
            val routes = paths.joinToString(",", "[", "]") { quote(pattern(it)) }
            "{\"name\":" + quote(name) + ",\"selected\":" + selected + ",\"routes\":" + routes + "}"
        }
        appendRecord("\"kind\":\"checkpoint\",\"boundary\":" + quote(boundary) + ",\"stacks\":" + stacks)
    }

    private fun appendRecord(fields: String) {
        if (maxRecords == 0) return
        sequence++
        var bytes = "{$fields,\"sequence\":$sequence}".encodeToByteArray()
        if (bytes.size + 2 > maxBytes)
            bytes = "{\"kind\":\"gap\",\"reason\":\"oversized\",\"sequence\":$sequence}".encodeToByteArray()
        while (records.isNotEmpty() && (records.size >= maxRecords || retainedBytes + bytes.size + 1 > maxBytes)) {
            retainedBytes -= records.removeFirst().size + (if (records.isEmpty()) 0 else 1)
            droppedRecords++
        }
        retainedBytes += bytes.size + (if (records.isEmpty()) 0 else 1)
        records.addLast(bytes)
    }

    fun metric(key: String): Double = when (key) {
        "records" -> records.size.toDouble()
        "retainedBytes" -> retainedBytes.toDouble()
        else -> droppedRecords.toDouble()
    }
}

internal fun routeCheckpoint() = RouterStore.capture("manual")
internal fun routeMetric(metric: String) = RouterStore.diagnostics.metric(metric)

internal fun routeRecords(kinds: Boolean) = RouterStore.diagnostics.records.map {
    val json = it.decodeToString()
    if (kinds) json.substringAfter("\"kind\":\"").substringBefore('"') else json
}
