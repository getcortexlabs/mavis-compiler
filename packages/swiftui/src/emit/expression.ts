import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { before, binding, refuse, type Site } from '../site.js'
import { doubleLiteral, escaped, identifier, local, owned, typeName } from '../swift.js'

type Infix = ir.Arithmetic | ir.Comparison | ir.Logical

const PRECEDENCE: Record<Infix['operator'], number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 3,
  '<=': 3,
  '>': 3,
  '>=': 3,
  '+': 4,
  '-': 4,
  '*': 5,
  '/': 5,
  '%': 5,
  modulo: 5,
}

export function expression(node: ir.Expression, site: Site): string {
  switch (node.kind) {
    case 'clockPart': {
      const value = `Calendar(identifier: .gregorian).component(.${node.part}, from: Date())`
      return node.part === 'month' ? `(${value} - 1)` : value
    }
    case 'freshIdentity':
      return 'Foundation.UUID().uuidString'
    case 'literal':
      if (typeof node.value === 'string') return `"${escaped(node.value)}"`
      if (typeof node.value === 'boolean') return String(node.value)
      return node.type.kind === 'double' ? doubleLiteral(node.value) : String(node.value)
    case 'state':
    case 'computed':
      if (node.store) return `${node.store}.shared.${identifier(node.name)}`
      return owned(node.name, site)
    case 'prop':
      return owned(node.name, site)
    case 'local':
      return identifier(node.name)
    case 'subscript': {
      if (!node.fallback) return `${primary(node.of, site)}[${expression(node.index, site)}]`
      site.needs.add('subscript')
      const fallback =
        node.fallback.kind === 'conditional'
          ? primary(node.fallback, site)
          : expression(node.fallback, site)
      return `(${primary(node.of, site)}.mvAt(Double(${expression(node.index, site)})) ?? ${fallback})`
    }
    case 'arithmetic':
      if (node.operator === '%' && node.type.kind === 'double')
        return `${primary(node.left, site)}.truncatingRemainder(dividingBy: ${expression(node.right, site)})`
      if (node.operator === 'modulo') {
        site.needs.add('modulo')
        return `mvModulo(${expression(node.left, site)}, ${expression(node.right, site)})`
      }
      return infix(node, site)
    case 'comparison':
    case 'logical':
      return infix(node, site)
    case 'negation':
      return `-${primary(node.operand, site)}`
    case 'not':
      return `!${primary(node.operand, site)}`
    case 'conditional': {
      const part = (child: ir.Expression) =>
        child.kind === 'conditional' ? primary(child, site) : expression(child, site)
      return `${part(node.condition)} ? ${part(node.then)} : ${part(node.else)}`
    }
    case 'array':
      return `[${node.elements.map((element) => expression(element, site)).join(', ')}]`
    case 'concat':
      if (node.distinct)
        return `({ (items: [String]) -> [String] in var seen = Set<[UInt8]>(); return items.filter { seen.insert(Array($0.utf8)).inserted } })(${expression(node.parts[0]!, site)})`
      return node.parts.length === 1
        ? node.parts.map((part) => expression(part, site)).join()
        : node.parts.map((part) => primary(part, site)).join(' + ')
    case 'sequence':
      return `Array(${range(node, site)})`
    case 'traverse':
      return traversal(node, site)
    case 'fold':
      return fold(node, site)
    case 'search':
      return search(node, site)
    case 'object': {
      const fields = node.fields.map(
        (field) => `${identifier(field.name)}: ${expression(field.value, site)}`,
      )
      return `${typeName(node.type)}(${fields.join(', ')})`
    }
    case 'member':
      return `${primary(node.of, site)}${node.optional ? '?.' : '.'}${identifier(node.name)}`
    case 'nothing':
      return 'nil'
    case 'coalesce':
      if (node.empty)
        return `(({ (text: String?) in text?.isEmpty == false ? text : nil })(${expression(node.value, site)}) ?? ${primary(node.fallback, site)})`
      return `(${primary(node.value, site)} ?? ${primary(node.fallback, site)})`
    case 'unwrap':
      return `${primary(node.value, site)}!`
    case 'present':
      if (node.truthy) {
        const type = node.value.type.kind === 'optional' ? node.value.type.of : node.value.type
        const read = primary(node.value, site)
        if (type.kind === 'string')
          return node.value.type.kind === 'optional'
            ? `(${read}?.isEmpty == false)`
            : `(!${read}.isEmpty)`
        if (type.kind === 'integer')
          return node.value.type.kind === 'optional' ? `((${read} ?? 0) != 0)` : `(${read} != 0)`
        return `({ (n: Double?) in n.map { $0 != 0 && !$0.isNaN } ?? false })(${read})`
      }
      return `(${primary(node.value, site)} != nil)`
    case 'invoke':
      if (!node.native) {
        const call = invocation(node.function, node.arguments, site)
        return node.awaited ? `try await ${call}` : call
      }
      return `${node.awaited ? 'await ' : ''}${nativeCall(node.function, node.arguments, site)}`
    case 'jsonEntries': {
      const names = [node.key, node.item]
      const scope = binding(site, [...names, ...node.locals.map((v) => v.name)])
      const locals = node.locals.map(
        (v) => `let ${local(v.name, scope)} = ${expression(v.value, scope)}`,
      )
      const body = [...locals, `return ${expression(node.predicate, scope)}`].join('\n')
      return `${expression(node.of, site)}.record(${typeName(node.type.value)}.self, limit: ${node.limit ?? 'nil'}) { ${names.map((n) => local(n, scope)).join(', ')} in\n${body}\n}`
    }
    case 'json': {
      const input = expression(node.of, site)
      if (node.operation === 'encodeModel') return `(MvJSON.encode(${input}) ?? "")`
      if (node.operation === 'whole') return `MvJSON.isInteger(Double(${input}))`
      if (node.operation === 'finiteNumber') return `Double(${input}).isFinite`
      if (node.operation === 'parse') return `try MvJSON.parse(${input})`
      if (node.operation === 'field') return `${input}.field("${escaped(node.field!)}")`
      return `${input}.${node.operation}`
    }
    case 'fetch':
      return `try await MvFetch.json(${typeName(node.type)}.self, ${fetched(node, site)})`
    case 'length':
      return `${primary(node.of, site)}.${node.of.type.kind === 'string' ? 'utf16.count' : 'count'}`
    case 'interpolation':
      return `"${node.parts.map((part) => interpolated(part, site)).join('')}"`
    case 'convert':
      return node.type.kind === 'array'
        ? converted(primary(node.value, site), node.type)
        : converted(expression(node.value, site), node.type)
    case 'rewrite':
      if (node.method === 'trim') site.needs.add('trimmed')
      if (node.method === 'encodeURIComponent') site.needs.add('uriComponent')
      return `${primary(node.of, site)}.${REWRITINGS[node.method]}`
    case 'match':
      return match(node, site)
    case 'parse': {
      const text = expression(node.text, before(site, false))
      if (node.as === 'float') {
        site.needs.add('parsingPrefix')
        return `Double(parsingPrefix: ${text})`
      }
      if (node.as) {
        site.needs.add('parsingInteger')
        return `Double(parsingInteger: ${text}, hex: ${node.as === 'integer'})`
      }
      site.needs.add('parsing')
      return `Double(parsing: ${text})`
    }
    case 'join':
      return join(node, site)
    case 'textEdit':
      return textEdit(node, site)
    case 'formatted':
      return formatted(node, site)
    case 'fixed':
      site.needs.add('fixed')
      return `${primary(node.value, site)}.fixed(${node.digits})`
    case 'isNaN':
      return `${primary(node.operand, site)}.isNaN`
    case 'round':
      return rounding(node, site)
    case 'abs':
      return `abs(${expression(node.operand, before(site, false))})`
    case 'find':
      return find(node, site)
    case 'slice':
      return slice(node, site)
    case 'split':
      if (node.separator === '') {
        refuse(site, 'unsupported-split', 'An empty separator cuts a string into UTF-16 code units')
      }
      site.needs.add('split')
      return `${primary(node.of, site)}.mvSplit("${escaped(node.separator)}")`
    case 'extremum':
      return extremum(node, site)
    case 'sorted':
      site.needs.add('sort')
      return `${primary(node.of, site)}.${comparing('mvSorted', node.compare, site)}`
    case 'makeDate':
      return madeDate(node, site)
    case 'datePart': {
      const of = primary(node.of, site)
      if (node.part === 'time') return `${of}.time`
      return `${of}.part(.${node.part}${node.utc ? ', utc: true' : ''})`
    }
    case 'dateText':
      return dateText(node, site)
    case 'translate': {
      const values = node.values.length
        ? `, [${node.values.map(({ name, value }) => `"${escaped(name)}": ${expression(value, site)}`).join(', ')}]`
        : ''
      const count = node.count
        ? `, count: ${node.count.type.kind === 'integer' ? expression(node.count, site) : `Int(${expression(node.count, site)})`}`
        : ''
      return `MvI18n.t("${escaped(node.key)}"${values}${count})`
    }
    case 'dateWith':
      return `${primary(node.of, site)}.with(.${node.part}, ${double(node.value, site)}${node.utc ? ', utc: true' : ''})`
    case 'record':
      return record(node, site)
    case 'lookup':
      return `${primary(node.of, site)}[${expression(node.key, site)}]`
    case 'hasKey':
      return `${primary(node.of, site)}.has(${expression(node.key, site)})`
    case 'recordPart':
      return `${primary(node.of, site)}.${node.part}`
    case 'at': {
      site.needs.add('elementAt')
      const index = expression(node.index, site)
      const position = node.index.type.kind === 'integer' ? `Double(${index})` : index
      return `${primary(node.of, site)}.mvElement(at: ${position})`
    }
  }
}

