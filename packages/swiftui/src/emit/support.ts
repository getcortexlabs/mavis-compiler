import type { Writer } from '@rafaelaugusto/mavis-compiler-ir'

/**
 * What the source has and Swift does not have, or has only on the newest systems, which a file
 * that uses it brings along.
 */
export type Helper =
  | 'subscript'
  | 'elementAt'
  | 'modulo'
  | 'splice'
  | 'trimmed'
  | 'uriComponent'
  | 'includes'
  | 'text'
  | 'fixed'
  | 'parsing'
  | 'parsingPrefix'
  | 'parsingInteger'
  | 'replace'
  | 'pad'
  | 'roundedHalfUp'
  | 'slice'
  | 'textSlice'
  | 'textPrefix'
  | 'substring'
  | 'sort'
  | 'split'
  | 'extremum'
  | 'glass'
  | 'glassGroup'
  | 'routePath'
  | 'indexed'
  | 'row'
  | 'error'
  | 'launch'

/** A helper that is written with another: `toFixed` writes a number too large for it as any number is written. */
const REQUIRED: Partial<Record<Helper, Helper>> = {
  fixed: 'text',
  parsing: 'trimmed',
  parsingPrefix: 'trimmed',
  parsingInteger: 'trimmed',
}

/**
 * The helpers a file asked for while it was written, each in an extension that is private to
 * the file, so that the views of one app can each bring their own.
 */
export function support(asked: ReadonlySet<Helper>, out: Writer): void {
  const needed = new Set(asked)
  for (const helper of asked) {
    const other = REQUIRED[helper]
    if (other) needed.add(other)
  }
  for (const [extended, helpers] of EXTENSIONS) {
    const written = helpers.filter(([helper]) => needed.has(helper))
    if (written.length === 0) continue
    out.line()
    out.block(`private extension ${extended} {`, () => {
      written.forEach(([, lines], position) => {
        if (position > 0) out.line()
        lines.forEach((line) => out.line(line))
      })
    })
  }
  if (needed.has('modulo')) {
    out.line()
    out.block('private func mvModulo(_ a: Double, _ b: Double) -> Double {', () => {
      out.line('let r = a.truncatingRemainder(dividingBy: b)')
      out.line('return r == 0 ? 0 : (r < 0 ? r + abs(b) : r)')
    })
    out.block('private func mvModulo(_ a: Int, _ b: Int) -> Int {', () => {
      out.line('if b == -1 { return 0 }')
      out.line('let r = a % b')
      out.line('return r >= 0 ? r : (b > 0 ? r + b : r - b)')
    })
  }
  if (needed.has('error')) {
    out.line()
    out.block('private struct MvError: LocalizedError {', () => {
      out.line('let message: String')
      out.line('var errorDescription: String? { message }')
    })
  }
  if (needed.has('launch')) {
    out.line()
    out.line('@MainActor')
    out.block('private func mvLaunch(_ work: @escaping @MainActor () async throws -> Void) {', () =>
      out.block('_Concurrency.Task {', () => {
        out.line('do { try await work() }')
        out.line(
          'catch { MvLog.error("Mavis", "Unhandled error: \\(error.localizedDescription)") }',
        )
      }),
    )
  }
  if (needed.has('row')) {
    out.line()
    ROW.forEach((line) => out.line(line))
  }
  if (needed.has('indexed')) {
    out.line()
    INDEXED.forEach((line) => out.line(line))
  }
  if (needed.has('extremum')) {
    out.line()
    EXTREMA.forEach((line) => out.line(line))
  }
  if (needed.has('routePath')) {
    out.line()
    ROUTE_PATH.forEach((line) => out.line(line))
  }
  if (needed.has('glassGroup')) {
    out.line()
    GLASS_GROUP.forEach((line) => out.line(line))
  }
}

const EXTREMA = [
  "/// JavaScript's `Math.max`: NaN when any number is NaN, and 0 above -0.",
  'private func mvMax(_ values: Double...) -> Double {',
  '    var largest = -Double.infinity',
  '    for value in values {',
  '        if value.isNaN { return .nan }',
  '        if value > largest || (value == 0 && largest == 0 && value.sign == .plus) { largest = value }',
  '    }',
  '    return largest',
  '}',
  '',
  "/// JavaScript's `Math.min`: NaN when any number is NaN, and -0 below 0.",
  'private func mvMin(_ values: Double...) -> Double {',
  '    var smallest = Double.infinity',
  '    for value in values {',
  '        if value.isNaN { return .nan }',
  '        if value < smallest || (value == 0 && smallest == 0 && value.sign == .minus) { smallest = value }',
  '    }',
  '    return smallest',
  '}',
]

