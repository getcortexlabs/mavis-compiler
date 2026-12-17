package mavis.generated

import kotlinx.serialization.json.*
import mavis.generated.platform.routeMatches

/** vue-router-ns v2 recording. Only static route patterns leave the collector. */
internal class MvRouteDiagnostics(private val patterns: List<String>, private val maxEvents: Int,
                                  private val maxRecords: Int, private val maxBytes: Int) {
    private val routerId = java.util.UUID.randomUUID().toString()
    private val captureId = java.util.UUID.randomUUID().toString()
    private val startedAt = System.currentTimeMillis()
    private val origin = System.nanoTime()
    private var sequence = 0L
    private var eventId = 0L
    private var totalMs = 0.0
    private var maxMs = 0.0
    val events = ArrayDeque<String>()
    val records = ArrayDeque<ByteArray>()
    var retainedBytes = 2
        private set
    var droppedRecords = 0L
        private set

    private fun pattern(location: String) = patterns.firstOrNull { routeMatches(location, it) } ?: "?"

    fun event(name: String, location: String, operation: String = "push") {
        val route = pattern(location)
        if (events.size == maxEvents) events.removeFirst()
        events.addLast(route)
        if (maxRecords == 0) return
        eventId++
        appendRecord("event", related = eventId) { time ->
            putJsonObject("event") {
                put("id", eventId)
                put("routerId", routerId)
                put("time", time)
                put("stackId", name)
                put("phase", "navigation")
                put("status", "event")
                put("operation", operation)
                put("outcome", "success")
                put("route", route)
            }
        }
    }

    fun capture(boundary: String, frames: List<Triple<String, List<String>, Boolean>>) {
        if (maxRecords == 0) return
        appendRecord("checkpoint", boundary, eventId.takeIf { boundary == "event" }) { time ->
            putJsonObject("snapshot") {
                put("routerId", routerId)
                put("time", time)
                put("stopped", false)
                putJsonArray("issues") {}
                putJsonArray("stacks") {
                    for ((name, paths) in frames) addJsonObject {
                        put("id", name)
                        put("name", name)
                        put("modal", false)
                        put("busy", false)
                        putJsonArray("native") {}
                        putJsonArray("logical") {
                            paths.forEachIndexed { i, path -> addJsonObject {
                                put("id", name + ":" + i)
                                put("route", pattern(path))
                                put("active", i == paths.lastIndex)
                                put("awaitingResult", false)
                            } }
                        }
                    }
                }
            }
            putJsonArray("observations") {
                for ((name, _, selected) in frames) addJsonObject {
                    put("stackId", name)
                    put("closed", false)
                    put("selected", selected)
                    put("routerFocused", selected)
                    put("inputFocused", JsonNull)
                    put("hostVisible", JsonNull)
                    put("tab", JsonNull)
                }
            }
        }
    }

    private fun appendRecord(kind: String, boundary: String? = null, related: Long? = null,
                             fields: JsonObjectBuilder.(Long) -> Unit) {
        val start = System.nanoTime()
        val time = (start - origin) / 1_000_000
        sequence++
        fun encode(gap: Boolean) = buildJsonObject {
            put("kind", if (gap) "gap" else kind)
            put("sequence", sequence)
            put("time", time)
            put("epoch", 0)
            if (boundary != null) put("boundary", boundary)
            if (related != null && (gap || kind == "checkpoint")) put("eventId", related)
            if (gap) put("reason", "oversized") else fields(time)
        }.toString().encodeToByteArray()
        var bytes = encode(false)
        if (bytes.size + 2 > maxBytes) bytes = encode(true)
        while (records.isNotEmpty() && (records.size >= maxRecords || retainedBytes + bytes.size + 1 > maxBytes)) {
            retainedBytes -= records.removeFirst().size + (if (records.isEmpty()) 0 else 1)
            droppedRecords++
        }
        retainedBytes += bytes.size + (if (records.isEmpty()) 0 else 1)
        records.addLast(bytes)
        val ms = (System.nanoTime() - start) / 1_000_000.0
        totalMs += ms
        maxMs = maxOf(maxMs, ms)
    }

    fun export(): String {
        val header = buildJsonObject {
            put("version", 2)
            put("routerId", routerId)
            put("captureId", captureId)
            put("clock", "monotonic")
            put("startedAt", startedAt)
            put("stopped", false)
            put("epoch", 0)
            put("clearedRecords", 0)
            put("droppedRecords", droppedRecords)
            put("retainedBytes", retainedBytes)
            putJsonObject("limits") { put("maxRecords", maxRecords); put("maxBytes", maxBytes) }
            putJsonObject("overhead") { put("samples", sequence); put("totalMs", totalMs); put("maxMs", maxMs) }
        }
        return header.toString().dropLast(1) + ",\"records\":" +
            records.joinToString(",", "[", "]}") { it.decodeToString() }
    }

    fun metric(key: String): Double = when (key) {
        "records" -> records.size.toDouble()
        "retainedBytes" -> retainedBytes.toDouble()
        else -> droppedRecords.toDouble()
    }
}

internal fun routeCheckpoint() = RouterStore.capture("manual")
internal fun routeMetric(metric: String) = RouterStore.diagnostics.metric(metric)
internal fun routeSnapshot() = RouterStore.diagnostics.export()

internal fun routeRecords(kinds: Boolean) = RouterStore.diagnostics.records.map {
    val json = it.decodeToString()
    if (kinds) Json.parseToJsonElement(json).jsonObject.getValue("kind").jsonPrimitive.content else json
}
