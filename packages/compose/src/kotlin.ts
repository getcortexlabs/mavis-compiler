import { http } from './http.js'
import { codec } from './storage.js'
import * as ir from '@getcortexlabs/mavis-compiler-ir'

export interface Context {
  assets?: ir.BundledAssets
  component: ir.Component
  helpers: Set<Helper>
  diagnostics: ir.Diagnostic[]
  span: ir.Span
  builders?: ReadonlySet<ir.Statement>
  owner: string
  /** What the module shows or calls that is written in Kotlin by hand. */
  natives?: ReadonlyMap<string, ir.Native>
  /** The values of a file that are made once, by what they are written as. */
  constants?: Map<string, string>
  /**
   * The async functions that are awaited, or give a result, which are written as suspending
   * functions. The others launch a coroutine of their own when they are called.
   */
  awaitable?: ReadonlySet<string>
}
export type Helper =
  | 'text'
  | 'parse'
  | 'fixed'
  | 'trim'
  | 'round'
  | 'splice'
  | 'index'
  | 'collections'
  | 'limitedText'
  | 'refresh'
  | 'lists'
  | 'strings'
  | 'dates'
  | 'log'
  | 'i18n'
  | 'timers'
  | 'motion'
  | 'listItems'

export function reject(ctx: Context, code: string, message: string): void {
  ctx.diagnostics.push({ code, message, span: ctx.span })
}

const keywords = new Set(
  'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(
    ' ',
  ),
)
export function name(value: string): string {
  return /^[A-Za-z_]\w*$/.test(value) && !/^_+$/.test(value) && !keywords.has(value)
    ? value
    : '`' + value + '`'
}

export function quote(value: string): string {
  return JSON.stringify(value)
    .replaceAll('$', '\\$')
    .replaceAll('\\f', '\\u000c')
    .replace(/[\uE000-\uF8FF]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g, (glyph) =>
      [...Array(glyph.length).keys()]
        .map((at) => `\\u${glyph.charCodeAt(at).toString(16).toUpperCase().padStart(4, '0')}`)
        .join(''),
    )
}

export function type(t: ir.Type, ctx: Context): string {
  switch (t.kind) {
    case 'integer':
      return 'Long'
    case 'double':
      return 'Double'
    case 'boolean':
      return 'Boolean'
    case 'string':
      return 'String'
    case 'array':
      return `List<${type(t.element, ctx)}>`
    case 'object':
      return name(
        ctx.component.models.some((m) => m.name === t.name)
          ? `${ctx.component.name}_${t.name}`
          : t.name,
      )
    case 'optional':
      return `${type(t.of, ctx)}?`
    case 'map':
      return `Map<String, ${type(t.value, ctx)}>`
    case 'json':
      return 'MvJSON'
    case 'date':
      ctx.helpers.add('dates')
      return 'MvDate'
  }
}

/** What a composable calls to change a value that it is given, as in `onValueChange`. */
export const changeName = (prop: string) =>
  'on' + prop.charAt(0).toUpperCase() + prop.slice(1) + 'Change'

/** Gives a place a value: a bound prop hands it to whoever holds it. */
export function assigned(target: ir.Place, value: string, ctx: Context): string {
  if (target.kind !== 'prop') return `${expr(target, ctx)} = ${value}`
  return `${ctx.owner}.${name(changeName(target.name))}(${value})`
}

export const eventName = (event: string) =>
  'on' +
  event
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')

function needed(ctx: Context, kind: Helper, call: string): string {
  ctx.helpers.add(kind)
  return call
}

