package mavis.generated

/** NativeScript counts UTF-16 code units. Never keep half a surrogate pair. */
internal fun String.mvPrefix(limit: Int): String =
    if (length <= limit) this else take(if (limit > 0 && this[limit - 1].isHighSurrogate()) limit - 1 else limit)

internal fun mvLimitedText(limit: Int, change: (String) -> Unit): (String) -> Unit = { value ->
    change(value.mvPrefix(limit))
}
