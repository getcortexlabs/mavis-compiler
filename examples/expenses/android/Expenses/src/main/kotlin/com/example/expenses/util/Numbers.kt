package com.example.expenses.util

import java.math.BigDecimal
import java.math.BigInteger
import java.math.MathContext
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.floor

internal fun mvTrim(text: String): String = text.trim {
    it in '\u0009'..'\u000d' || it == ' ' || it == '\u00a0' || it == '\u1680' ||
        it in '\u2000'..'\u200a' || it == '\u2028' || it == '\u2029' || it == '\u202f' ||
        it == '\u205f' || it == '\u3000' || it == '\ufeff'
}
private val decimal = Regex("[+-]?(?:(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?|Infinity)")
internal fun mvNumber(text: String): Double {
    val value = mvTrim(text)
    if (value.isEmpty()) return 0.0
    val radix = when (value.take(2).lowercase()) { "0x" -> 16; "0b" -> 2; "0o" -> 8; else -> 0 }
    if (radix != 0) {
        val digits = value.drop(2)
        if (digits.isEmpty() || !digits.all { it.code < 128 && it.digitToIntOrNull(radix) != null }) return Double.NaN
        return BigInteger(digits, radix).toDouble()
    }
    return if (decimal.matches(value)) value.toDoubleOrNull() ?: Double.NaN else Double.NaN
}

private val floatPrefix = Regex("^[+-]?(?:Infinity|(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)")
internal fun mvParseFloat(text: String): Double {
    val found = floatPrefix.find(mvTrim(text))?.value ?: return Double.NaN
    return when (found) {
        "Infinity", "+Infinity" -> Double.POSITIVE_INFINITY
        "-Infinity" -> Double.NEGATIVE_INFINITY
        else -> found.toDouble()
    }
}

internal fun mvParseInt(text: String, hex: Boolean): Double {
    var rest = mvTrim(text)
    val negative = rest.startsWith("-")
    if (rest.startsWith("+") || negative) rest = rest.drop(1)
    var radix = 10
    if (hex && rest.length >= 2 && rest[0] == '0' && (rest[1] == 'x' || rest[1] == 'X')) {
        radix = 16
        rest = rest.drop(2)
    }
    val digits = rest.takeWhile { it.code < 128 && it.digitToIntOrNull(radix) != null }
    if (digits.isEmpty()) return Double.NaN
    val value = if (radix == 10) digits.toDouble() else BigInteger(digits, 16).toDouble()
    return if (negative) -value else value
}

/** JavaScript's `encodeURIComponent`: all but letters, digits and -_.!~*'() is percent encoded. */
internal fun mvUriComponent(text: String): String =
    java.net.URLEncoder.encode(text, "UTF-8")
        .replace("+", "%20")
        .replace("%21", "!")
        .replace("%27", "'")
        .replace("%28", "(")
        .replace("%29", ")")
        .replace("%7E", "~")

internal fun mvReplace(text: String, pattern: String, replacement: String, all: Boolean): String {
    val out = StringBuilder()
    var start = 0
    var at = text.indexOf(pattern)
    while (at >= 0) {
        out.append(text, start, at)
        var i = 0
        while (i < replacement.length) {
            val next = if (replacement[i] == '$' && i + 1 < replacement.length) replacement[i + 1] else ' '
            when (next) {
                '$' -> out.append('$')
                '&' -> out.append(pattern)
                '`' -> out.append(text, 0, at)
                '\'' -> out.append(text, at + pattern.length, text.length)
                else -> { out.append(replacement[i]); i += 1; continue }
            }
            i += 2
        }
        start = at + pattern.length
        if (!all) break
        at = if (pattern.isEmpty()) (if (at < text.length) at + 1 else -1) else text.indexOf(pattern, start)
    }
    out.append(text, start, text.length)
    return out.toString()
}

internal fun mvPad(text: String, length: Double, filler: String, atStart: Boolean): String {
    val target = if (length.isNaN()) 0 else length.coerceIn(0.0, 1e9).toInt()
    if (target <= text.length || filler.isEmpty()) return text
    val padding = StringBuilder()
    while (padding.length < target - text.length) padding.append(filler)
    padding.setLength(target - text.length)
    return if (atStart) padding.toString() + text else text + padding
}

internal fun mvFormat(value: Double, tag: String?, style: String, currency: String?, digits: IntArray?): String {
    val locale = if (tag == null) java.util.Locale.getDefault() else java.util.Locale.forLanguageTag(tag)
    val format = when (style) {
        "currency" -> java.text.NumberFormat.getCurrencyInstance(locale).also {
            it.currency = java.util.Currency.getInstance(currency)
            it.minimumFractionDigits = it.currency!!.defaultFractionDigits
            it.maximumFractionDigits = it.currency!!.defaultFractionDigits
        }
        "percent" -> java.text.NumberFormat.getPercentInstance(locale)
        else -> java.text.NumberFormat.getNumberInstance(locale)
    }
    if (digits != null) {
        format.minimumFractionDigits = digits[0]
        format.maximumFractionDigits = digits[1]
    }
    format.roundingMode = RoundingMode.HALF_UP
    return format.format(if (value.isFinite() && value != 0.0) BigDecimal(value.toString()) else value)
}

internal fun mvText(value: Double): String {
    if (value == 0.0) return "0"
    if (!value.isFinite()) return value.toString()
    if (kotlin.math.abs(value) <= 9007199254740991.0 && value == value.toLong().toDouble()) return value.toLong().toString()
    val exact = BigDecimal(value)
    // Find the shortest decimal that round-trips, including subnormal JVM doubles.
    val shortest = (1..17).asSequence().map { exact.round(MathContext(it, RoundingMode.HALF_EVEN)) }
        .first { it.toDouble() == value }.stripTrailingZeros()
    if (abs(value) >= 1e-6 && abs(value) < 1e21) return shortest.toPlainString()
    val exponent = shortest.precision() - shortest.scale() - 1
    return shortest.movePointLeft(exponent).toPlainString() + "e" + (if (exponent >= 0) "+" else "") + exponent
}

internal fun mvFixed(value: Double, digits: Int): String {
    if (!value.isFinite() || abs(value) >= 1e21) return mvText(value)
    val rounded = BigDecimal(abs(value)).setScale(digits, RoundingMode.HALF_UP)
    return (if (value < 0) "-" else "") + rounded.toPlainString()
}

internal fun mvRound(value: Double): Double {
    if (!value.isFinite() || value == 0.0) return value
    if (value in -0.5..0.0) return -0.0
    val low = floor(value)
    return if (value - low < 0.5) low else low + 1.0
}

internal fun <T> List<T>.mvRemove(start: Long, count: Long): List<T> {
    val first = (if (start < 0) size.toLong() + start else start).coerceIn(0, size.toLong()).toInt()
    val length = count.coerceIn(0, (size - first).toLong()).toInt()
    return take(first) + drop(first + length)
}

internal fun <T> List<T>.mvIndexOf(needle: T, equal: (T, T) -> Boolean): Long =
    indexOfFirst { equal(it, needle) }.toLong()
