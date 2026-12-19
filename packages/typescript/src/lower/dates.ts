import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { lowerExpression } from './expression.js'
import { describeType, isDateType, isStandard } from './type.js'

const DATE = { kind: 'date' } as const
const DOUBLE = { kind: 'double' } as const
const STRING = { kind: 'string' } as const

const GETTERS = new Map<string, ir.DatePartName>([
  ['getTime', 'time'],
  ['valueOf', 'time'],
  ['getFullYear', 'year'],
  ['getMonth', 'month'],
  ['getDate', 'day'],
  ['getDay', 'weekday'],
  ['getHours', 'hours'],
  ['getMinutes', 'minutes'],
  ['getSeconds', 'seconds'],
  ['getMilliseconds', 'milliseconds'],
  ['getTimezoneOffset', 'offset'],
])

type Settable = ir.DateWith['part']

/** What each setter is given, one part after another. */
const SETTERS = new Map<string, Settable[]>([
  ['setTime', ['time']],
  ['setFullYear', ['year', 'month', 'day']],
  ['setMonth', ['month', 'day']],
  ['setDate', ['day']],
  ['setHours', ['hours', 'minutes', 'seconds', 'milliseconds']],
  ['setMinutes', ['minutes', 'seconds', 'milliseconds']],
  ['setSeconds', ['seconds', 'milliseconds']],
  ['setMilliseconds', ['milliseconds']],
])

function utcName(method: string): { name: string; utc: boolean } {
  const utc = /^(get|set)UTC/.test(method)
  return { name: utc ? method.replace('UTC', '') : method, utc }
}

function number(node: ts.Expression, context: Context, what: string): ir.Expression {
  const value = lowerExpression(node, context)
  if (value.type.kind === 'double' || value.type.kind === 'integer') return value
  throw refuse(
    context,
    node,
    'unsupported-expression',
    `${what} takes a number, and this is ${describeType(value.type)}`,
  )
}

function written(node: ts.CallExpression | ts.NewExpression, context: Context): ts.Expression[] {
  const values = [...(node.arguments ?? [])]
  const spread = values.find(ts.isSpreadElement)
  if (spread) {
    throw refuse(context, spread, 'unsupported-expression', 'A date takes its values one by one')
  }
  return values
}

/** `new Date()`, `new Date(time)`, `new Date(text)`, `new Date(date)` and `new Date(year, month, …)`. */
export function lowerNewDate(node: ts.NewExpression, context: Context): ir.MakeDate {
  const values = written(node, context)
  if (values.length > 7) {
    throw refuse(context, node, 'unsupported-expression', 'A date takes seven values at most')
  }
  const [first] = values
  if (!first) return { kind: 'makeDate', from: { kind: 'now' }, type: DATE }
  if (values.length === 1) {
    const value = lowerExpression(first, context)
    if (value.type.kind === 'date') {
      return {
        kind: 'makeDate',
        from: { kind: 'time', time: datePart(value, 'time', false) },
        type: DATE,
      }
    }
    if (value.type.kind === 'string') {
      return { kind: 'makeDate', from: { kind: 'text', text: value }, type: DATE }
    }
    if (value.type.kind === 'double' || value.type.kind === 'integer') {
      return { kind: 'makeDate', from: { kind: 'time', time: value }, type: DATE }
    }
    throw refuse(
      context,
      first,
      'unsupported-expression',
      `A date is made from a time, a text, another date or its parts, and this is ${describeType(value.type)}`,
    )
  }
  const parts = values.map((value) => number(value, context, 'A date'))
  return { kind: 'makeDate', from: { kind: 'parts', parts, utc: false }, type: DATE }
}

function datePart(of: ir.Expression, part: ir.DatePartName, utc: boolean): ir.DatePart {
  return { kind: 'datePart', of, part, utc, type: DOUBLE }
}

/** `Date.now()`, `Date.parse(text)` and `Date.UTC(year, month, …)`, which give a time. */
export function lowerDateGlobal(
  method: string,
  node: ts.CallExpression,
  context: Context,
): ir.Expression {
  const values = written(node, context)
  if (method === 'now' && !values.length) {
    return datePart({ kind: 'makeDate', from: { kind: 'now' }, type: DATE }, 'time', false)
  }
  if (method === 'parse' && values.length === 1) {
    const text = lowerExpression(values[0]!, context)
    if (text.type.kind === 'string') {
      return datePart({ kind: 'makeDate', from: { kind: 'text', text }, type: DATE }, 'time', false)
    }
  }
  if (method === 'UTC' && values.length >= 1 && values.length <= 7) {
    const parts = values.map((value) => number(value, context, 'Date.UTC'))
    return datePart(
      { kind: 'makeDate', from: { kind: 'parts', parts, utc: true }, type: DATE },
      'time',
      false,
    )
  }
  throw refuse(
    context,
    node,
    'unsupported-expression',
    `Date.${method} is not supported this way: use Date.now(), Date.parse(text) or Date.UTC(year, month, …)`,
  )
}

