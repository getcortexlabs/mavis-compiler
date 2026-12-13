package mavis.generated

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.truncate
/* imports */

/**
 * A JavaScript `Date`: the milliseconds since 1970 in UTC, which are not a number for an invalid
 * date. Its parts are worked out as the ECMAScript specification does, in the device's time zone.
 */
class MvDate(time: Double) {
    val time: Double = if (time.isFinite() && abs(time) <= 8.64e15) truncate(time) + 0.0 else Double.NaN

    enum class Part { TIME, YEAR, MONTH, DAY, WEEKDAY, HOURS, MINUTES, SECONDS, MILLISECONDS, OFFSET }

    override fun equals(other: Any?): Boolean = other is MvDate && other.time.equals(time)

    override fun hashCode(): Int = time.hashCode()

    fun part(part: Part, utc: Boolean = false): Double {
        if (time.isNaN()) return Double.NaN
        if (part == Part.TIME) return time
        if (part == Part.OFFSET) return truncate((time - local(time)) / 60_000) + 0.0
        val shown = if (utc) time else local(time)
        val days = day(shown)
        val within = shown - days * MS_PER_DAY
        val civil = civil(days.toLong())
        return when (part) {
            Part.YEAR -> civil[0].toDouble()
            Part.MONTH -> civil[1].toDouble()
            Part.DAY -> civil[2].toDouble()
            Part.WEEKDAY -> (((days.toLong() + 4) % 7 + 7) % 7).toDouble()
            Part.HOURS -> floor(within / 3_600_000)
            Part.MINUTES -> floor(within / 60_000) % 60
            Part.SECONDS -> floor(within / 1000) % 60
            Part.MILLISECONDS -> within % 1000
            else -> time
        }
    }

    /** The date with one part set, as `setDate`, `setHours` and the other setters set it. */
    fun with(part: Part, value: Double, utc: Boolean = false): MvDate {
        if (part == Part.TIME) return MvDate(value)
        val start = when {
            !time.isNaN() -> if (utc) time else local(time)
            part == Part.YEAR -> 0.0
            else -> return MvDate(Double.NaN)
        }
        val days = day(start)
        val civil = civil(days.toLong())
        val date = doubleArrayOf(civil[0].toDouble(), civil[1].toDouble(), civil[2].toDouble())
        val within = start - days * MS_PER_DAY
        val clock = doubleArrayOf(
            floor(within / 3_600_000),
            floor(within / 60_000) % 60,
            floor(within / 1000) % 60,
            within % 1000,
        )
        when (part) {
            Part.YEAR -> date[0] = value
            Part.MONTH -> date[1] = value
            Part.DAY -> date[2] = value
            Part.HOURS -> clock[0] = value
            Part.MINUTES -> clock[1] = value
            Part.SECONDS -> clock[2] = value
            Part.MILLISECONDS -> clock[3] = value
            else -> {}
        }
        val made = makeDate(makeDay(date[0], date[1], date[2]), makeTime(clock[0], clock[1], clock[2], clock[3]))
        return MvDate(if (utc) made else utc(made))
    }

    /** `toISOString`, which JavaScript refuses for an invalid date. */
    val iso: String
        get() {
            if (time.isNaN()) return "Invalid Date"
            fun padded(value: Int, width: Int) = abs(value).toString().padStart(width, '0')
            val year = part(Part.YEAR, true).toInt()
            val written = if (year in 0..9999) padded(year, 4) else (if (year < 0) "-" else "+") + padded(year, 6)
            fun two(part: Part) = padded(part(part, true).toInt(), 2)
            return "$written-${padded(part(Part.MONTH, true).toInt() + 1, 2)}-${two(Part.DAY)}" +
                "T${two(Part.HOURS)}:${two(Part.MINUTES)}:${two(Part.SECONDS)}" +
                ".${padded(part(Part.MILLISECONDS, true).toInt(), 3)}Z"
        }

    /**
     * Dart's `toIso8601String()`: a year from -9999 to 9999 in four digits after its sign, and in
     * local time without an offset unless `utc`.
     */
    fun iso8601(utc: Boolean): String {
        if (time.isNaN()) return "Invalid Date"
        fun padded(value: Int, width: Int) = abs(value).toString().padStart(width, '0')
        val year = part(Part.YEAR, utc).toInt()
        val written = if (year in -9999..9999) (if (year < 0) "-" else "") + padded(year, 4)
        else (if (year < 0) "-" else "+") + padded(year, 6)
        fun two(part: Part) = padded(part(part, utc).toInt(), 2)
        return "$written-${padded(part(Part.MONTH, utc).toInt() + 1, 2)}-${two(Part.DAY)}" +
            "T${two(Part.HOURS)}:${two(Part.MINUTES)}:${two(Part.SECONDS)}" +
            ".${padded(part(Part.MILLISECONDS, utc).toInt(), 3)}" + (if (utc) "Z" else "")
    }