export function expr(e: ir.Expression, ctx: Context): string {
  const read = (value: ir.Expression) => expr(value, ctx)
  const double = (v: ir.Expression) =>
    v.type.kind === 'integer' ? `${read(v)}.toDouble()` : read(v)
  switch (e.kind) {
    case 'jsonEntries': {
      const locals = e.locals.map((v) => `val ${name(v.name)} = ${read(v.value)}`)
      const body = [...locals, read(e.predicate)].join('\n')
      return `${read(e.of)}.record(${codec(e.type.value, ctx)}, ${e.limit ?? 'null'}) { ${name(e.key)}, ${name(e.item)} ->\n${body}\n}`
    }
    case 'json': {
      if (e.operation === 'encodeModel')
        return `(MvJSON.encode(${read(e.of)}, ${codec(e.of.type, ctx)}) ?: "")`
      if (e.operation === 'whole') return `(${double(e.of)} % 1.0 == 0.0)`
      if (e.operation === 'finiteNumber') return `(${double(e.of)}).isFinite()`
      if (e.operation === 'parse') return `MvJSON.parse(${read(e.of)})`
      if (e.operation === 'field') return `${read(e.of)}.field(${quote(e.field!)})`
      return `${read(e.of)}.${e.operation}`
    }
    case 'fetch':
      return `mvDecode(mvFetch(${fetched(e, ctx)})) { ${codec(e.type, ctx)}.decode(it, true) }`
    case 'clockPart': {
      const field = {
        year: 'YEAR',
        month: 'MONTH',
        day: 'DAY_OF_MONTH',
        hour: 'HOUR_OF_DAY',
        minute: 'MINUTE',
      }[e.part]
      return `java.util.GregorianCalendar().get(java.util.Calendar.${field}).toLong()`
    }
    case 'freshIdentity':
      return 'java.util.UUID.randomUUID().toString()'
    case 'literal': {
      if (typeof e.value === 'string') return quote(e.value)
      if (typeof e.value === 'boolean') return String(e.value)
      if (e.type.kind === 'integer') {
        if (!Number.isSafeInteger(e.value))
          reject(
            ctx,
            'unsupported-number',
            'This integer literal exceeds the exact JavaScript integer range',
          )
        return `${e.value}L`
      }
      return /^[+-]?\d+$/.test(String(e.value)) ? `${e.value}.0` : String(e.value)
    }
    case 'state':
    case 'computed':
      if (e.store) return `${e.store}.${name(e.name)}`
      return `${ctx.owner}.${name(e.name)}`
    case 'prop':
      return `${ctx.owner}.${name(e.name)}`
    case 'local':
      return name(e.name)
    case 'member':
      return `${read(e.of)}${e.optional ? '?.' : '.'}${name(e.name)}`
    case 'nothing':
      return 'null'
    case 'coalesce':
      if (e.empty)
        return `(${read(e.value)}${e.value.type.kind === 'optional' ? '?' : ''}.takeIf { it.isNotEmpty() } ?: ${read(e.fallback)})`
      return `(${read(e.value)} ?: ${read(e.fallback)})`
    case 'unwrap':
      return `${read(e.value)}!!`
    case 'present':
      if (e.truthy) {
        const t = e.value.type.kind === 'optional' ? e.value.type.of : e.value.type
        const v = read(e.value)
        if (t.kind === 'string') return `(!${v}.isNullOrEmpty())`
        if (t.kind === 'integer')
          return e.value.type.kind === 'optional' ? `((${v} ?: 0L) != 0L)` : `(${v} != 0L)`
        return `((${v})${e.value.type.kind === 'optional' ? '?' : ''}.let { it != 0.0 && !it.isNaN() } == true)`
      }
      return `(${read(e.value)} != null)`
    case 'invoke':
      return `${e.native ? '' : `${ctx.owner}.`}${name(e.function)}(${e.arguments.map(read).join(', ')})`
    case 'subscript':
      if (e.fallback)
        return needed(
          ctx,
          'collections',
          `(${read(e.of)}.mvAt(${double(e.index)}) ?: ${read(e.fallback)})`,
        )
      // Preserve out-of-bounds failures for Dart's 64-bit indices on every Android API.
      return `${read(e.of)}[(${read(e.index)}).coerceIn(-1L, Int.MAX_VALUE.toLong()).toInt()]`
    case 'arithmetic':
      if (e.operator === 'modulo')
        return needed(ctx, 'collections', `mvModulo(${read(e.left)}, ${read(e.right)})`)
      return `(${read(e.left)} ${e.operator} ${read(e.right)})`
    case 'logical':
    case 'comparison': {
      const op =
        e.kind === 'comparison' && e.left.type.kind === 'object' ? e.operator + '=' : e.operator
      return `(${read(e.left)} ${op} ${read(e.right)})`
    }
    case 'negation':
      return `(-${read(e.operand)})`
    case 'not':
      return `(!${read(e.operand)})`
    case 'conditional':
      return `(if (${read(e.condition)}) ${read(e.then)} else ${read(e.else)})`
    case 'array':
      return `listOf<${type(e.type.element, ctx)}>(${e.elements.map(read).join(', ')})`
    case 'concat':
      return `(${e.parts.map(read).join(' + ')})${e.distinct ? '.distinct()' : ''}`
    case 'object':
      return `${type(e.type, ctx)}(${e.fields.map((f) => `${name(f.name)} = ${read(f.value)}`).join(', ')})`
    case 'sequence':
      if (e.count.type.kind !== 'integer')
        reject(ctx, 'unsupported-count', 'Only whole numbers can say how many times to repeat')
      return `(1L..${read(e.count)}).toList()`
    case 'length':
      return `${read(e.of)}.${e.of.type.kind === 'string' ? 'length' : 'size'}.toLong()`
    case 'interpolation': {
      const parts = e.parts.map((p) => {
        if (p.type.kind === 'object' || p.type.kind === 'array')
          reject(ctx, 'unsupported-text', 'Only primitive values can be displayed as text')
        if (p.type.kind === 'optional')
          reject(
            ctx,
            'unsupported-optional-text',
            "A value that may be missing is shown with ?? and the text for when it is, as in name ?? ''",
          )
        if (p.type.kind === 'string') return read(p)
        if (p.type.kind === 'double') return needed(ctx, 'text', `mvText(${read(p)})`)
        return `${read(p)}.toString()`
      })
      return parts.length ? `(${parts.join(' + ')})` : '""'
    }
    case 'convert': {
      const convert = (v: string, t: ir.Type): string =>
        t.kind === 'array' ? `${v}.map { ${convert('it', t.element)} }` : `${v}.to${type(t, ctx)}()`
      return convert(read(e.value), e.type)
    }
    case 'fold':
      return `${read(e.of)}.fold(${read(e.initial)}) { ${name(e.total)}, ${name(e.item)} -> ${read(e.body)} }`
    case 'traverse': {
      const method = {
        indexBy: 'associateBy',
        compactMap: 'mapNotNull',
        filter: 'filter',
        map: 'map',
        some: 'any',
        every: 'all',
        findIndex: 'indexOfFirst',
      }[e.method]
      const indexed = e.index !== undefined
      const items = indexed ? `${read(e.of)}.withIndex()` : read(e.of)
      const params = indexed
        ? `(__mvIndex, ${name(e.item)}) -> val ${name(e.index!)} = __mvIndex.toLong(); `
        : `${name(e.item)} -> `
      const call = `${items}.${method} { ${params}${read(e.body)} }`
      return e.method === 'findIndex'
        ? call + '.toLong()'
        : indexed && e.method === 'filter'
          ? call + '.map { it.value }'
          : call
    }
    case 'search': {
      if (e.method === 'includes') {
        if (e.value.type.kind !== 'double') return `${read(e.of)}.contains(${read(e.value)})`
        return needed(
          ctx,
          'index',
          `(${read(e.of)}.mvIndexOf(${read(e.value)}) { a, b -> a == b || (a.isNaN() && b.isNaN()) } >= 0L)`,
        )
      }
      return needed(ctx, 'index', `${read(e.of)}.mvIndexOf(${read(e.value)}) { a, b -> a == b }`)
    }
    case 'rewrite': {
      if (e.method === 'searchFold')
        return `java.text.Normalizer.normalize(${read(e.of)}, java.text.Normalizer.Form.NFD).filterNot { it.code in 0x300..0x36f }.lowercase()`
      if (e.method === 'groupThousands')
        return `${read(e.of)}.replace(Regex("""\\B(?=(\\d{3})+(?!\\d))"""), ".")`
      if (e.method === 'trim') return needed(ctx, 'trim', `mvTrim(${read(e.of)})`)
      if (e.method === 'encodeURIComponent')
        return needed(ctx, 'strings', `mvUriComponent(${read(e.of)})`)
      return `${read(e.of)}.${e.method === 'toUpperCase' ? 'uppercase' : 'lowercase'}()`
    }
    case 'match':
      return `${read(e.of)}.${e.method === 'includes' ? 'contains' : e.method}(${read(e.value)})`
    case 'parse':
      if (e.as === 'float') return needed(ctx, 'parse', `mvParseFloat(${read(e.text)})`)
      if (e.as) {
        return needed(ctx, 'parse', `mvParseInt(${read(e.text)}, ${e.as === 'integer'})`)
      }
      return needed(ctx, 'parse', `mvNumber(${read(e.text)})`)
    case 'join': {
      const element = e.of.type.kind === 'array' ? e.of.type.element : e.of.type
      const written = (value: string, t: ir.Type): string | undefined => {
        if (t.kind === 'string') return value
        if (t.kind === 'double') return needed(ctx, 'text', `mvText(${value})`)
        if (t.kind === 'integer' || t.kind === 'boolean') return `${value}.toString()`
        if (t.kind !== 'optional') return undefined
        const present = written('it', t.of)
        return present && `(${value}?.let { ${present} } ?: "")`
      }
      const each = written('it', element)
      if (each === undefined) {
        reject(ctx, 'unsupported-join', 'join writes strings, numbers and booleans, for now')
        return '""'
      }
      const transform = each === 'it' ? '' : ` { ${each} }`
      return `${read(e.of)}.joinToString(${read(e.separator)})${transform}`
    }
    case 'textEdit': {
      const [first, second] = e.arguments
      if (e.method === 'replace' || e.method === 'replaceAll') {
        const all = e.method === 'replaceAll'
        return needed(
          ctx,
          'strings',
          `mvReplace(${read(e.of)}, ${read(first)}, ${read(second)}, ${all})`,
        )
      }
      const atStart = e.method === 'padStart'
      return needed(
        ctx,
        'strings',
        `mvPad(${read(e.of)}, ${double(first)}, ${read(second)}, ${atStart})`,
      )
    }
    case 'formatted': {
      const digits = e.fractionDigits
        ? `intArrayOf(${e.fractionDigits.minimum}, ${e.fractionDigits.maximum})`
        : 'null'
      const locale = e.locale ? quote(e.locale) : 'null'
      const currency = e.currency ? quote(e.currency) : 'null'
      return needed(
        ctx,
        'strings',
        `mvFormat(${double(e.value)}, ${locale}, ${quote(e.style)}, ${currency}, ${digits})`,
      )
    }
    case 'fixed':
      return needed(ctx, 'fixed', `mvFixed(${double(e.value)}, ${e.digits})`)
    case 'isNaN':
      return `${double(e.operand)}.isNaN()`
    case 'abs':
      return `kotlin.math.abs(${read(e.operand)})`
    case 'round': {
      if (e.operand.type.kind === 'integer') return read(e.operand)
      if (e.method === 'round') return needed(ctx, 'round', `mvRound(${read(e.operand)})`)
      return `kotlin.math.${e.method === 'trunc' ? 'truncate' : e.method}(${read(e.operand)})`
    }
    case 'find': {
      const indexed = e.index !== undefined
      const params = indexed
        ? `(__mvIndex, ${name(e.item)}) -> val ${name(e.index!)} = __mvIndex.toLong(); `
        : `${name(e.item)} -> `
      const lambda = `{ ${params}${read(e.body)} }`
      if (e.routePattern && e.body.kind === 'comparison')
        return `routeFind(${read(e.of)}, ${quote(e.routePattern)}, ${read(e.body.right)}, ${lambda})`
      const last = e.method === 'findLast'
      const found = indexed
        ? `${read(e.of)}.withIndex()${last ? '.reversed()' : ''}.firstOrNull ${lambda}?.value`
        : `${read(e.of)}.${last ? 'lastOrNull' : 'firstOrNull'} ${lambda}`
      return e.fallback ? `(${found} ?: ${read(e.fallback)})` : `(${found})`
    }
    case 'slice': {
      if (e.prefixLimit !== undefined)
        return needed(ctx, 'limitedText', `${read(e.of)}.mvPrefix(${e.prefixLimit})`)
      if (e.checked) {
        const positions = [e.start, ...(e.end ? [e.end] : [])].map(read)
        return needed(ctx, 'collections', `${read(e.of)}.mvSubstring(${positions.join(', ')})`)
      }
      const positions = [e.start, ...(e.end ? [e.end] : [])].map(double)
      return needed(ctx, 'collections', `${read(e.of)}.mvSlice(${positions.join(', ')})`)
    }
    case 'split':
      if (e.separator === '')
        reject(ctx, 'unsupported-split', 'An empty separator cuts a string into UTF-16 code units')
      return `${read(e.of)}.split(${quote(e.separator)})`
    case 'extremum':
      return `kotlin.comparisons.${e.method}Of(${e.operands.map(read).join(', ')})`
    case 'sorted':
      return needed(ctx, 'collections', `${read(e.of)}.mvSorted ${comparator(e.compare, ctx)}`)
    case 'makeDate':
      ctx.helpers.add('dates')
      return madeDate(e, ctx)
    case 'datePart':
      if (e.part === 'time') return `${read(e.of)}.time`
      return `${read(e.of)}.part(MvDate.Part.${e.part.toUpperCase()}${e.utc ? ', true' : ''})`
    case 'translate': {
      const values = e.values.length
        ? `, mapOf(${e.values.map(({ name, value }) => `${quote(name)} to ${read(value)}`).join(', ')})`
        : ''
      const count = e.count
        ? `, count = ${e.count.type.kind === 'integer' ? read(e.count) : `${read(e.count)}.toLong()`}`
        : ''
      return needed(ctx, 'i18n', `MvI18n.t(${quote(e.key)}${values}${count})`)
    }
    case 'dateText': {
      const { format } = e
      if (format.kind === 'iso') return `${read(e.of)}.iso`
      if (format.kind === 'iso8601') return `${read(e.of)}.iso8601(${format.utc})`
      const styles = ['full', 'long', 'medium', 'short']
      const options = [
        format.locale !== undefined && `locale = ${quote(format.locale)}`,
        format.skeleton !== undefined && `skeleton = ${quote(format.skeleton)}`,
        format.dateStyle && `dateStyle = ${styles.indexOf(format.dateStyle)}`,
        format.timeStyle && `timeStyle = ${styles.indexOf(format.timeStyle)}`,
        format.timeZone !== undefined && `timeZone = ${quote(format.timeZone)}`,
      ].filter(Boolean)
      return `${read(e.of)}.text(${options.join(', ')})`
    }
    case 'dateWith':
      return `${read(e.of)}.with(MvDate.Part.${e.part.toUpperCase()}, ${double(e.value)}${e.utc ? ', true' : ''})`
    case 'record':
      return record(e, ctx)
    case 'lookup':
      return `${read(e.of)}[${read(e.key)}]`
    case 'hasKey':
      return `${read(e.of)}.containsKey(${read(e.key)})`
    case 'recordPart':
      return `${read(e.of)}.${e.part}.toList()`
    case 'at':
      return needed(ctx, 'collections', `${read(e.of)}.mvElementAt(${double(e.index)})`)
  }
}