function double(node: ir.Expression, site: Site): string {
  const value = expression(node, site)
  return node.type.kind === 'integer' ? `Double(${value})` : value
}

function madeDate({ from }: ir.MakeDate, site: Site): string {
  switch (from.kind) {
    case 'now':
      return 'MvDate.now()'
    case 'time':
      return `MvDate(time: ${double(from.time, site)})`
    case 'text':
      return from.dart
        ? `MvDate.tryParse(${expression(from.text, site)})`
        : `MvDate(parsing: ${expression(from.text, site)})`
    case 'parts': {
      const parts = from.parts.map((part) => double(part, site)).join(', ')
      return `MvDate(parts: [${parts}], utc: ${from.utc}${from.exactYear ? ', exactYear: true' : ''})`
    }
  }
}

function dateText({ of, format }: ir.DateText, site: Site): string {
  if (format.kind === 'iso') return `${primary(of, site)}.iso`
  if (format.kind === 'iso8601') return `${primary(of, site)}.iso8601(utc: ${format.utc})`
  const options = [
    format.locale !== undefined && `locale: "${escaped(format.locale)}"`,
    format.skeleton !== undefined && `skeleton: "${escaped(format.skeleton)}"`,
    format.dateStyle && `date: .${format.dateStyle}`,
    format.timeStyle && `time: .${format.timeStyle}`,
    format.timeZone !== undefined && `timeZone: "${escaped(format.timeZone)}"`,
  ].filter(Boolean)
  return `${primary(of, site)}.text(${options.join(', ')})`
}