    /** The date as a locale writes it: by a skeleton of the fields it shows, or by a style from 0, full, to 3, short. */
    fun text(locale: String? = null, skeleton: String? = null, dateStyle: Int = -1, timeStyle: Int = -1, timeZone: String? = null): String =
        if (time.isNaN()) "Invalid Date" else mvDateText(time, locale, skeleton, dateStyle, timeStyle, timeZone)

    companion object {
        private const val MS_PER_DAY = 86_400_000.0

        fun now(): MvDate = MvDate(System.currentTimeMillis().toDouble())

        /**
         * The year, the month from 0, the day and the time of day that follow, in local time unless
         * `utc`. A year from 0 to 99 is one from 1900 to 1999, as JavaScript takes it, unless
         * `exactYear`, as Dart takes it.
         */
        fun parts(parts: List<Double>, utc: Boolean, exactYear: Boolean = false): MvDate {
            var year = parts[0]
            if (!exactYear && year.isFinite() && truncate(year) in 0.0..99.0) year = 1900 + truncate(year)
            fun given(position: Int, otherwise: Double) = parts.getOrElse(position) { otherwise }
            val date = makeDate(
                makeDay(year, given(1, 0.0), given(2, 1.0)),
                makeTime(given(3, 0.0), given(4, 0.0), given(5, 0.0), given(6, 0.0)),
            )
            return MvDate(if (utc) date else utc(date))
        }

        fun parse(text: String): MvDate = MvDate(parseTime(text) ?: Double.NaN)

        /**
         * Dart's `DateTime.tryParse(text)?.toLocal()`: a day, then a time after a `T` or a space,
         * then an offset, in the forms Dart reads, with what overflows a part carried into the next
         * one. A day alone and a time without an offset are in local time. A fraction past the
         * milliseconds is left out, and a text that is not a date gives nothing.
         */
        fun tryParse(text: String): MvDate? {
            for (width in intArrayOf(6, 5, 4)) {
                val (given, utc) = dartParts(text, width) ?: continue
                val date = parts(given, utc, true)
                return if (date.time.isNaN()) null else date
            }
            return null
        }

        /** The parts of a text that Dart's pattern for dates matches with a year of so many digits. */
        private fun dartParts(text: String, yearWidth: Int): Pair<List<Double>, Boolean>? {
            var at = 0
            fun digits(count: Int): Int? {
                if (at + count > text.length || !text.substring(at, at + count).all { it in '0'..'9' }) return null
                return text.substring(at, at + count).toInt().also { at += count }
            }
            fun skip(characters: String): Char? =
                if (at < text.length && text[at] in characters) text[at++] else null
            val negative = skip("+-") == '-'
            val year = digits(yearWidth) ?: return null
            skip("-")
            val month = digits(2) ?: return null
            skip("-")
            val day = digits(2) ?: return null
            val clock = intArrayOf(0, 0, 0, 0)
            var utc = false
            if (at < text.length) {
                if (skip("T ") == null) return null
                clock[0] = digits(2) ?: return null
                var start = at
                skip(":")
                val minutes = digits(2)
                if (minutes != null) {
                    clock[1] = minutes
                    start = at
                    skip(":")
                    val seconds = digits(2)
                    if (seconds != null) {
                        clock[2] = seconds
                        start = at
                        if (skip(".,") != null) {
                            val first = at
                            while (at < text.length && text[at] in '0'..'9') at++
                            if (at == first) return null
                            clock[3] = (text.substring(first, minOf(at, first + 3)) + "00").substring(0, 3).toInt()
                        } else {
                            at = start
                        }
                    } else {
                        at = start
                    }
                } else {
                    at = start
                }
                start = at
                skip(" ")
                if (skip("zZ") != null) {
                    utc = true
                } else {
                    val sign = skip("+-")
                    if (sign != null) {
                        val hours = digits(2) ?: return null
                        val before = at
                        skip(":")
                        val given = digits(2)
                        if (given == null) at = before
                        clock[1] -= (if (sign == '-') -1 else 1) * (hours * 60 + (given ?: 0))
                        utc = true
                    } else {
                        at = start
                    }
                }
            }
            if (at != text.length) return null
            val parts = listOf(if (negative) -year else year, month - 1, day) + clock.toList()
            return parts.map { it.toDouble() } to utc
        }

        private fun day(time: Double) = floor(time / MS_PER_DAY)

        private fun offset(time: Double) = java.util.TimeZone.getDefault().getOffset(time.toLong()).toDouble()

        private fun local(time: Double) = time + offset(time)

        /**
         * The instant a local time names: the earlier of two when the clocks go back, and the
         * one the offset before the change gives when they skip it.
         */
        private fun utc(local: Double): Double {
            if (local.isNaN()) return Double.NaN
            val before = offset(local - MS_PER_DAY)
            return listOf(before, offset(local + MS_PER_DAY))
                .map { local - it }
                .filter { offset(it) == local - it }
                .minOrNull() ?: (local - before)
        }

        private fun makeDay(year: Double, month: Double, date: Double): Double {
            if (!year.isFinite() || !month.isFinite() || !date.isFinite()) return Double.NaN
            val wholeMonth = truncate(month)
            val full = truncate(year) + floor(wholeMonth / 12)
            if (abs(full) >= 400_000) return Double.NaN
            val inYear = (wholeMonth - floor(wholeMonth / 12) * 12).toInt()
            return days(full.toLong(), inYear + 1, 1).toDouble() + truncate(date) - 1
        }

        private fun makeTime(hours: Double, minutes: Double, seconds: Double, milliseconds: Double): Double {
            if (!hours.isFinite() || !minutes.isFinite() || !seconds.isFinite() || !milliseconds.isFinite()) return Double.NaN
            return truncate(hours) * 3_600_000 + truncate(minutes) * 60_000 + truncate(seconds) * 1000 + truncate(milliseconds)
        }

        private fun makeDate(day: Double, time: Double): Double =
            if (!day.isFinite() || !time.isFinite()) Double.NaN else day * MS_PER_DAY + time

        private fun days(year: Long, month: Int, day: Int): Long {
            val y = if (month <= 2) year - 1 else year
            val era = (if (y >= 0) y else y - 399) / 400
            val yearOfEra = y - era * 400
            val dayOfYear = (153 * (if (month > 2) month - 3 else month + 9) + 2) / 5 + day - 1
            return era * 146_097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719_468
        }

        private fun civil(days: Long): LongArray {
            val z = days + 719_468
            val era = (if (z >= 0) z else z - 146_096) / 146_097
            val dayOfEra = z - era * 146_097
            val yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
            val dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
            val shifted = (5 * dayOfYear + 2) / 153
            val month = if (shifted < 10) shifted + 3 else shifted - 9
            return longArrayOf(yearOfEra + era * 400 + (if (month <= 2) 1 else 0), month - 1, dayOfYear - (153 * shifted + 2) / 5 + 1)
        }

        /**
         * The format JavaScript defines for dates: a day alone is in UTC, a time without an
         * offset is in local time. A space may stand for the `T`, as most engines read it.
         */
        private fun parseTime(text: String): Double? {
            var at = 0
            fun digits(count: Int): Int? {
                if (at + count > text.length || !text.substring(at, at + count).all { it in '0'..'9' }) return null
                return text.substring(at, at + count).toInt().also { at += count }
            }
            fun skip(character: Char): Boolean = (at < text.length && text[at] == character).also { if (it) at++ }
            val year: Int = if (at < text.length && (text[at] == '+' || text[at] == '-')) {
                val negative = text[at++] == '-'
                val value = digits(6) ?: return null
                if (negative && value == 0) return null
                if (negative) -value else value
            } else digits(4) ?: return null
            var month = 1
            var day = 1
            if (skip('-')) {
                month = digits(2)?.takeIf { it in 1..12 } ?: return null
                if (skip('-')) day = digits(2)?.takeIf { it in 1..31 } ?: return null
            }
            var hours = 0
            var minutes = 0
            var seconds = 0
            var milliseconds = 0
            var offset: Int? = 0
            if (skip('T') || skip(' ')) {
                hours = digits(2) ?: return null
                if (!skip(':')) return null
                minutes = digits(2)?.takeIf { it < 60 } ?: return null
                if (skip(':')) {
                    seconds = digits(2)?.takeIf { it < 60 } ?: return null
                    if (skip('.')) {
                        val start = at
                        while (at < text.length && text[at] in '0'..'9') at++
                        if (at == start) return null
                        milliseconds = (text.substring(start, at) + "00").substring(0, 3).toInt()
                    }
                }
                if (hours > 24 || (hours == 24 && (minutes != 0 || seconds != 0 || milliseconds != 0))) return null
                offset = null
                if (skip('Z')) {
                    offset = 0
                } else if (at < text.length && (text[at] == '+' || text[at] == '-')) {
                    val sign = if (text[at++] == '-') -1 else 1
                    val h = digits(2) ?: return null
                    skip(':')
                    val m = digits(2) ?: return null
                    if (h >= 24 || m >= 60) return null
                    offset = sign * (h * 60 + m)
                }
            }
            if (at != text.length) return null
            val date = makeDate(
                makeDay(year.toDouble(), (month - 1).toDouble(), day.toDouble()),
                makeTime(hours.toDouble(), minutes.toDouble(), seconds.toDouble(), milliseconds.toDouble()),
            )
            return if (offset == null) utc(date) else date - offset * 60_000.0
        }
    }
}
/* json */
