import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { isDateFormat, lowerDateFormat, lowerDateGlobal, lowerDateMethod } from './dates.js'
import { refreshRecord } from './json.js'
import { caughtError, lowerExpression } from './expression.js'
import { describeType, isDateType } from './type.js'

const BOOLEAN = { kind: 'boolean' } as const
const DOUBLE = { kind: 'double' } as const
const STRING = { kind: 'string' } as const

const clockParts = new Map<string, ir.ClockPart['part']>([
  ['getFullYear', 'year'],
  ['getMonth', 'month'],
  ['getDate', 'day'],
  ['getHours', 'hour'],
  ['getMinutes', 'minute'],
])

const REWRITINGS: ReadonlySet<string> = new Set<ir.Rewriting['method']>([
  'trim',
  'toUpperCase',
  'toLowerCase',
])
const MATCHES: ReadonlySet<string> = new Set<ir.Match['method']>([
  'includes',
  'startsWith',
  'endsWith',
])
const ROUNDINGS: ReadonlySet<string> = new Set<ir.RoundingMethod>([
  'round',
  'floor',
  'ceil',
  'trunc',
])

/**
 * A call of what JavaScript itself gives: a method of a string or of a number, or one of the
 * functions that turn one into the other. Any other call is not one of these.
 */
export function lowerBuiltin(node: ts.CallExpression, context: Context): ir.Expression | undefined {
  const callee = node.expression
  if (ts.isIdentifier(callee)) {
    return isGlobal(callee, context) ? lowerGlobal(callee.text, node, context) : undefined
  }
  if (!ts.isPropertyAccessExpression(callee)) return undefined
  const owner = callee.expression
  if (
    ts.isNewExpression(owner) &&
    ts.isIdentifier(owner.expression) &&
    owner.expression.text === 'Date' &&
    isGlobal(owner.expression, context) &&
    !owner.arguments?.length &&
    !node.arguments.length
  ) {
    const part = clockParts.get(callee.name.text)
    if (part) return { kind: 'clockPart', part, type: { kind: 'integer' } }
  }
  if (ts.isIdentifier(owner) && isGlobal(owner, context)) {
    return lowerGlobal(`${owner.text}.${callee.name.text}`, node, context)
  }
  if (isDateFormat(owner, context) && callee.name.text === 'format') {
    return lowerDateFormat(owner, node, context)
  }
  if (isNumberFormat(owner, context) && callee.name.text === 'format') {
    const [value] = given(node, 1, 'format', context)
    if (!value || !ir.isNumeric(value.type)) {
      throw refuse(context, node, 'unsupported-expression', 'format takes a number')
    }
    return formatting(value, owner.arguments ?? ts.factory.createNodeArray(), context)
  }
  const ownerType = context.checker.getTypeAtLocation(owner)
  const isDate = isDateType(ownerType)
  if (!isDate && !(ownerType.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike)))
    return undefined
  const optional = callee.questionDotToken ?? node.questionDotToken
  if (optional) throw refuse(context, optional, 'unsupported-operator', '?. is not supported yet')
  const of = lowerExpression(owner, context)
  if (isDate) return lowerDateMethod(of, callee, node, context)
  return of.type.kind === 'string'
    ? lowerStringMethod(of, callee.name, node, context)
    : lowerNumberMethod(of, callee.name, node, context)
}

/** Whether a name is the one that JavaScript gives, and not something an app declared under it. */
export function isGlobal(name: ts.Identifier, { program, checker }: Context): boolean {
  const declarations = checker.getSymbolAtLocation(name)?.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every((declaration) =>
      program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    )
  )
}

/** `new Intl.NumberFormat(…)`, with the language and the options that it is given. */
function isNumberFormat(node: ts.Expression, context: Context): node is ts.NewExpression {
  return (
    ts.isNewExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'Intl' &&
    node.expression.name.text === 'NumberFormat' &&
    isGlobal(node.expression.expression, context)
  )
}

const STYLES: ReadonlySet<string> = new Set<ir.Formatted['style']>([
  'decimal',
  'currency',
  'percent',
])

/**
 * What `toLocaleString` and `Intl.NumberFormat` are given, written in place: a language tag or
 * undefined, and the options that the platforms' formatters take too.
 */
