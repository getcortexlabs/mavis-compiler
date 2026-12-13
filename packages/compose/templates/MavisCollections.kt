package mavis.generated

internal fun <T> List<T>.mvAt(index: Double): T? {
    if (index < 0 || index >= size || index % 1.0 != 0.0) return null
    return this[index.toInt()]
}

internal fun <T> List<T>.mvElementAt(index: Double): T? {
    val whole = if (index.isNaN()) 0.0 else kotlin.math.truncate(index)
    val position = if (whole < 0) size + whole else whole
    if (position < 0 || position >= size) return null
    return this[position.toInt()]
}

private fun mvPosition(value: Double, size: Int): Int {
    val whole = if (value.isNaN()) 0.0 else kotlin.math.truncate(value)
    return (if (whole < 0) kotlin.math.max(size + whole, 0.0) else kotlin.math.min(whole, size.toDouble())).toInt()
}

internal fun <T> List<T>.mvSlice(start: Double, end: Double = Double.POSITIVE_INFINITY): List<T> {
    val first = mvPosition(start, size)
    val last = mvPosition(end, size)
    return if (first < last) subList(first, last).toList() else emptyList()
}

internal fun String.mvSlice(start: Double, end: Double = Double.POSITIVE_INFINITY): String {
    val first = mvPosition(start, length)
    val last = mvPosition(end, length)
    return if (first < last) substring(first, last) else ""
}

/** Dart's `substring`: positions that are not in order within the string stop the app, as Dart throws a RangeError. */
internal fun String.mvSubstring(start: Long, end: Long = length.toLong()): String {
    if (start < 0 || start > end || end > length) throw IndexOutOfBoundsException("RangeError: $start..$end is not within 0..$length")
    return substring(start.toInt(), end.toInt())
}

// A merge sort keeps equal elements in order and, unlike TimSort, never throws on a comparison that contradicts itself.
internal fun <T> List<T>.mvSorted(after: (T, T) -> Boolean): List<T> {
    var items = toMutableList()
    var merged = toMutableList()
    var width = 1
    while (width < items.size) {
        var start = 0
        while (start < items.size) {
            val middle = minOf(start + width, items.size)
            val end = minOf(start + 2 * width, items.size)
            var left = start
            var right = middle
            for (at in start until end) {
                if (right < end && (left == middle || after(items[left], items[right]))) {
                    merged[at] = items[right++]
                } else {
                    merged[at] = items[left++]
                }
            }
            start = end
        }
        val swap = items
        items = merged
        merged = swap
        width *= 2
    }
    return items
}

internal fun mvModulo(a: Long, b: Long): Long {
    val r = a % b
    return if (r >= 0) r else if (b > 0) r + b else r - b
}

internal fun mvModulo(a: Double, b: Double): Double {
    val r = a % b
    return if (r == 0.0) 0.0 else if (r < 0) r + kotlin.math.abs(b) else r
}