/** A record written out: its keys in order, each spread record merged in where it is written. */
function record(node: ir.RecordLiteral, site: Site): string {
  const [source, pair] = node.entries
  if (node.refreshLimit && source && 'spread' in source && pair && 'key' in pair)
    return `${primary(source.spread, site)}.refreshing(${expression(pair.key, site)}, ${expression(pair.value, site)}, keeping: ${node.refreshLimit})`
  const fresh = `${typeName(node.type)}()`
  const pairs = node.entries.flatMap((entry) =>
    'spread' in entry ? [] : [`(${expression(entry.key, site)}, ${expression(entry.value, site)})`],
  )
  if (pairs.length === node.entries.length) {
    return pairs.length ? `${typeName(node.type)}([${pairs.join(', ')}])` : fresh
  }
  const [first, ...rest] = node.entries
  const spreadFirst = first !== undefined && 'spread' in first
  const start = spreadFirst ? primary(first.spread, site) : fresh
  const steps = (spreadFirst ? rest : node.entries).map((entry) =>
    'spread' in entry
      ? `.merging(${expression(entry.spread, site)})`
      : `.with(${expression(entry.key, site)}, ${expression(entry.value, site)})`,
  )
  return start + steps.join('')
}

/**
 * The element that `find` or `findLast` gives, or the fallback. A function that takes the
 * position gets it from `enumerated`, which is gone through backwards for `findLast`.
 */