function formatting(
  value: ir.Expression,
  written: ts.NodeArray<ts.Expression>,
  context: Context,
): ir.Formatted {
  const [language, options, extra] = written
  const unsupported = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-expression', message)
  if (extra) throw unsupported(extra, 'A number is formatted with a language and options')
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
  const digits = (name: string) => {
    const option = found.get(name)
    if (option === undefined) return undefined
    const count = ts.isNumericLiteral(option) ? Number(option.text) : -1
    if (Number.isInteger(count) && count >= 0 && count <= 20) return count
    throw unsupported(option, `${name} is a whole number from 0 to 20 written here`)
  }
  for (const [name, option] of found) {
    if (!['style', 'currency', 'minimumFractionDigits', 'maximumFractionDigits'].includes(name)) {
      throw unsupported(option.parent, `The option ${name} is not supported yet`)
    }
  }
  const style = (text('style') ?? 'decimal') as ir.Formatted['style']
  if (!STYLES.has(style)) {
    throw unsupported(found.get('style')!, 'The style is decimal, currency or percent, for now')
  }
  const currency = text('currency')
  if (style === 'currency' && !/^[A-Za-z]{3}$/.test(currency ?? '')) {
    throw unsupported(
      found.get('currency') ?? found.get('style')!,
      'A currency needs its code, as in BRL',
    )
  }
  const minimum = digits('minimumFractionDigits')
  const maximum = digits('maximumFractionDigits')
  if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
    throw unsupported(
      found.get('maximumFractionDigits')!,
      'The most digits cannot be fewer than the least',
    )
  }
  const given = minimum !== undefined || maximum !== undefined
  if (style === 'currency' && given && (minimum === undefined || maximum === undefined)) {
    throw unsupported(
      found.get('minimumFractionDigits') ?? found.get('maximumFractionDigits')!,
      'A currency takes the least and the most digits together, or its own',
    )
  }
  const most = style === 'decimal' ? 3 : 0
  const fractionDigits =
    style === 'currency' && !given
      ? undefined
      : { minimum: minimum ?? 0, maximum: maximum ?? Math.max(minimum ?? 0, most) }
  return {
    kind: 'formatted',
    value,
    locale,
    style,
    currency: currency?.toUpperCase(),
    fractionDigits,
    type: STRING,
  }
}

function given(node: ts.CallExpression, count: number, name: string, context: Context) {
  const values = node.arguments
  if (values.length === count && !values.some(ts.isSpreadElement)) {
    return values.map((value) => lowerExpression(value, context))
  }
  const takes = count === 0 ? 'nothing' : count === 1 ? 'one value' : `${count} values`
  throw refuse(context, node, 'unsupported-expression', `${name} takes ${takes}, for now`)
}