function madeDate({ from }: ir.MakeDate, ctx: Context): string {
  const read = (value: ir.Expression) => expr(value, ctx)
  const double = (v: ir.Expression) =>
    v.type.kind === 'integer' ? `${read(v)}.toDouble()` : read(v)
  switch (from.kind) {
    case 'now':
      return 'MvDate.now()'
    case 'time':
      return `MvDate(${double(from.time)})`
    case 'text':
      return from.dart ? `MvDate.tryParse(${read(from.text)})` : `MvDate.parse(${read(from.text)})`
    case 'parts':
      return `MvDate.parts(listOf(${from.parts.map(double).join(', ')}), ${from.utc}${from.exactYear ? ', true' : ''})`
  }
}

/** A record written out: a map that keeps its keys in order, as `mapOf` and `+` do. */
function record(e: ir.RecordLiteral, ctx: Context): string {
  const read = (value: ir.Expression) => expr(value, ctx)
  const [source, pair] = e.entries
  if (e.refreshLimit && source && 'spread' in source && pair && 'key' in pair)
    return needed(
      ctx,
      'refresh',
      `${read(source.spread)}.mvRefresh(${read(pair.key)}, ${read(pair.value)}, ${e.refreshLimit})`,
    )
  const made = `mapOf<String, ${type(e.type.value, ctx)}>`
  const parts: string[] = []
  let pairs: string[] = []
  const close = () => {
    if (pairs.length) parts.push(`${made}(${pairs.join(', ')})`)
    pairs = []
  }
  for (const entry of e.entries) {
    if ('spread' in entry) {
      close()
      parts.push(read(entry.spread))
    } else pairs.push(`${read(entry.key)} to ${read(entry.value)}`)
  }
  close()
  if (!parts.length) return `${made}()`
  return parts.length === 1 ? parts[0]! : `(${parts.join(' + ')})`
}