function find(node: ir.Find, site: Site): string {
  const names = [node.index, node.item].flatMap((name) =>
    name === undefined ? [] : [local(name, site)],
  )
  const inner = before(site, false)
  const inside = before(binding(site, [node.item, node.index]), false)
  const closure = `{ ${names.join(', ')} in ${expression(node.body, inside)} }`
  const of = primary(node.of, inner)
  if (node.routePattern && node.body.kind === 'comparison')
    return `routeFind(rows: ${of}, pattern: "${escaped(node.routePattern)}", id: ${expression(node.body.right, inner)}, matches: ${closure})`
  const isLast = node.method === 'findLast'
  const found =
    node.index === undefined
      ? `${of}.${isLast ? 'last' : 'first'} ${closure}`
      : `${of}.enumerated()${isLast ? '.reversed()' : ''}.first ${closure}?.element`
  return node.fallback ? `(${found} ?? ${primary(node.fallback, inner)})` : `(${found})`
}

/** Each element as JavaScript's `String` writes it, and an element that is missing as nothing. */
function join(node: ir.Join, site: Site): string {
  const inner = before(site, false)
  const of = primary(node.of, inner)
  const separator = expression(node.separator, inner)
  const element = node.of.type.kind === 'array' ? node.of.type.element : node.of.type
  const written = (value: string, type: ir.Type): string | undefined => {
    if (type.kind === 'string') return value
    if (type.kind === 'double') {
      site.needs.add('text')
      return `${value}.text`
    }
    if (type.kind === 'integer' || type.kind === 'boolean') return `String(${value})`
    if (type.kind !== 'optional') return undefined
    const present = written('$0', type.of)
    return present && `(${value}.map { ${present} } ?? "")`
  }
  const each = written('$0', element)
  if (each === undefined) {
    refuse(site, 'unsupported-join', 'join writes strings, numbers and booleans, for now')
    return '""'
  }
  const strings = each === '$0' ? of : `${of}.map { ${each} }`
  return `${strings}.joined(separator: ${separator})`
}

function textEdit(node: ir.TextEdit, site: Site): string {
  const inner = before(site, false)
  const [first, second] = node.arguments
  const of = primary(node.of, inner)
  if (node.method === 'replace' || node.method === 'replaceAll') {
    site.needs.add('replace')
    const pattern = expression(first, inner)
    const all = node.method === 'replaceAll'
    return `${of}.mvReplace(${pattern}, ${expression(second, inner)}, all: ${all})`
  }
  site.needs.add('pad')
  const length =
    first.type.kind === 'integer' ? `Double(${expression(first, inner)})` : expression(first, inner)
  const atStart = node.method === 'padStart'
  return `${of}.mvPad(${length}, ${expression(second, inner)}, atStart: ${atStart})`
}

/** Foundation's format style, which rounds half to even unless it is told otherwise, as JavaScript does not. */
function formatted(node: ir.Formatted, site: Site): string {
  const inner = before(site, false)
  const value =
    node.value.type.kind === 'integer'
      ? `Double(${expression(node.value, inner)})`
      : primary(node.value, inner)
  const style =
    node.style === 'currency'
      ? `.currency(code: "${escaped(node.currency ?? '')}")`
      : node.style === 'percent'
        ? '.percent'
        : '.number'
  const digits = node.fractionDigits
  const parts = [
    style,
    ...(node.locale ? [`.locale(Locale(identifier: "${escaped(node.locale)}"))`] : []),
    ...(digits ? [`.precision(.fractionLength(${digits.minimum}...${digits.maximum}))`] : []),
    '.rounded(rule: .toNearestOrAwayFromZero)',
  ]
  return `${value}.formatted(${parts.join('')})`
}

/** Positions are numbers that may have a fraction, as JavaScript's are. */
function slice(node: ir.Slice, site: Site): string {
  const text = node.of.type.kind === 'string'
  if (node.prefixLimit !== undefined && !unpaired(node.of)) {
    site.needs.add('textPrefix')
    return `${primary(node.of, site)}.mvPrefix(${node.prefixLimit})`
  }
  if (text && !unpaired(node.of)) {
    const [method, texts, example] = node.checked
      ? ['substring', 'toIso8601String() or fixed()', 'date.toIso8601String().substring(0, 10)']
      : ['slice', 'toISOString() or toFixed()', 'date.toISOString().slice(0, 10)']
    refuse(
      site,
      'unsupported-slice',
      `${method} on a string can cut a character that takes two UTF-16 code units in half, which a Swift string cannot hold: ${method} the text of ${texts} where it is written, as ${example}`,
    )
    return '""'
  }
  if (node.checked) {
    site.needs.add('substring')
    const positions = [node.start, ...(node.end ? [node.end] : [])]
    const inner = before(site, false)
    return `${primary(node.of, site)}.mvSubstring(${positions.map((position) => expression(position, inner)).join(', ')})`
  }
  site.needs.add(text ? 'textSlice' : 'slice')
  const inner = before(site, false)
  const positions = [node.start, ...(node.end ? [node.end] : [])].map((position) =>
    position.type.kind === 'integer'
      ? `Double(${expression(position, inner)})`
      : expression(position, inner),
  )
  return `${primary(node.of, site)}.mvSlice(${positions.join(', ')})`
}

