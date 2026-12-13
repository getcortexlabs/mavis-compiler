import Foundation

/// A JavaScript `Date`: the milliseconds since 1970 in UTC, which are not a number for an invalid
/// date. Its parts are worked out as the ECMAScript specification does, in the device's time zone.
struct MvDate: Hashable, Sendable {
    let time: Double

    init(time: Double) {
        self.time = time.isFinite && abs(time) <= 8.64e15 ? time.rounded(.towardZero) + 0 : .nan
    }

    static func now() -> MvDate {
        MvDate(time: (Date().timeIntervalSince1970 * 1000).rounded(.down))
    }

    /// The year, the month from 0, the day and the time of day that follow, in local time unless `utc`.
    /// A year from 0 to 99 is one from 1900 to 1999, as JavaScript takes it, unless `exactYear`, as Dart takes it.
    init(parts: [Double], utc: Bool, exactYear: Bool = false) {
        var year = parts[0]
        if !exactYear, year.isFinite, (0...99).contains(year.rounded(.towardZero)) { year = 1900 + year.rounded(.towardZero) }
        let given = { (position: Int, otherwise: Double) in position < parts.count ? parts[position] : otherwise }
        let date = MvDate.makeDate(
            MvDate.makeDay(year, given(1, 0), given(2, 1)),
            MvDate.makeTime(given(3, 0), given(4, 0), given(5, 0), given(6, 0)))
        self.init(time: utc ? date : MvDate.utc(date))
    }

    init(parsing text: String) {
        self.init(time: MvDate.parse(text) ?? .nan)
    }

    /// Dart's `DateTime.tryParse(text)?.toLocal()`: a day, then a time after a `T` or a space, then
    /// an offset, in the forms Dart reads, with what overflows a part carried into the next one. A
    /// day alone and a time without an offset are in local time. A fraction past the milliseconds is
    /// left out, and a text that is not a date gives nothing.
    static func tryParse(_ text: String) -> MvDate? {
        let units = Array(text.utf16)
        for width in [6, 5, 4] {
            guard let (parts, utc) = dartParts(units, yearWidth: width) else { continue }
            let date = MvDate(parts: parts, utc: utc, exactYear: true)
            return date.time.isNaN ? nil : date
        }
        return nil
    }

