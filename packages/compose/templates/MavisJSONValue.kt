package mavis.generated

import kotlinx.serialization.json.*

/** Only parsed values and their fields can enter the unchecked part of a store reader. */
internal class MvJSON private constructor(private val raw: JsonElement?) {
    companion object {
        fun parse(source: String) = MvJSON(Json.parseToJsonElement(source))
        fun <T> encode(value: T, codec: MvCodec<T>): String? =
            try { codec.encode(value, true).toString() } catch (_: IllegalArgumentException) { null }
    }

    fun field(key: String) = MvJSON((raw as? JsonObject)?.get(key))

    private val primitive get() = raw as? JsonPrimitive
    fun <T> record(codec: MvCodec<T>, limit: Int?, accept: (String, T) -> Boolean): Map<String, T> {
        val fields = raw as? JsonObject ?: return emptyMap()
        val entries = linkedMapOf<String, T>()
        val keys = fields.keys.sortedBy { key ->
            key.toUIntOrNull()?.takeIf { it.toString() == key } ?: UInt.MAX_VALUE
        }
        for (key in keys) {
            val item = try { codec.decode(fields.getValue(key), true) } catch (_: Exception) { continue }
            if (accept(key, item)) entries[key] = item
        }
        return if (limit == null) entries else entries.toList().takeLast(limit).toMap()
    }

    val typeOf: String get() = when {
        raw == null -> "undefined"
        raw is JsonNull || raw !is JsonPrimitive -> "object"
        raw.isString -> "string"
        raw.booleanOrNull != null -> "boolean"
        else -> "number"
    }
    val isArray get() = raw is JsonArray
    val strings get() = (raw as? JsonArray)?.mapNotNull {
        (it as? JsonPrimitive)?.takeIf { v -> v.isString }?.content
    } ?: emptyList()
    val text get() = primitive?.content ?: ""
    val number get() = primitive?.doubleOrNull ?: Double.NaN
    val flag get() = primitive?.booleanOrNull ?: false
    val finite get() = typeOf == "number" && number.isFinite()
    val integer get() = finite && number % 1.0 == 0.0
    val truthy get() = when (typeOf) {
        "number" -> number != 0.0 && !number.isNaN()
        "string" -> text.isNotEmpty()
        "boolean" -> flag
        else -> raw != null && raw !is JsonNull
    }
    val render get() = raw?.toString() ?: "undefined"
}