/**
 * Whether a string can hold no character that takes two UTF-16 code units, as the text of
 * `toISOString()`, `toIso8601String()` and `toFixed()`, which only has ASCII in it, and what is
 * sliced of one.
 */
function unpaired(node: ir.Expression): boolean {
  switch (node.kind) {
    case 'dateText':
      return node.format.kind === 'iso' || node.format.kind === 'iso8601'
    case 'fixed':
      return true
    case 'slice':
      return unpaired(node.of)
    default:
      return false
  }
}

/** Swift's own `max` and `min` are JavaScript's for integers, which are never NaN or -0. */
function extremum(node: ir.Extremum, site: Site): string {
  const operands = node.operands.map((operand) => expression(operand, before(site, false)))
  if (node.type.kind === 'integer') return `Swift.${node.method}(${operands.join(', ')})`
  site.needs.add('extremum')
  return `mv${node.method === 'max' ? 'Max' : 'Min'}(${operands.join(', ')})`
}

/**
 * A sort that is told whether the first of two elements goes after the second. Without a
 * comparator, strings go in the order of their UTF-16 code units.
 */
export function comparing(method: string, compare: ir.Comparator | undefined, site: Site): string {
  let closure = '{ $1.utf16.lexicographicallyPrecedes($0.utf16) }'
  if (compare) {
    const names = [compare.first, compare.second].map((name) => local(name, site))
    const inside = before(binding(site, [compare.first, compare.second]), false)
    closure = `{ ${names.join(', ')} in ${primary(compare.body, inside)} > 0 }`
  }
  return site.beforeBrace ? `${method}(after: ${closure})` : `${method} ${closure}`
}

/** Without a locale, a case is the one that Unicode gives every language, as in JavaScript. */
const REWRITINGS: Record<ir.Rewriting['method'], string> = {
  searchFold:
    'decomposedStringWithCanonicalMapping.replacingOccurrences(of: "[\\u{0300}-\\u{036f}]", with: "", options: .regularExpression).lowercased()',
  groupThousands:
    'replacingOccurrences(of: #"\\B(?=(\\d{3})+(?!\\d))"#, with: ".", options: .regularExpression)',
  trim: 'trimmed',
  toUpperCase: 'uppercased(with: nil)',
  toLowerCase: 'lowercased(with: nil)',
  encodeURIComponent: 'uriComponent',
}

/**
 * Every string has the empty one in it. Swift says so of a start and of an end, and says the
 * opposite of the middle, so only a string written here and not empty is looked for as it is.
 */
function match(node: ir.Match, site: Site): string {
  const of = primary(node.of, site)
  const value = expression(node.value, before(site, false))
  if (node.method === 'startsWith') return `${of}.hasPrefix(${value})`
  if (node.method === 'endsWith') return `${of}.hasSuffix(${value})`
  if (node.value.kind === 'literal' && node.value.value !== '') return `${of}.contains(${value})`
  site.needs.add('includes')
  return `${of}.includes(${value})`
}

function rounding(node: ir.Rounding, site: Site): string {
  const operand = primary(node.operand, site)
  if (node.method !== 'round') return `${operand}.rounded(${ROUNDINGS[node.method]})`
  site.needs.add('roundedHalfUp')
  return `${operand}.roundedHalfUp`
}

const ROUNDINGS: Record<Exclude<ir.RoundingMethod, 'round'>, string> = {
  floor: '.down',
  ceil: '.up',
  trunc: '.towardZero',
}

/** A native function is a function of the module, whose arguments are labeled as it names them. */
export function nativeCall(name: string, values: ir.Expression[], site: Site): string {
  const native = site.natives?.get(name)
  const labels = native?.kind === 'function' ? native.parameters.map((p) => p.name) : []
  const given = values.map((value, position) => {
    const label = labels[position]
    return `${label === undefined ? '' : `${identifier(label)}: `}${expression(value, site)}`
  })
  return `${identifier(name)}(${given.join(', ')})`
}