function lowerGlobal(name: string, node: ts.CallExpression, context: Context): ir.Expression {
  const unsupported = (message: string) => refuse(context, node, 'unsupported-expression', message)
  const one = () => given(node, 1, name, context)[0]!
  const number = () => {
    const operand = one()
    if (ir.isNumeric(operand.type)) return operand
    throw unsupported(`${name} takes a number, and this is ${describeType(operand.type)}`)
  }
  const [, method] = name.split('.')
  if (name.startsWith('Date.') && method) return lowerDateGlobal(method, node, context)
  if (name === 'String') {
    const [written] = node.arguments
    const error = written && caughtError(written, context)
    return ir.interpolate(error ? [ir.text('Error: '), error] : [one()])
  }
  if (name === 'encodeURIComponent') {
    const text = one()
    if (text.type.kind !== 'string')
      throw unsupported(`encodeURIComponent takes a string, and this is ${describeType(text.type)}`)
    return { kind: 'rewrite', method: 'encodeURIComponent', of: text, type: STRING }
  }
  if (name === 'Number') {
    const value = one()
    if (ir.isNumeric(value.type)) return value
    if (value.type.kind === 'string') return { kind: 'parse', text: value, type: DOUBLE }
    throw unsupported(`Number takes a string or a number, and this is ${describeType(value.type)}`)
  }
  if (name === 'parseFloat' || name === 'Number.parseFloat') {
    const [text] = given(node, 1, name, context)
    if (text?.type.kind !== 'string') throw unsupported(`${name} reads a string`)
    return { kind: 'parse', text, as: 'float', type: DOUBLE }
  }
  if (name === 'parseInt' || name === 'Number.parseInt') {
    const [written, radix, extra] = node.arguments
    const isTen = radix && ts.isNumericLiteral(radix) && radix.text === '10'
    if (!written || extra || (radix && !isTen)) {
      throw unsupported(
        `${name} reads a string in base 10, written as ${name}(text) or ${name}(text, 10), for now`,
      )
    }
    const text = lowerExpression(written, context)
    if (text.type.kind !== 'string') throw unsupported(`${name} reads a string`)
    return { kind: 'parse', text, as: radix ? 'decimal' : 'integer', type: DOUBLE }
  }
  if (name === 'isNaN' || name === 'Number.isNaN') {
    return { kind: 'isNaN', operand: number(), type: BOOLEAN }
  }
  if (name === 'Object.keys' || name === 'Object.values') {
    const of = one()
    if (of.type.kind !== 'map')
      throw unsupported(`${name} takes a record, and this is ${describeType(of.type)}`)
    const part = method as ir.RecordPart['part']
    const element = part === 'keys' ? ({ kind: 'string' } as const) : of.type.value
    return { kind: 'recordPart', part, of, type: { kind: 'array', element } }
  }
  if (name === 'Object.fromEntries') {
    const record = refreshRecord(node, context)
    if (record) return record
  }
  if (name === 'Object.entries') {
    throw unsupported(
      'Object.entries goes in a for…of, as in for (const [key, value] of Object.entries(record)), for now',
    )
  }
  if (name === 'Math.abs') return { kind: 'abs', operand: number(), type: DOUBLE }
  if (name === 'Math.max' || name === 'Math.min') {
    const values = node.arguments
    if (values.length < 2 || values.some(ts.isSpreadElement)) {
      throw unsupported(`${name} takes two numbers or more, written one by one, for now`)
    }
    const operands = values.map((value) => {
      const operand = lowerExpression(value, context)
      if (ir.isNumeric(operand.type)) return operand
      throw refuse(
        context,
        value,
        'unsupported-expression',
        `${name} takes numbers, and this is ${describeType(operand.type)}`,
      )
    })
    return { kind: 'extremum', method: method as ir.Extremum['method'], operands, type: DOUBLE }
  }
  if (name.startsWith('Math.') && method !== undefined && ROUNDINGS.has(method)) {
    return { kind: 'round', method: method as ir.RoundingMethod, operand: number(), type: DOUBLE }
  }
  throw unsupported(`${name} is not supported yet`)
}

function lowerStringMethod(
  of: ir.Expression,
  name: ts.MemberName,
  node: ts.CallExpression,
  context: Context,
): ir.Expression {
  const method = name.text
  if (REWRITINGS.has(method)) {
    given(node, 0, method, context)
    return { kind: 'rewrite', method: method as ir.Rewriting['method'], of, type: STRING }
  }
  if (MATCHES.has(method)) {
    const [value] = given(node, 1, method, context)
    if (value?.type.kind !== 'string') {
      throw refuse(context, node, 'unsupported-operands', `${method} looks for a string`)
    }
    return { kind: 'match', method: method as ir.Match['method'], of, value, type: BOOLEAN }
  }
  if (method === 'toString') {
    given(node, 0, method, context)
    return of
  }
  if (method === 'slice') return lowerSlice(of, node, context)
  if (method === 'split') return lowerSplit(of, node, context)
  if (
    method === 'replace' &&
    node.arguments.length === 2 &&
    node.arguments[0]!.getText() === String.raw`/\B(?=(\d{3})+(?!\d))/g` &&
    ts.isStringLiteral(node.arguments[1]!) &&
    node.arguments[1].text === '.'
  )
    return { kind: 'rewrite', method: 'groupThousands', type: STRING, of }
  if (method === 'replace' || method === 'replaceAll') {
    const [pattern, replacement] = given(node, 2, method, context)
    if (pattern?.type.kind !== 'string' || replacement?.type.kind !== 'string') {
      throw refuse(
        context,
        node,
        'unsupported-operands',
        `${method} looks for a string and puts a string in its place, for now`,
      )
    }
    return { kind: 'textEdit', method, of, arguments: [pattern, replacement], type: STRING }
  }
  if (method === 'padStart' || method === 'padEnd') {
    const values =
      node.arguments.length === 1
        ? [...given(node, 1, method, context), ir.text(' ')]
        : given(node, 2, method, context)
    const [length, filler] = values
    if (!length || !ir.isNumeric(length.type) || filler?.type.kind !== 'string') {
      throw refuse(
        context,
        node,
        'unsupported-operands',
        `${method} takes the length to reach and the string to fill it with`,
      )
    }
    return { kind: 'textEdit', method, of, arguments: [length, filler], type: STRING }
  }
  throw refuse(
    context,
    name,
    'unsupported-expression',
    `${method} is not supported on a string yet`,
  )
}