/** Whether the first of two elements goes after the second; strings by their UTF-16 code units. */
function comparator(compare: ir.Comparator | undefined, ctx: Context): string {
  if (!compare) return '{ __mvFirst, __mvSecond -> __mvSecond < __mvFirst }'
  const zero = compare.body.type.kind === 'integer' ? '0L' : '0.0'
  const names = `${name(compare.first)}, ${name(compare.second)}`
  return `{ ${names} -> ${expr(compare.body, ctx)} > ${zero} }`
}

/** A fresh list that is only appended to before its final return never escapes while mutable. */
export function listBuilders(body: ir.Statement[]): Set<ir.Statement> {
  const builders = new Set<ir.Statement>()
  const last = body.at(-1)
  if (
    last?.kind !== 'return' ||
    last.value?.kind !== 'local' ||
    !body.some((s) => s.kind === 'loop' || s.kind === 'iterate')
  )
    return builders
  const name = last.value.name
  const seed = body.find((s) => s.kind === 'let' && s.name === name)
  if (
    seed?.kind !== 'let' ||
    seed.value.kind !== 'array' ||
    seed.value.elements.length ||
    seed.type.kind !== 'array'
  )
    return builders
  const allowed = new Set<ir.Expression>([last.value])
  let safe = true
  ir.visitStatements(body, {
    statement(s) {
      if (s.kind === 'let' && s !== seed && s.name === name) safe = false
      if (s.kind === 'append' && s.target.kind === 'local' && s.target.name === name) {
        allowed.add(s.target)
        builders.add(s)
      }
    },
    expression(e) {
      if (e.kind === 'local' && e.name === name && !allowed.has(e)) safe = false
    },
  })
  if (safe) builders.add(seed)
  else builders.clear()
  return builders
}