export function invocation(name: string, values: ir.Expression[], site: Site): string {
  return `${owned(name, site)}(${values.map((value) => expression(value, site)).join(', ')})`
}

/**
 * The whole numbers from 1 to a count, as the range it is in Swift. The range is half-open
 * because `1...0` is not an empty range but a crash.
 */
export function range({ count }: ir.Sequence, site: Site): string {
  if (count.type.kind !== 'integer') {
    refuse(
      site,
      'unsupported-count',
      'A number that may have a fraction cannot say how many times to repeat',
    )
  }
  if (count.kind === 'literal' && typeof count.value === 'number' && count.value >= 1) {
    return `1...${count.value}`
  }
  const one: ir.Literal = { kind: 'literal', value: 1, type: { kind: 'integer' } }
  const past: ir.Arithmetic = {
    kind: 'arithmetic',
    operator: '+',
    left: count,
    right: one,
    type: { kind: 'integer' },
  }
  return `1..<${expression(past, site)}`
}

/**
 * Each method as Swift has it. A function that takes the position gets it from `enumerated`,
 * and a position that was not found is -1, as it is in JavaScript.
 */
function traversal(node: ir.Traversal, site: Site): string {
  const names = [node.index, node.item].flatMap((name) =>
    name === undefined ? [] : [local(name, site)],
  )
  const inside = before(binding(site, [node.item, node.index]), false)
  const closure = `{ ${names.join(', ')} in ${expression(node.body, inside)} }`
  const isCounted = node.index !== undefined
  const elements = `${primary(node.of, site)}${isCounted ? '.enumerated()' : ''}`
  const call = (method: string, label = '') =>
    site.beforeBrace
      ? `${elements}.${method}(${label}${closure})`
      : `${elements}.${method} ${closure}`
  switch (node.method) {
    case 'indexBy':
      return `${typeName(node.type)}(${elements}.map { ${names[0]} in (${expression(node.body, inside)}, ${names[0]}) })`
    case 'compactMap':
      return call('compactMap')
    case 'filter':
      return isCounted ? `${call('filter')}.map(\\.element)` : call('filter')
    case 'map':
      return call('map')
    case 'some':
      return call('contains', 'where: ')
    case 'every':
      return call('allSatisfy')
    case 'findIndex':
      return isCounted
        ? `${call('first', 'where: ')}?.offset ?? -1`
        : `${call('firstIndex', 'where: ')} ?? -1`
  }
}

function fold(node: ir.Fold, site: Site): string {
  const names = [node.total, node.item].map((name) => local(name, site))
  const inside = before(binding(site, [node.total, node.item]), false)
  const closure = `{ ${names.join(', ')} in ${expression(node.body, inside)} }`
  const start = `${primary(node.of, site)}.reduce(${expression(node.initial, before(site, false))}`
  return site.beforeBrace ? `${start}, ${closure})` : `${start}) ${closure}`
}

/** Swift's `==` on two objects is not there to use: they are told apart by `===`. */
function search(node: ir.Search, site: Site): string {
  const of = primary(node.of, site)
  const value = expression(node.value, before(site, false))
  const element = node.of.type.kind === 'array' ? node.of.type.element : node.value.type
  const where = (method: string) => {
    const closure = `{ $0 === ${value} }`
    return site.beforeBrace ? `${of}.${method}(where: ${closure})` : `${of}.${method} ${closure}`
  }
  if (node.method === 'indexOf') {
    const found = element.kind === 'object' ? where('firstIndex') : `${of}.firstIndex(of: ${value})`
    return `${found} ?? -1`
  }
  if (element.kind === 'double') {
    refuse(
      site,
      'unsupported-search',
      'includes on numbers that may have a fraction is not supported yet: it finds NaN, which no comparison does',
    )
  }
  return element.kind === 'object' ? where('contains') : `${of}.contains(${value})`
}

/** Whether an expression ends in `?? -1`, which binds less than any operator it could meet. */
function isCoalesced(node: ir.Expression): boolean {
  return (
    (node.kind === 'traverse' && node.method === 'findIndex') ||
    (node.kind === 'search' && node.method === 'indexOf')
  )
}

/** An expression that a member or a prefix operator applies to as a whole. */
export function primary(node: ir.Expression, site: Site): string {
  const text = expression(node, site)
  return isPrimary(node) ? text : `(${text})`
}

