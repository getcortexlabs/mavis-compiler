package mavis.generated

/** Enumerate array indices first, then other keys in insertion order, as Object.entries does. */
internal fun <T> Map<String, T>.mvRefresh(key: String, value: T, limit: Int): Map<String, T> {
    val others = keys.filter { it != key }.sortedBy { text ->
        text.toUIntOrNull()?.takeIf { it.toString() == text } ?: UInt.MAX_VALUE
    }
    return buildMap {
        for (name in others.takeLast(limit - 1)) put(name, this@mvRefresh.getValue(name))
        put(key, value)
    }
}