/** A getter of a date, or the date as text. */
export function lowerDateMethod(
  of: ir.Expression,
  callee: ts.PropertyAccessExpression,
  node: ts.CallExpression,
  context: Context,
): ir.Expression {
  const method = callee.name.text
  const values = written(node, context)
  const unsupported = (message: string) =>
    refuse(context, callee.name, 'unsupported-expression', message)
  const { name, utc } = utcName(method)
  const part = GETTERS.get(name)
  if (part && !(utc && (part === 'time' || part === 'offset'))) {
    if (values.length) throw unsupported(`${method} takes nothing`)
    return datePart(of, part, utc)
  }
  if (method === 'toISOString' || method === 'toJSON') {
    if (values.length) throw unsupported(`${method} takes nothing`)
    return { kind: 'dateText', of, format: { kind: 'iso' }, type: STRING }
  }
  const required = LOCALE_METHODS.get(method)
  if (required) {
    return {
      kind: 'dateText',
      of,
      format: dateFormat(values, required, context),
      type: STRING,
    }
  }
  if (SETTERS.has(name)) {
    throw unsupported(`${method} changes the date, so it is a statement of its own, for now`)
  }
  throw unsupported(
    method === 'toString' || method === 'toDateString' || method === 'toTimeString'
      ? `${method} writes the date as each JavaScript engine does: use toISOString or toLocaleDateString`
      : `${method} is not supported on a date yet`,
  )
}

/**
 * `date.setDate(date.getDate() + 1)` gives the date that a variable, a state or a field holds
 * a new value. A setter given more parts sets them one after another, which comes to the same.
 */
export function lowerDateSetter(
  node: ts.CallExpression,
  place: (node: ts.Expression) => ir.Place,
  context: Context,
): ir.Assignment | undefined {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken) return undefined
  const { name, utc } = utcName(callee.name.text)
  const parts = SETTERS.get(name)
  if (!parts || (utc && name === 'setTime')) return undefined
  if (!isDateType(context.checker.getTypeAtLocation(callee.expression))) return undefined
  const target = place(callee.expression)
  const values = written(node, context)
  if (!values.length || values.length > parts.length) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      `${callee.name.text} takes from one to ${parts.length} values`,
    )
  }
  const value = values.reduce<ir.Expression>(
    (date, written, position) => ({
      kind: 'dateWith',
      of: date,
      part: parts[position]!,
      value: number(written, context, callee.name.text),
      utc,
      type: DATE,
    }),
    target,
  )
  return {
    kind: 'assign',
    target,
    operator: '=',
    value,
    inPlace: true,
    span: context.span(node),
  }
}

type Required = 'date' | 'time' | 'any'
type Defaults = 'date' | 'time' | 'all'

const LOCALE_METHODS = new Map<string, [Required, Defaults]>([
  ['toLocaleDateString', ['date', 'date']],
  ['toLocaleTimeString', ['time', 'time']],
  ['toLocaleString', ['any', 'all']],
])

const STYLES: ReadonlySet<string> = new Set<ir.DateStyle>(['full', 'long', 'medium', 'short'])

const FIELDS: Record<string, Record<string, string>> = {
  weekday: { narrow: 'EEEEE', short: 'EEE', long: 'EEEE' },
  year: { numeric: 'y', '2-digit': 'yy' },
  month: { numeric: 'M', '2-digit': 'MM', narrow: 'MMMMM', short: 'MMM', long: 'MMMM' },
  day: { numeric: 'd', '2-digit': 'dd' },
  hour: { numeric: 'j', '2-digit': 'jj' },
  minute: { numeric: 'm', '2-digit': 'mm' },
  second: { numeric: 's', '2-digit': 'ss' },
}

const DATE_FIELDS = ['weekday', 'year', 'month', 'day']
const TIME_FIELDS = ['hour', 'minute', 'second']

/** `new Intl.DateTimeFormat(locale, options)`, written in place. */
export function isDateFormat(node: ts.Expression, context: Context): node is ts.NewExpression {
  return (
    ts.isNewExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'Intl' &&
    node.expression.name.text === 'DateTimeFormat' &&
    isLibrary(node.expression.expression, context)
  )
}

function isLibrary(name: ts.Identifier, context: Context): boolean {
  return isStandard(context.checker.getSymbolAtLocation(name))
}

/** `new Intl.DateTimeFormat(locale, options).format(date)`. */
export function lowerDateFormat(
  format: ts.NewExpression,
  node: ts.CallExpression,
  context: Context,
): ir.DateText {
  const [date, extra] = written(node, context)
  const of = date && lowerExpression(date, context)
  if (!of || extra || of.type.kind !== 'date') {
    throw refuse(context, node, 'unsupported-expression', 'format takes a date')
  }
  return {
    kind: 'dateText',
    of,
    format: dateFormat(written(format, context), ['any', 'date'], context),
    type: STRING,
  }
}