    /// The parts of a text that Dart's pattern for dates matches with a year of so many digits.
    private static func dartParts(_ units: [UInt16], yearWidth: Int) -> (parts: [Double], utc: Bool)? {
        var at = 0
        func digits(_ count: Int) -> Int? {
            guard count > 0, at + count <= units.count else { return nil }
            var value = 0
            for unit in units[at..<at + count] {
                guard (48...57).contains(unit) else { return nil }
                value = value * 10 + Int(unit - 48)
            }
            at += count
            return value
        }
        func skip(_ characters: String) -> UInt16? {
            guard at < units.count, characters.utf16.contains(units[at]) else { return nil }
            at += 1
            return units[at - 1]
        }
        let negative = skip("+-") == 45
        guard let year = digits(yearWidth) else { return nil }
        _ = skip("-")
        guard let month = digits(2) else { return nil }
        _ = skip("-")
        guard let day = digits(2) else { return nil }
        var clock = [0, 0, 0, 0], utc = false
        if at < units.count {
            guard skip("T ") != nil, let hours = digits(2) else { return nil }
            clock[0] = hours
            var start = at
            _ = skip(":")
            if let minutes = digits(2) {
                clock[1] = minutes
                start = at
                _ = skip(":")
                if let seconds = digits(2) {
                    clock[2] = seconds
                    start = at
                    if skip(".,") != nil {
                        let first = at
                        while at < units.count, (48...57).contains(units[at]) { at += 1 }
                        guard at > first else { return nil }
                        let fraction = units[first..<Swift.min(at, first + 3)].map { Int($0 - 48) }
                        clock[3] = (fraction + [0, 0, 0]).prefix(3).reduce(0) { $0 * 10 + $1 }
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
            _ = skip(" ")
            if skip("zZ") != nil {
                utc = true
            } else if let sign = skip("+-") {
                guard let hours = digits(2) else { return nil }
                var minutes = 0
                let before = at
                _ = skip(":")
                if let given = digits(2) { minutes = given } else { at = before }
                clock[1] -= (sign == 45 ? -1 : 1) * (hours * 60 + minutes)
                utc = true
            } else {
                at = start
            }
        }
        guard at == units.count else { return nil }
        let parts = [negative ? -year : year, month - 1, day] + clock
        return (parts.map(Double.init), utc)
    }

    enum Part { case time, year, month, day, weekday, hours, minutes, seconds, milliseconds, offset }

    func part(_ part: Part, utc: Bool = false) -> Double {
        guard time.isFinite else { return .nan }
        if part == .time { return time }
        if part == .offset { return ((time - MvDate.local(time)) / 60_000).rounded(.towardZero) + 0 }
        let shown = utc ? time : MvDate.local(time)
        let days = MvDate.day(shown)
        let within = shown - days * MvDate.msPerDay
        let civil = MvDate.civil(Int(days))
        switch part {
        case .year: return Double(civil.year)
        case .month: return Double(civil.month)
        case .day: return Double(civil.day)
        case .weekday: return Double(((Int(days) + 4) % 7 + 7) % 7)
        case .hours: return (within / 3_600_000).rounded(.down)
        case .minutes: return (within / 60_000).rounded(.down).truncatingRemainder(dividingBy: 60)
        case .seconds: return (within / 1000).rounded(.down).truncatingRemainder(dividingBy: 60)
        case .milliseconds: return within.truncatingRemainder(dividingBy: 1000)
        case .time, .offset: return time
        }
    }

    /// The date with one part set, as `setDate`, `setHours` and the other setters set it.
    func with(_ part: Part, _ value: Double, utc: Bool = false) -> MvDate {
        if part == .time { return MvDate(time: value) }
        let start: Double
        if time.isFinite { start = utc ? time : MvDate.local(time) }
        else if part == .year { start = 0 }
        else { return MvDate(time: .nan) }
        let days = MvDate.day(start)
        let civil = MvDate.civil(Int(days))
        var date = [Double(civil.year), Double(civil.month), Double(civil.day)]
        let within = start - days * MvDate.msPerDay
        var clock = [
            (within / 3_600_000).rounded(.down),
            (within / 60_000).rounded(.down).truncatingRemainder(dividingBy: 60),
            (within / 1000).rounded(.down).truncatingRemainder(dividingBy: 60),
            within.truncatingRemainder(dividingBy: 1000),
        ]
        switch part {
        case .year: date[0] = value
        case .month: date[1] = value
        case .day: date[2] = value
        case .hours: clock[0] = value
        case .minutes: clock[1] = value
        case .seconds: clock[2] = value
        case .milliseconds: clock[3] = value
        case .time, .weekday, .offset: break
        }
        let made = MvDate.makeDate(
            MvDate.makeDay(date[0], date[1], date[2]),
            MvDate.makeTime(clock[0], clock[1], clock[2], clock[3]))
        return MvDate(time: utc ? made : MvDate.utc(made))
    }

    /// `toISOString`, which JavaScript refuses for an invalid date.
    var iso: String {
        guard time.isFinite else { return "Invalid Date" }
        let year = Int(part(.year, utc: true))
        let written = (0...9999).contains(year)
            ? String(format: "%04d", year)
            : (year < 0 ? "-" : "+") + String(format: "%06d", abs(year))
        let two = { (part: Part) in String(format: "%02d", Int(self.part(part, utc: true))) }
        return "\(written)-\(String(format: "%02d", Int(part(.month, utc: true)) + 1))-\(two(.day))"
            + "T\(two(.hours)):\(two(.minutes)):\(two(.seconds))"
            + ".\(String(format: "%03d", Int(part(.milliseconds, utc: true))))Z"
    }

    /// Dart's `toIso8601String()`: a year from -9999 to 9999 in four digits after its sign, and in
    /// local time without an offset unless `utc`.
    func iso8601(utc: Bool) -> String {
        guard time.isFinite else { return "Invalid Date" }
        let year = Int(part(.year, utc: utc))
        let width = (-9999...9999).contains(year) ? 4 : 6
        let digits = String(abs(year))
        let written = (year < 0 ? "-" : width == 6 ? "+" : "")
            + String(repeating: "0", count: Swift.max(width - digits.count, 0)) + digits
        let two = { (part: Part) in String(format: "%02d", Int(self.part(part, utc: utc))) }
        return "\(written)-\(String(format: "%02d", Int(part(.month, utc: utc)) + 1))-\(two(.day))"
            + "T\(two(.hours)):\(two(.minutes)):\(two(.seconds))"
            + ".\(String(format: "%03d", Int(part(.milliseconds, utc: utc))))\(utc ? "Z" : "")"
    }

    enum Style { case full, long, medium, short }

    private static let lock = NSLock()
    private static var formatters: [String: DateFormatter] = [:]

    /// The date as a locale writes it, by a style or by a skeleton of the fields it shows.
    func text(locale: String? = nil, skeleton: String? = nil, date: Style? = nil, time timeStyle: Style? = nil, timeZone: String? = nil) -> String {
        guard time.isFinite else { return "Invalid Date" }
        let key = [locale ?? "", skeleton ?? "", "\(String(describing: date))", "\(String(describing: timeStyle))", timeZone ?? ""].joined(separator: "|")
        MvDate.lock.lock()
        defer { MvDate.lock.unlock() }
        let formatter = MvDate.formatters[key] ?? {
            let made = DateFormatter()
            made.locale = locale.map { Locale(identifier: $0) } ?? .current
            if let timeZone, let zone = TimeZone(identifier: timeZone) { made.timeZone = zone }
            if let skeleton {
                made.setLocalizedDateFormatFromTemplate(skeleton)
            } else {
                made.dateStyle = MvDate.style(date)
                made.timeStyle = MvDate.style(timeStyle)
            }
            MvDate.formatters[key] = made
            return made
        }()
        return formatter.string(from: Date(timeIntervalSince1970: time / 1000))
    }

    private static func style(_ style: Style?) -> DateFormatter.Style {
        switch style {
        case .full: return .full
        case .long: return .long
        case .medium: return .medium
        case .short: return .short
        case nil: return .none
        }
    }

    private static let msPerDay = 86_400_000.0

    private static func day(_ time: Double) -> Double { (time / msPerDay).rounded(.down) }

    private static func offset(_ time: Double) -> Double {
        Double(TimeZone.current.secondsFromGMT(for: Date(timeIntervalSince1970: time / 1000))) * 1000
    }

    private static func local(_ time: Double) -> Double { time + offset(time) }

    /// The instant a local time names: the earlier of two when the clocks go back, and the one
    /// the offset before the change gives when they skip it.
    private static func utc(_ local: Double) -> Double {
        guard local.isFinite else { return .nan }
        let before = offset(local - msPerDay)
        let candidates = [before, offset(local + msPerDay)]
            .map { local - $0 }
            .filter { offset($0) == local - $0 }
        return candidates.min() ?? local - before
    }

    private static func makeDay(_ year: Double, _ month: Double, _ date: Double) -> Double {
        guard year.isFinite, month.isFinite, date.isFinite else { return .nan }
        let whole = (year.rounded(.towardZero), month.rounded(.towardZero), date.rounded(.towardZero))
        let full = whole.0 + (whole.1 / 12).rounded(.down)
        guard abs(full) < 400_000 else { return .nan }
        let month = Int(whole.1 - (whole.1 / 12).rounded(.down) * 12)
        return Double(days(year: Int(full), month: month + 1, day: 1)) + whole.2 - 1
    }

    private static func makeTime(_ hours: Double, _ minutes: Double, _ seconds: Double, _ milliseconds: Double) -> Double {
        guard hours.isFinite, minutes.isFinite, seconds.isFinite, milliseconds.isFinite else { return .nan }
        return hours.rounded(.towardZero) * 3_600_000 + minutes.rounded(.towardZero) * 60_000
            + seconds.rounded(.towardZero) * 1000 + milliseconds.rounded(.towardZero)
    }

    private static func makeDate(_ day: Double, _ time: Double) -> Double {
        guard day.isFinite, time.isFinite else { return .nan }
        return day * msPerDay + time
    }

    private static func days(year: Int, month: Int, day: Int) -> Int {
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yearOfEra = y - era * 400
        let dayOfYear = (153 * (month > 2 ? month - 3 : month + 9) + 2) / 5 + day - 1
        return era * 146_097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719_468
    }

    private static func civil(_ days: Int) -> (year: Int, month: Int, day: Int) {
        let z = days + 719_468
        let era = (z >= 0 ? z : z - 146_096) / 146_097
        let dayOfEra = z - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let shifted = (5 * dayOfYear + 2) / 153
        let month = shifted < 10 ? shifted + 3 : shifted - 9
        return (yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month - 1, dayOfYear - (153 * shifted + 2) / 5 + 1)
    }

    /// The format JavaScript defines for dates: a day alone is in UTC, a time without an offset
    /// is in local time. A space may stand for the `T`, as most engines read it.
    private static func parse(_ text: String) -> Double? {
        var rest = Substring(text)
        func digits(_ count: Int) -> Int? {
            guard rest.count >= count, rest.prefix(count).allSatisfy(\.isASCII), let value = Int(rest.prefix(count)), rest.prefix(count).allSatisfy(\.isNumber) else { return nil }
            rest = rest.dropFirst(count)
            return value
        }
        func skip(_ character: Character) -> Bool {
            guard rest.first == character else { return false }
            rest = rest.dropFirst()
            return true
        }
        var year: Int
        if let sign = rest.first, sign == "+" || sign == "-" {
            rest = rest.dropFirst()
            guard let value = digits(6), !(sign == "-" && value == 0) else { return nil }
            year = sign == "-" ? -value : value
        } else {
            guard let value = digits(4) else { return nil }
            year = value
        }
        var month = 1, day = 1
        if skip("-") {
            guard let value = digits(2), (1...12).contains(value) else { return nil }
            month = value
            if skip("-") {
                guard let value = digits(2), (1...31).contains(value) else { return nil }
                day = value
            }
        }
        var hours = 0, minutes = 0, seconds = 0, milliseconds = 0
        var offset: Int? = 0
        if skip("T") || skip(" ") {
            guard let h = digits(2), skip(":"), let m = digits(2), m < 60 else { return nil }
            hours = h
            minutes = m
            if skip(":") {
                guard let s = digits(2), s < 60 else { return nil }
                seconds = s
                if skip(".") {
                    let fraction = rest.prefix { $0.isASCII && $0.isNumber }
                    guard !fraction.isEmpty else { return nil }
                    milliseconds = Int((fraction + "00").prefix(3))!
                    rest = rest.dropFirst(fraction.count)
                }
            }
            guard hours < 24 || (hours == 24 && minutes == 0 && seconds == 0 && milliseconds == 0) else { return nil }
            offset = nil
            if skip("Z") {
                offset = 0
            } else if let sign = rest.first, sign == "+" || sign == "-" {
                rest = rest.dropFirst()
                guard let h = digits(2) else { return nil }
                _ = skip(":")
                guard let m = digits(2), h < 24, m < 60 else { return nil }
                offset = (sign == "-" ? -1 : 1) * (h * 60 + m)
            }
        }
        guard rest.isEmpty else { return nil }
        let date = makeDate(
            makeDay(Double(year), Double(month - 1), Double(day)),
            makeTime(Double(hours), Double(minutes), Double(seconds), Double(milliseconds)))
        guard let offset else { return utc(date) }
        return date - Double(offset) * 60_000
    }
}

/// JSON has no dates: one is written as `toJSON` writes it, and read from such a text.
extension MvDate: Codable {
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        self.init(time: container.decodeNil() ? .nan : (MvDate.parse(try container.decode(String.self)) ?? .nan))
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        if time.isFinite { try container.encode(iso) } else { try container.encodeNil() }
    }
}