// NavigationStack needs Hashable entries. A model keeps its identity when its fields change.
const ROUTE_PATH = [
  'private struct _MavisRoute<Value: AnyObject>: Swift.Hashable {',
  '    let value: Value',
  '    static func == (lhs: Self, rhs: Self) -> Bool { lhs.value === rhs.value }',
  '    func hash(into hasher: inout Swift.Hasher) { hasher.combine(ObjectIdentifier(value)) }',
  '',
  '    static func path(_ source: SwiftUI.Binding<[Value]>) -> SwiftUI.Binding<[Self]> {',
  '        SwiftUI.Binding(get: { source.wrappedValue.map { Self(value: $0) } },',
  '                        set: { entries, transaction in',
  '                            source.transaction(transaction).wrappedValue = entries.map { $0.value }',
  '                        })',
  '    }',
  '}',
]

type Helpers = [Helper, string[]][]

const ARRAY: Helpers = [
  [
    'subscript',
    [
      'func mvAt(_ index: Double) -> Element? {',
      '    guard let i = Int(exactly: index), indices.contains(i) else { return nil }',
      '    return self[i]',
      '}',
    ],
  ],
  [
    'elementAt',
    [
      "/// JavaScript's `at(index)`: an index below zero counts from the end.",
      'func mvElement(at index: Double) -> Element? {',
      '    let whole = index.isNaN ? 0 : index.rounded(.towardZero)',
      '    guard abs(whole) <= Double(count) else { return nil }',
      '    let position = whole < 0 ? count + Int(whole) : Int(whole)',
      '    return indices.contains(position) ? self[position] : nil',
      '}',
    ],
  ],
  [
    'splice',
    [
      "/// JavaScript's `splice(start, count)`: a start below zero counts from the end, and",
      '/// what falls outside the array is left out.',
      'mutating func remove(from start: Int, count: Int) {',
      '    let first = start < 0 ? Swift.max(self.count + start, 0) : Swift.min(start, self.count)',
      '    removeSubrange(first..<first + Swift.min(Swift.max(count, 0), self.count - first))',
      '}',
    ],
  ],
  [
    'slice',
    [
      "/// JavaScript's `slice(start, end)`: a fraction is dropped, a position below zero counts from",
      '/// the end, and what falls outside the array is left out.',
      'func mvSlice(_ start: Double, _ end: Double = .infinity) -> [Element] {',
      '    func position(_ value: Double) -> Int {',
      '        let whole = value.isNaN ? 0 : value.rounded(.towardZero)',
      '        return Int(whole < 0 ? Swift.max(Double(count) + whole, 0) : Swift.min(whole, Double(count)))',
      '    }',
      '    let first = position(start), last = position(end)',
      '    return first < last ? Array(self[first..<last]) : []',
      '}',
    ],
  ],
  [
    'sort',
    [
      "/// JavaScript's `toSorted`, merged in runs: elements that compare as equal keep their order,",
      '/// and a comparison that contradicts itself still ends.',
      'func mvSorted(after: (Element, Element) -> Bool) -> [Element] {',
      '    var items = self, merged = self',
      '    var width = 1',
      '    while width < items.count {',
      '        var start = 0',
      '        while start < items.count {',
      '            let middle = Swift.min(start + width, items.count)',
      '            let end = Swift.min(start + 2 * width, items.count)',
      '            var left = start, right = middle',
      '            for at in start..<end {',
      '                if right < end && (left == middle || after(items[left], items[right])) {',
      '                    merged[at] = items[right]',
      '                    right += 1',
      '                } else {',
      '                    merged[at] = items[left]',
      '                    left += 1',
      '                }',
      '            }',
      '            start = end',
      '        }',
      '        Swift.swap(&items, &merged)',
      '        width *= 2',
      '    }',
      '    return items',
      '}',
      '',
      "/// JavaScript's `sort`, in place.",
      'mutating func mvSort(after: (Element, Element) -> Bool) {',
      '    self = mvSorted(after: after)',
      '}',
    ],
  ],
]