/**
 * The language and the options of a date written as text, as `Intl.DateTimeFormat` reads them:
 * the fields asked for become a skeleton, and what is asked for nothing takes the defaults.
 */
function dateFormat(
  values: ts.Expression[],
  [required, defaults]: [Required, Defaults],
  context: Context,
): ir.DateText['format'] {
  const [language, options, extra] = values
  const unsupported = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-expression', message)
  if (extra) throw unsupported(extra, 'A date is written with a language and options')
  const isUndefined = (node: ts.Expression) => ts.isIdentifier(node) && node.text === 'undefined'
  if (language && !ts.isStringLiteral(language) && !isUndefined(language)) {
    throw unsupported(language, 'The language is a tag written here, as in pt-BR, or undefined')
  }
  const locale = language && ts.isStringLiteral(language) ? language.text : undefined
  const found = new Map<string, ts.Expression>()
  if (options) {
    if (!ts.isObjectLiteralExpression(options)) {
      throw unsupported(options, 'The options are an object written here')
    }
    for (const property of options.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
        throw unsupported(property, 'Each option is a name and a value written here')
      }
      found.set(property.name.text, property.initializer)
    }
  }
  const text = (name: string) => {
    const option = found.get(name)
    if (option === undefined) return undefined
    if (ts.isStringLiteral(option)) return option.text
    throw unsupported(option, `${name} is a string written here`)
  }
  const known = new Set(['dateStyle', 'timeStyle', 'timeZone', 'hour12', ...Object.keys(FIELDS)])
  for (const [name, option] of found) {
    if (!known.has(name))
      throw unsupported(option.parent, `The option ${name} is not supported yet`)
  }
  const style = (name: string) => {
    const value = text(name)
    if (value !== undefined && !STYLES.has(value)) {
      throw unsupported(found.get(name)!, `${name} is full, long, medium or short`)
    }
    return value as ir.DateStyle | undefined
  }
  const dateStyle = style('dateStyle')
  const timeStyle = style('timeStyle')
  const timeZone = text('timeZone')
  const fields = Object.keys(FIELDS).filter((name) => found.has(name))
  if ((dateStyle || timeStyle) && fields.length) {
    throw unsupported(
      found.get(fields[0]!)!.parent,
      'dateStyle and timeStyle cannot be given with the fields of a date',
    )
  }
  if (required === 'date' && timeStyle) {
    throw unsupported(found.get('timeStyle')!.parent, 'toLocaleDateString takes no timeStyle')
  }
  if (required === 'time' && dateStyle) {
    throw unsupported(found.get('dateStyle')!.parent, 'toLocaleTimeString takes no dateStyle')
  }
  if (dateStyle || timeStyle) {
    return {
      kind: 'locale',
      ...(locale && { locale }),
      ...(dateStyle && { dateStyle }),
      ...(timeStyle && { timeStyle }),
      ...(timeZone && { timeZone }),
    }
  }
  const asked = new Map(fields.map((name) => [name, text(name)!]))
  const needsDate = required !== 'time' && !DATE_FIELDS.some((name) => asked.has(name))
  const needsTime = required !== 'date' && !TIME_FIELDS.some((name) => asked.has(name))
  const needsDefaults = required === 'any' ? needsDate && needsTime : needsDate || needsTime
  if (needsDefaults && (defaults === 'date' || defaults === 'all')) {
    for (const name of ['year', 'month', 'day']) asked.set(name, 'numeric')
  }
  if (needsDefaults && (defaults === 'time' || defaults === 'all')) {
    for (const name of TIME_FIELDS) asked.set(name, 'numeric')
  }
  const hour12 = found.get('hour12')
  let cycle: string | undefined
  if (hour12?.kind === ts.SyntaxKind.TrueKeyword) cycle = 'h'
  else if (hour12?.kind === ts.SyntaxKind.FalseKeyword) cycle = 'H'
  else if (hour12) throw unsupported(hour12, 'hour12 is true or false written here')
  let skeleton = ''
  for (const [name, value] of asked) {
    const symbol = FIELDS[name]![value]
    if (!symbol) {
      throw unsupported(
        found.get(name) ?? found.get(fields[0]!)!,
        `${name} is ${Object.keys(FIELDS[name]!).join(', ')}`,
      )
    }
    skeleton += cycle && name === 'hour' ? symbol.replaceAll('j', cycle) : symbol
  }
  return {
    kind: 'locale',
    ...(locale && { locale }),
    skeleton: order(skeleton),
    ...(timeZone && { timeZone }),
  }
}

/** The fields of a skeleton in one order, which is how each platform reads it best. */
function order(skeleton: string): string {
  const rank = 'GyMEdjhHms'
  return [...skeleton].sort((a, b) => rank.indexOf(a) - rank.indexOf(b)).join('')
}