/** Where a component keeps a state that a motion moves. */
export function motionName(state: string): string {
  return name(`__mvMotion_${state}`)
}

function motionOf(target: ir.StateReference, ctx: Context): string {
  return `${ctx.owner}.${motionName(target.name)}`
}

/** A number written so that Kotlin reads it as one that may have a fraction. */
function decimal(value: number): string {
  const written = String(value)
  return /[.e]/.test(written) ? written : `${written}.0`
}

function fraction(value: ir.Expression, ctx: Context): string {
  if (value.kind === 'literal' && typeof value.value === 'number') return decimal(value.value)
  const written = expr(value, ctx)
  return ir.present(value.type).kind === 'integer' ? `(${written}).toDouble()` : written
}

function curve(node: ir.Curve, ctx: Context): string {
  if (node.kind === 'spring') {
    const { stiffness, damping, mass, velocity = 0, clamped = false } = node
    return `MvSpring(${[stiffness, damping, mass, velocity].map(decimal).join(', ')}, ${clamped})`
  }
  const { shape, side } = node.easing
  const values =
    shape.kind === 'power'
      ? [shape.exponent]
      : shape.kind === 'back'
        ? [shape.overshoot]
        : shape.kind === 'elastic'
          ? [shape.bounciness]
          : shape.kind === 'bezier'
            ? [shape.x1, shape.y1, shape.x2, shape.y2]
            : []
  const drawn = `MvEasing.${shape.kind}${values.length ? `(${values.map(decimal).join(', ')})` : ''}`
  const eased = side === 'in' ? drawn : `MvEasing.${side}(${drawn})`
  return `MvTween(${fraction(node.duration, ctx)}, ${eased})`
}