const STRING: Helpers = [
  [
    'uriComponent',
    [
      "/// JavaScript's `encodeURIComponent`: all but letters, digits and -_.!~*'() is percent encoded.",
      'var uriComponent: String {',
      '    let kept = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.!~*\'()")',
      '    return addingPercentEncoding(withAllowedCharacters: kept) ?? self',
      '}',
    ],
  ],
  [
    'trimmed',
    [
      "/// JavaScript's `trim`: a byte order mark is white space, and a next-line character is not.",
      'var trimmed: String {',
      '    var space = CharacterSet.whitespacesAndNewlines',
      '    space.insert("\\u{FEFF}")',
      '    space.remove("\\u{85}")',
      '    return trimmingCharacters(in: space)',
      '}',
    ],
  ],
  [
    'includes',
    [
      "/// JavaScript's `includes`: every string has the empty one in it.",
      'func includes(_ other: String) -> Bool {',
      '    other.isEmpty || contains(other)',
      '}',
    ],
  ],
  [
    'split',
    [
      "/// JavaScript's `split` with a separator that is not empty, which is looked for among the",
      '/// UTF-16 code units: Swift would compare characters, and take an accent as part of a letter.',
      'func mvSplit(_ separator: String) -> [String] {',
      '    let units = Array(utf16), part = Array(separator.utf16)',
      '    var pieces: [String] = [], start = 0, at = 0',
      '    while at + part.count <= units.count {',
      '        if units[at..<at + part.count].elementsEqual(part) {',
      '            pieces.append(String(decoding: units[start..<at], as: UTF16.self))',
      '            at += part.count',
      '            start = at',
      '        } else {',
      '            at += 1',
      '        }',
      '    }',
      '    pieces.append(String(decoding: units[start...], as: UTF16.self))',
      '    return pieces',
      '}',
    ],
  ],
  [
    'replace',
    [
      "/// JavaScript's `replace` and `replaceAll` with a string to look for, among the UTF-16 code units.",
      "/// In the replacement, `$$`, `$&`, `$`` and `$'` are what JavaScript makes of them.",
      'func mvReplace(_ pattern: String, _ replacement: String, all: Bool) -> String {',
      '    let units = Array(utf16), part = Array(pattern.utf16), with = Array(replacement.utf16)',
      '    var out: [UInt16] = [], start = 0, at = 0',
      '    while at + part.count <= units.count {',
      '        guard units[at..<at + part.count].elementsEqual(part) else { at += 1; continue }',
      '        out += units[start..<at]',
      '        var i = 0',
      '        while i < with.count {',
      '            let next = i + 1 < with.count && with[i] == 36 ? with[i + 1] : 0',
      '            switch next {',
      '            case 36: out.append(36)',
      '            case 38: out += part',
      '            case 96: out += units[0..<at]',
      '            case 39: out += units[(at + part.count)...]',
      '            default: out.append(with[i]); i += 1; continue',
      '            }',
      '            i += 2',
      '        }',
      '        start = at + part.count',
      '        if !all { break }',
      '        at = part.isEmpty ? at + 1 : start',
      '    }',
      '    out += units[start...]',
      '    return String(decoding: out, as: UTF16.self)',
      '}',
    ],
  ],
  [
    'pad',
    [
      "/// JavaScript's `padStart` and `padEnd`: the filler is repeated, and cut to the UTF-16 length asked for.",
      'func mvPad(_ length: Double, _ filler: String, atStart: Bool) -> String {',
      '    let units = Array(utf16), fill = Array(filler.utf16)',
      '    let target = length.isNaN ? 0 : Int(min(max(length, 0), 1e9).rounded(.towardZero))',
      '    if target <= units.count || fill.isEmpty { return self }',
      '    var padding: [UInt16] = []',
      '    while padding.count < target - units.count { padding += fill }',
      '    padding.removeLast(padding.count - (target - units.count))',
      '    return String(decoding: atStart ? padding + units : units + padding, as: UTF16.self)',
      '}',
    ],
  ],
  [
    'textPrefix',
    [
      'func mvPrefix(_ limit: Int) -> String {',
      '    var units = utf16.prefix(limit)',
      '    if let last = units.last, (0xD800...0xDBFF).contains(last) { units = units.dropLast() }',
      '    return String(decoding: units, as: UTF16.self)',
      '}',
    ],
  ],
  [
    'textSlice',
    [
      "/// JavaScript's `slice(start, end)` on a string, which counts UTF-16 code units, for a string",
      '/// that holds no character that takes two of them, and so is never cut inside one.',
      'func mvSlice(_ start: Double, _ end: Double = .infinity) -> String {',
      '    let units = Array(utf16)',
      '    func position(_ value: Double) -> Int {',
      '        let whole = value.isNaN ? 0 : value.rounded(.towardZero)',
      '        return Int(whole < 0 ? Swift.max(Double(units.count) + whole, 0) : Swift.min(whole, Double(units.count)))',
      '    }',
      '    let first = position(start), last = position(end)',
      '    return first < last ? String(decoding: units[first..<last], as: UTF16.self) : ""',
      '}',
    ],
  ],
  [
    'substring',
    [
      "/// Dart's `substring(start, end)` on a string that holds no character that takes two UTF-16 code",
      '/// units: positions that are not in order within the string stop the app, as Dart throws a `RangeError`.',
      'func mvSubstring(_ start: Int, _ end: Int? = nil) -> String {',
      '    let units = Array(utf16), last = end ?? units.count',
      '    precondition(0 <= start && start <= last && last <= units.count, "RangeError: \\(start)..<\\(last) is not within 0..<\\(units.count)")',
      '    return String(decoding: units[start..<last], as: UTF16.self)',
      '}',
    ],
  ],
]