function isPrimary(node: ir.Expression): boolean {
  switch (node.kind) {
    case 'clockPart':
    case 'freshIdentity':
      return true
    case 'literal':
      return typeof node.value !== 'number' || node.value >= 0
    case 'join':
    case 'textEdit':
    case 'formatted':
    case 'nothing':
    case 'coalesce':
    case 'unwrap':
    case 'present':
      return true
    case 'invoke':
      return !node.awaited
    case 'jsonEntries':
    case 'json':
    case 'fetch':
      return false
    case 'member':
      return !node.optional
    case 'state':
    case 'computed':
    case 'prop':
    case 'local':
    case 'array':
    case 'subscript':
    case 'sequence':
    case 'object':
    case 'length':
    case 'interpolation':
    case 'convert':
    case 'rewrite':
    case 'parse':
    case 'fixed':
    case 'isNaN':
    case 'abs':
    case 'match':
    case 'round':
    case 'fold':
    case 'find':
    case 'slice':
    case 'split':
    case 'extremum':
    case 'sorted':
    case 'makeDate':
    case 'datePart':
    case 'dateText':
    case 'dateWith':
    case 'translate':
    case 'record':
    case 'lookup':
    case 'hasKey':
    case 'recordPart':
    case 'at':
      return true
    case 'concat':
      return node.parts.length === 1
    case 'traverse':
    case 'search':
      return !isCoalesced(node)
    case 'arithmetic':
    case 'negation':
    case 'comparison':
    case 'logical':
    case 'not':
    case 'conditional':
      return false
  }
}

function isInfix(node: ir.Expression): node is Infix {
  return node.kind === 'arithmetic' || node.kind === 'comparison' || node.kind === 'logical'
}

/** Swift's comparisons do not chain, so one inside another is always in parentheses. */
function infix(node: Infix, site: Site): string {
  const own = PRECEDENCE[node.operator]
  const operand = (child: ir.Expression, isRight: boolean) => {
    if (!isInfix(child)) {
      const groups = child.kind === 'conditional' || isCoalesced(child)
      return groups ? primary(child, site) : expression(child, site)
    }
    const theirs = PRECEDENCE[child.operator]
    const groups = theirs < own || (theirs === own && (isRight || node.kind === 'comparison'))
    return groups ? primary(child, site) : expression(child, site)
  }
  return `${operand(node.left, false)} ${spelled(node)} ${operand(node.right, true)}`
}

/** Two objects are equal when they are one object, which Swift asks with `===`. */
function spelled(node: Infix): string {
  const isIdentity = node.kind === 'comparison' && node.left.type.kind === 'object'
  return isIdentity ? `${node.operator}=` : node.operator
}

function converted(value: string, type: ir.Type): string {
  if (type.kind === 'array') return `${value}.map { ${converted('$0', type.element)} }`
  return `${typeName(type)}(${value})`
}

function interpolated(part: ir.Expression, site: Site): string {
  if (part.kind === 'literal' && typeof part.value === 'string') return escaped(part.value)
  if (part.type.kind === 'double') {
    site.needs.add('text')
    return `\\(${primary(part, site)}.text)`
  }
  if (part.type.kind === 'array') {
    refuse(site, 'unsupported-array-text', 'An array cannot be turned into text yet')
  } else if (part.type.kind === 'object') {
    refuse(site, 'unsupported-object-text', 'An object cannot be turned into text yet')
  } else if (part.type.kind === 'optional') {
    refuse(
      site,
      'unsupported-optional-text',
      "A value that may be missing is shown with ?? and the text for when it is, as in name ?? ''",
    )
  }
  return `\\(${expression(part, site)})`
}

/** The request of a `fetchJson`, as `MvFetch` takes it. */
export function fetched(node: Omit<ir.Fetch, 'kind' | 'type'>, site: Site): string {
  const body = node.body
    ? `try Foundation.JSONEncoder().encode(${expression(node.body, site)})`
    : 'nil'
  const query = node.query ? expression(node.query, site) : 'nil'
  const headers = node.headers ? `, headers: ${primary(node.headers, site)}.entries` : ''
  const files = node.files ? `, files: ${primary(node.files, site)}.entries` : ''
  const offline = node.offline ? ', offline: true' : ''
  return `method: "${node.method}", url: ${expression(node.url, site)}, query: ${query}, body: ${body}${headers}${files}${offline}`
}
