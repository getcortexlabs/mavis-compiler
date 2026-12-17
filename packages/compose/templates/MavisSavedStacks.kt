package mavis.generated

import kotlinx.serialization.json.*
import mavis.generated.platform.routeMatches

/** A versioned snapshot for one window. Sheets and their redirect queries are transient. */
internal class MvSavedStacks(private val patterns: List<String>, private val modals: List<String>,
                            private val restricted: List<String>, private val maxAge: Long) {
    companion object {
        fun key(frame: String, index: Int, path: String) = "${frame.encodeToByteArray().size}:$frame:$index:$path"
    }
    private val pages = mutableMapOf<String, JsonObject>()
    private val guards = mutableMapOf<String, (() -> Unit) -> Boolean>()

    fun guardLeave(entry: String, check: ((() -> Unit) -> Boolean)?) {
        if (check == null) guards.remove(entry) else guards[entry] = check
    }

    fun blocked(frame: String, old: List<String>, next: List<String>, resume: () -> Unit): Boolean {
        for (index in old.indices.reversed()) {
            if (old[index] == next.getOrNull(index)) continue
            val entry = key(frame, index, old[index])
            val check = guards[entry] ?: continue
            if (check { guards.remove(entry); resume() }) return true
        }
        return false
    }

    fun read(entry: String, key: String, field: String, limit: Int): String? {
        val draft = pages[entry]?.get(key) as? JsonObject ?: return null
        if (draft["version"] != JsonPrimitive(1)) return null
        val text = (draft["value"] as? JsonObject)?.get(field) as? JsonPrimitive ?: return null
        return text.takeIf { it.isString }?.content?.take(limit)
    }

    fun readOffset(entry: String, key: String): Double? {
        val draft = pages[entry]?.get(key) as? JsonObject ?: return null
        if (draft["version"] != JsonPrimitive(1)) return null
        val raw = (draft["value"] as? JsonObject)?.get("offset") as? JsonPrimitive ?: return null
        return raw.takeUnless { it.isString }?.doubleOrNull?.takeIf { it.isFinite() && it >= 0 }
    }

    fun writeOffset(entry: String, key: String, offset: Double) {
        if (offset.isFinite() && offset >= 0) store(entry, key, "offset", JsonPrimitive(offset))
    }

    fun write(entry: String, key: String, field: String, value: String) =
        store(entry, key, field, JsonPrimitive(value))

    private fun store(entry: String, key: String, field: String, value: JsonPrimitive) {
        val data = buildJsonObject {
            pages[entry]?.forEach { (name, previous) -> put(name, previous) }
            putJsonObject(key) {
                put("version", 1)
                putJsonObject("value") { put(field, value) }
            }
        }
        if (data.toString().encodeToByteArray().size <= 8192) pages[entry] = data else pages.remove(entry)
    }

    fun load(raw: String?, allowed: Boolean, now: Long = System.currentTimeMillis()): Map<String, List<String>> {
        pages.clear()
        if (raw == null) return emptyMap()
        return try {
            val state = Json.parseToJsonElement(raw).jsonObject
            if ("windowKey" in state || state["version"] != JsonPrimitive(2)) return emptyMap()
            val time = state.getValue("savedAt").jsonPrimitive
            if (time.isString || time.long !in (now - maxAge)..now) return emptyMap()
            val frames = state.getValue("stacks").jsonObject.mapValues { (_, entries) ->
                entries.jsonArray.map { it.jsonPrimitive.also { value -> require(value.isString) }.content }
            }
            val visible = frames.mapValues { (_, paths) ->
                val stack = mutableListOf<String>()
                for (path in paths) {
                    val pattern = patterns.firstOrNull { routeMatches(path, it) }
                    if (!path.startsWith("/") || pattern == null) return@mapValues emptyList()
                    if (pattern in modals || (!allowed && pattern in restricted)) break
                    stack.add(path)
                }
                stack
            }.filterValues { it.isNotEmpty() }
            val entries = state["entries"] as? JsonObject
            for ((name, stack) in visible) {
                val saved = entries?.get(name) as? JsonArray ?: continue
                if (saved.size != frames[name]?.size) continue
                for ((index, path) in stack.withIndex()) {
                    val page = saved[index] as? JsonObject ?: continue
                    val id = key(name, index, path)
                    val data = page["state"] as? JsonObject ?: continue
                    if (page["key"] == JsonPrimitive(id) && data.isNotEmpty() &&
                        data.toString().encodeToByteArray().size <= 8192) pages[id] = data
                }
            }
            visible
        } catch (_: IllegalArgumentException) {
            emptyMap()
        } catch (_: NoSuchElementException) {
            emptyMap()
        }
    }

    fun save(frames: Map<String, List<String>>, now: Long = System.currentTimeMillis()): String =
        buildJsonObject {
            put("version", 2)
            put("savedAt", now)
            val visible = frames.mapValues { (_, stack) ->
                stack.takeWhile { path -> modals.none { routeMatches(path, it) } }
            }
            putJsonObject("stacks") {
                for ((name, stack) in visible) putJsonArray(name) { stack.forEach { add(it) } }
            }
            if (pages.isNotEmpty()) {
                val live = visible.mapValues { (name, stack) -> stack.mapIndexed { i, path -> key(name, i, path) } }
                pages.keys.retainAll(live.values.flatten().toSet())
                if (pages.isNotEmpty()) putJsonObject("entries") {
                    for ((name, ids) in live) putJsonArray(name) {
                        for (id in ids) addJsonObject {
                            put("key", id)
                            put("state", pages[id] ?: JsonObject(emptyMap()))
                        }
                    }
                }
            }
        }.toString()
}