export function statements(nodes: ir.Statement[], out: ir.Writer, ctx: Context, label = ''): void {
  for (const node of nodes) {
    const here = { ...ctx, span: node.span }
    const read = (e: ir.Expression) => expr(e, here)
    switch (node.kind) {
      case 'let':
        if (ctx.builders?.has(node) && node.type.kind === 'array') {
          out.line(`val ${name(node.name)} = mutableListOf<${type(node.type.element, ctx)}>()`)
          break
        }
        out.line(
          `${node.mutable ? 'var' : 'val'} ${name(node.name)}: ${type(node.type, ctx)} = ${read(node.value)}`,
        )
        break
      case 'assign':
        if (node.target.kind !== 'prop') {
          out.line(`${read(node.target)} ${node.operator} ${read(node.value)}`)
        } else if (node.operator === '=') {
          out.line(assigned(node.target, read(node.value), here))
        } else {
          const operator = node.operator.slice(0, -1)
          out.line(
            assigned(node.target, `${read(node.target)} ${operator} ${read(node.value)}`, here),
          )
        }
        break
      case 'append':
        if (!ctx.builders?.has(node)) ctx.helpers.add('lists')
        out.line(
          ctx.builders?.has(node)
            ? `${read(node.target)}.add(${read(node.value)})`
            : `${read(node.target)} = ${read(node.target)}.mvAppend(${read(node.value)})`,
        )
        break
      case 'put':
        out.line(
          assigned(
            node.target,
            `${read(node.target)} + (${read(node.key)} to ${read(node.value)})`,
            here,
          ),
        )
        break
      case 'delete':
        out.line(assigned(node.target, `${read(node.target)} - ${read(node.key)}`, here))
        break
      case 'together': {
        const { line, column } = node.span.start
        const task = (position: number) => `mvTask${line}_${column}_${position}`
        node.tasks.forEach((work, position) => {
          if (work.kind === 'let')
            out.line(`var ${task(position)}: ${type(work.type, ctx)}? = null`)
        })
        out.block('kotlinx.coroutines.coroutineScope {', () =>
          node.tasks.forEach((work, position) =>
            out.block('launch {', () => {
              if (work.kind === 'let') out.line(`${task(position)} = ${read(work.value)}`)
              else statements([work], out, here, label)
            }),
          ),
        )
        node.tasks.forEach((work, position) => {
          if (work.kind !== 'let') return
          const declared = `${work.mutable ? 'var' : 'val'} ${name(work.name)}: ${type(work.type, ctx)}`
          out.line(`${declared} = ${task(position)} as ${type(work.type, ctx)}`)
        })
        break
      }
      case 'remove':
        if (node.start.type.kind !== 'integer' || node.count.type.kind !== 'integer')
          reject(here, 'unsupported-position', 'Array positions and counts must be whole numbers')
        ctx.helpers.add('splice')
        out.line(
          `${read(node.target)} = ${read(node.target)}.mvRemove(${read(node.start)}, ${read(node.count)})`,
        )
        break
      case 'sort':
        ctx.helpers.add('collections')
        out.line(
          `${read(node.target)} = ${read(node.target)}.mvSorted ${comparator(node.compare, here)}`,
        )
        break
      case 'iterate': {
        const item = name(node.item)
        const index = node.index
        if (index === undefined) {
          out.block(`for (${item} in ${read(node.of)}) {`, () =>
            statements(node.body, out, here, label),
          )
          break
        }
        out.block(`for ((__mvIndex, ${item}) in ${read(node.of)}.withIndex()) {`, () => {
          out.line(`val ${name(index)} = __mvIndex.toLong()`)
          statements(node.body, out, here, label)
        })
        break
      }
      case 'http':
        http(node, out, here)
        break
      case 'emit':
        out.line(
          `${ctx.owner}.${name(eventName(node.event))}(${node.arguments.map(read).join(', ')})`,
        )
        break
      case 'call': {
        const call = `${node.native ? '' : `${ctx.owner}.`}${name(node.function)}(${node.arguments.map(read).join(', ')})`
        const launched = !node.native && !node.awaited && ctx.awaitable?.has(node.function)
        out.line(launched ? `${ctx.owner}.__mvLaunch { ${call} }` : call)
        break
      }
      case 'try':
        out.line('try {')
        out.indent(() => statements(node.body, out, here, label))
        if (node.recover) {
          const { error, body } = node.recover
          out.line('} catch (__mvError: kotlin.coroutines.cancellation.CancellationException) {')
          out.indent(() => out.line('throw __mvError'))
          out.line('} catch (__mvError: Exception) {')
          out.indent(() => {
            if (error !== undefined)
              out.line(`val ${name(error)} = __mvError.message ?: __mvError.toString()`)
            statements(body, out, here, label)
          })
        }
        if (node.always) {
          const always = node.always
          out.line('} finally {')
          out.indent(() => statements(always, out, here, label))
        }
        out.line('}')
        break
      case 'startTimer': {
        ctx.helpers.add('timers')
        ctx.helpers.add('log')
        const delay =
          node.delay.type.kind === 'integer' ? `${read(node.delay)}.toDouble()` : read(node.delay)
        const start = `MvTimers.start(${ctx.owner}.__mvScope, ${delay}, ${node.repeats}) mvTimer@{`
        const id = node.id
        const fraction = id && ir.present(id.type).kind === 'double'
        if (!id) out.line(start)
        else if (id.kind === 'prop') out.line(assigned(id, start, here))
        else out.line(`${read(id)} = ${start}`)
        out.indent(() => statements(node.body, out, here, 'mvTimer'))
        out.line(fraction ? '}.toDouble()' : '}')
        break
      }
      case 'stopTimer':
        ctx.helpers.add('timers')
        out.line(`MvTimers.stop(${read(node.id)})`)
        break
      case 'sleep':
        if (node.moving) {
          ctx.helpers.add('motion')
          const moved = ir.movedStates(ctx.component)
          const heeded = node.moving.filter((each) => moved.has(each.name))
          out.line(
            `MvMotion.wait(${[fraction(node.delay, here), ...heeded.map((each) => motionOf(each, ctx))].join(', ')})`,
          )
          break
        }
        ctx.helpers.add('timers')
        out.line(
          `MvTimers.sleep(${node.delay.type.kind === 'integer' ? `${read(node.delay)}.toDouble()` : read(node.delay)})`,
        )
        break
      case 'motion': {
        ctx.helpers.add('motion')
        out.line(`MvMotion.run(`)
        out.indent(() => {
          out.line(`${ctx.owner}.__mvScope,`)
          out.line('work = {')
          out.indent(() => statements(node.body, out, here))
          out.line('},')
          const { ended } = node
          if (!ended) return
          out.line(`ended = mvEnded@{ ${ended.finished ? name(ended.finished) : '_'} ->`)
          out.indent(() => statements(ended.body, out, here, 'mvEnded'))
          out.line('},')
        })
        out.line(')')
        break
      }
      case 'animate':
        ctx.helpers.add('motion')
        out.line(
          `${motionOf(node.target, ctx)}.move(${fraction(node.to, here)}, ${curve(node.curve, here)})`,
        )
        break
      case 'atOnce':
        ctx.helpers.add('motion')
        out.line('MvMotion.atOnce(')
        out.indent(() => {
          for (const body of node.bodies) {
            out.line('{')
            out.indent(() => statements(body, out, here))
            out.line('},')
          }
        })
        out.line(')')
        break
      case 'still': {
        const moved = ir.movedStates(ctx.component)
        for (const target of node.targets)
          if (moved.has(target.name)) out.line(`${motionOf(target, ctx)}.still()`)
        break
      }
      case 'log':
        out.line(
          needed(
            here,
            'log',
            `MvLog.${node.level}(${quote(node.category)}, ${read(node.message)})`,
          ),
        )
        break
      case 'throw':
        out.line(`throw Exception(${read(node.message)})`)
        break
      case 'send':
        out.line(`mvFetch(${fetched(node, here)})`)
        break
      case 'return':
        out.line(`return${label ? '@' + label : ''}${node.value ? ' ' + read(node.value) : ''}`)
        break
      case 'while':
        if (node.after) {
          out.block('do {', () => statements(node.body, out, here, label))
          out.line(`while (${read(node.condition)})`)
        } else {
          out.block(`while (${read(node.condition)}) {`, () =>
            statements(node.body, out, here, label),
          )
        }
        break
      case 'jump':
        out.line(node.to)
        break
      case 'loop':
        if (ir.continues(node.body)) {
          out.block('run {', () => {
            statements([node.variable], out, here, label)
            out.line('var __mvStepped = false')
            out.block('while (true) {', () => {
              out.block('if (__mvStepped) {', () => statements([node.step], out, here, label))
              out.line('__mvStepped = true')
              out.line(`if (!(${read(node.condition)})) break`)
              statements(node.body, out, here, label)
            })
          })
          break
        }
        out.block('run {', () => {
          statements([node.variable], out, here, label)
          out.block(`while (${read(node.condition)}) {`, () => {
            if (ir.loopBodyShadowsStep(node))
              out.block('run {', () => statements(node.body, out, here, label))
            else statements(node.body, out, here, label)
            statements([node.step], out, here, label)
          })
        })
        break
      case 'if':
        out.block(`if (${read(node.condition)}) {`, () => statements(node.then, out, here, label))
        if (node.else.length) out.block('else {', () => statements(node.else, out, here, label))
        break
    }
  }
}

/** The request of a `fetchJson`, as `mvFetch` takes it. */
function fetched(node: Omit<ir.Fetch, 'kind' | 'type'>, ctx: Context): string {
  const body = node.body
    ? `${codec(node.body.type, ctx)}.encode(${expr(node.body, ctx)}, true).toString()`
    : 'null'
  const query = node.query ? expr(node.query, ctx) : 'null'
  const headers = node.headers ? `, headers = ${expr(node.headers, ctx)}` : ''
  const files = node.files ? `, files = ${expr(node.files, ctx)}` : ''
  const offline = node.offline ? ', offline = true' : ''
  return `${quote(node.method)}, ${expr(node.url, ctx)}, ${query}, ${body}${headers}${files}${offline}`
}