const DOUBLE: Helpers = [
  [
    'text',
    [
      '/// The number as JavaScript writes it: no `.0` on a whole one, and an exponent only from',
      '/// 1e21 up and below 1e-6.',
      'var text: String {',
      '    if isNaN { return "NaN" }',
      '    if isInfinite { return self < 0 ? "-Infinity" : "Infinity" }',
      '    if self == 0 { return "0" }',
      '    let written = "\\(magnitude)".split(separator: "e")',
      '    let parts = written[0].split(separator: ".")',
      '    var digits = parts.joined()',
      '    var point = parts[0].count + (written.count > 1 ? Int(written[1])! : 0)',
      '    while digits.hasPrefix("0") {',
      '        digits.removeFirst()',
      '        point -= 1',
      '    }',
      '    while digits.hasSuffix("0") { digits.removeLast() }',
      '    let sign = self < 0 ? "-" : ""',
      '    if point > 21 || point < -5 {',
      '        let fraction = digits.count > 1 ? "." + digits.dropFirst() : ""',
      '        return "\\(sign)\\(digits.prefix(1))\\(fraction)e\\(point > 0 ? "+" : "-")\\(abs(point - 1))"',
      '    }',
      '    if point <= 0 { return sign + "0." + String(repeating: "0", count: -point) + digits }',
      '    if point >= digits.count {',
      '        return sign + digits + String(repeating: "0", count: point - digits.count)',
      '    }',
      '    return "\\(sign)\\(digits.prefix(point)).\\(digits.dropFirst(point))"',
      '}',
    ],
  ],
  [
    'fixed',
    [
      "/// JavaScript's `toFixed`: a number halfway between two results goes away from zero.",
      'func fixed(_ digits: Int) -> String {',
      '    guard isFinite, magnitude < 1e21 else { return text }',
      '    let isHalfway = self != 0 && significandWidth - Int(exponent) == digits + 1',
      '    let rounded = isHalfway ? (self < 0 ? nextDown : nextUp) : self',
      '    return String(format: "%.\\(digits)f", rounded == 0 ? 0 : rounded)',
      '}',
    ],
  ],
  [
    'parsing',
    [
      "/// The number that a string spells, as JavaScript's `Number()` reads one written in decimal.",
      'init(parsing text: String) {',
      '    let spelled = text.trimmed',
      '    let isDecimal = spelled.allSatisfy { $0.isASCII && ($0.isNumber || "+-.eE".contains($0)) }',
      '    switch spelled {',
      '    case "": self = 0',
      '    case "Infinity", "+Infinity": self = .infinity',
      '    case "-Infinity": self = -.infinity',
      '    default: self = (isDecimal ? Double(spelled) : nil) ?? .nan',
      '    }',
      '}',
    ],
  ],
  [
    'roundedHalfUp',
    [
      "/// JavaScript's `Math.round`: a number halfway between two whole ones goes up.",
      'var roundedHalfUp: Double {',
      '    let below = rounded(.down)',
      '    return self - below < 0.5 ? below : below + 1',
      '}',
    ],
  ],
  [
    'parsingPrefix',
    [
      "/// JavaScript's `parseFloat`: the longest number written at the start, after white space.",
      'init(parsingPrefix text: String) {',
      '    let chars = Array(text.trimmed.utf8)',
      '    let isDigit = { (at: Int) in at < chars.count && chars[at] >= 48 && chars[at] <= 57 }',
      '    var end = chars.first == 43 || chars.first == 45 ? 1 : 0',
      '    if chars[end...].starts(with: Array("Infinity".utf8)) {',
      '        self = chars.first == 45 ? -.infinity : .infinity',
      '        return',
      '    }',
      '    var digits = 0',
      '    while isDigit(end) { end += 1; digits += 1 }',
      '    if end < chars.count && chars[end] == 46 {',
      '        end += 1',
      '        while isDigit(end) { end += 1; digits += 1 }',
      '    }',
      '    if digits == 0 {',
      '        self = .nan',
      '        return',
      '    }',
      '    if end < chars.count && chars[end] | 32 == 101 {',
      '        var at = end + 1',
      '        if at < chars.count && (chars[at] == 43 || chars[at] == 45) { at += 1 }',
      '        let first = at',
      '        while isDigit(at) { at += 1 }',
      '        if at > first { end = at }',
      '    }',
      '    self = Double(String(decoding: chars[0..<end], as: UTF8.self)) ?? .nan',
      '}',
    ],
  ],
  [
    'parsingInteger',
    [
      "/// JavaScript's `parseInt`: the whole number written at the start, after white space, in base 10,",
      '/// or in base 16 after `0x` where no base is given.',
      'init(parsingInteger text: String, hex: Bool) {',
      '    var chars = Array(text.trimmed.utf8)[...]',
      '    let negative = chars.first == 45',
      '    if chars.first == 43 || chars.first == 45 { chars = chars.dropFirst() }',
      '    var radix = 10',
      '    if hex && chars.count >= 2 && chars.first == 48 && chars.dropFirst().first.map({ $0 | 32 }) == 120 {',
      '        radix = 16',
      '        chars = chars.dropFirst(2)',
      '    }',
      '    let digits = chars.prefix { Int(String(UnicodeScalar($0)), radix: radix) != nil }',
      '    if digits.isEmpty {',
      '        self = .nan',
      '        return',
      '    }',
      '    let written = String(decoding: digits, as: UTF8.self)',
      '    let value = radix == 10',
      '        ? Double(written)!',
      '        : written.reduce(0.0) { $0 * 16 + Double(Int(String($1), radix: 16)!) }',
      '    self = negative ? -value : value',
      '}',
    ],
  ],
]