function lowerNumberMethod(
  of: ir.Expression,
  name: ts.MemberName,
  node: ts.CallExpression,
  context: Context,
): ir.Expression {
  const method = name.text
  if (method === 'toString') {
    given(node, 0, method, context)
    return ir.interpolate([of])
  }
  if (method === 'toLocaleString') return formatting(of, node.arguments, context)
  if (method === 'toFixed') {
    const [written] = node.arguments
    const digits =
      written === undefined ? 0 : ts.isNumericLiteral(written) ? Number(written.text) : -1
    if (node.arguments.length > 1 || !Number.isInteger(digits) || digits < 0 || digits > 100) {
      throw refuse(
        context,
        written ?? node,
        'unsupported-expression',
        'toFixed takes how many digits to write as a number from 0 to 100, written here, for now',
      )
    }
    return { kind: 'fixed', value: of, digits, type: STRING }
  }
  throw refuse(
    context,
    name,
    'unsupported-expression',
    `${method} is not supported on a number yet`,
  )
}

/** The elements of an array or the code units of a string, between two positions. */
export function lowerSlice(of: ir.Expression, node: ts.CallExpression, context: Context): ir.Slice {
  const [first, second, extra] = node.arguments
  if (extra) {
    throw refuse(
      context,
      extra,
      'unsupported-expression',
      'slice takes where to start and where to end, and nothing else',
    )
  }
  const position = (written: ts.Expression) => {
    const value = ts.isSpreadElement(written) ? undefined : lowerExpression(written, context)
    if (value && ir.isNumeric(value.type)) return value
    throw refuse(
      context,
      written,
      'unsupported-expression',
      'slice takes where to start and where to end, each a number written as it is',
    )
  }
  const prefix =
    (context.stores ?? context.settings)?.nativeScript &&
    of.type.kind === 'string' &&
    first &&
    ts.isNumericLiteral(first) &&
    Number(first.text) === 0 &&
    second &&
    ts.isNumericLiteral(second)
      ? Number(second.text)
      : undefined
  return {
    kind: 'slice',
    ...(prefix !== undefined &&
      Number.isSafeInteger(prefix) &&
      prefix >= 0 &&
      prefix <= 2147483647 && { prefixLimit: prefix }),
    of,
    start: first ? position(first) : { kind: 'literal', value: 0, type: DOUBLE },
    end: second && position(second),
    type: of.type,
  }
}

/**
 * JavaScript cuts a string into its UTF-16 code units at an empty separator, which can leave half
 * of a character, so the separator is a string written here that is not empty.
 */
function lowerSplit(of: ir.Expression, node: ts.CallExpression, context: Context): ir.Split {
  const [written, limit] = node.arguments
  if (limit) {
    throw refuse(
      context,
      limit,
      'unsupported-expression',
      'split takes the separator alone, for now: a limit is not supported yet',
    )
  }
  const separator =
    written && (ts.isStringLiteral(written) || ts.isNoSubstitutionTemplateLiteral(written))
      ? written.text
      : undefined
  if (separator === '') {
    throw refuse(
      context,
      written ?? node,
      'unsupported-expression',
      "split('') cuts a string into UTF-16 code units, which can leave half of a character: it is not supported",
    )
  }
  if (separator === undefined) {
    throw refuse(
      context,
      written ?? node,
      'unsupported-expression',
      'split takes a separator written here as a string, for now',
    )
  }
  return { kind: 'split', of, separator, type: { kind: 'array', element: STRING } }
}