const VIEW: Helpers = [
  [
    'glass',
    [
      '/// Liquid Glass where the system has it, and the blur it had before where it does not.',
      '@ViewBuilder',
      'func glass(',
      '    cornerRadius: CGFloat? = nil,',
      '    tint: Color? = nil,',
      '    isClear: Bool = false,',
      '    isInteractive: Bool = false',
      ') -> some View {',
      '    let shape = cornerRadius.map { AnyShape(.rect(cornerRadius: $0)) } ?? AnyShape(.capsule)',
      '    if #available(iOS 26.0, macOS 26.0, *) {',
      '        glassEffect((isClear ? Glass.clear : .regular).tint(tint).interactive(isInteractive), in: shape)',
      '    } else {',
      '        background(.regularMaterial, in: shape)',
      '    }',
      '}',
    ],
  ],
]

const GLASS_GROUP = [
  '/// Glass that joins other glass near it, where the system has Liquid Glass.',
  'private struct GlassGroup<Content: View>: View {',
  '    let spacing: CGFloat',
  '    @ViewBuilder let content: Content',
  '',
  '    var body: some View {',
  '        if #available(iOS 26.0, macOS 26.0, *) {',
  '            GlassEffectContainer(spacing: spacing) { content }',
  '        } else {',
  '            content',
  '        }',
  '    }',
  '}',
]

const EXTENSIONS: [extended: string, helpers: Helpers][] = [
  ['Array', ARRAY],
  ['String', STRING],
  ['Double', DOUBLE],
  ['View', VIEW],
]

/** The positions of a collection beside its elements, as `enumerated` gives them, made as read. */
const INDEXED = [
  'private struct MvIndexed<Base: RandomAccessCollection>: RandomAccessCollection {',
  '    let base: Base',
  '    init(_ base: Base) { self.base = base }',
  '    var startIndex: Base.Index { base.startIndex }',
  '    var endIndex: Base.Index { base.endIndex }',
  '    func index(after i: Base.Index) -> Base.Index { base.index(after: i) }',
  '    func index(before i: Base.Index) -> Base.Index { base.index(before: i) }',
  '    func index(_ i: Base.Index, offsetBy n: Int) -> Base.Index { base.index(i, offsetBy: n) }',
  '    func distance(from a: Base.Index, to b: Base.Index) -> Int { base.distance(from: a, to: b) }',
  '    subscript(position: Base.Index) -> (offset: Int, element: Base.Element) {',
  '        (base.distance(from: base.startIndex, to: position), base[position])',
  '    }',
  '}',
]

/** A row in a view of its own, so that a change to an object that it shows draws it alone. */
const ROW = [
  'private struct MvRow<Content: View>: View {',
  '    @ViewBuilder let content: () -> Content',
  '    var body: some View { content() }',
  '}',
]
