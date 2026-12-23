import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { sharedCalled } from '../functions.js'
import { nativeAwaited, nativeCalled } from '../native.js'
import {
  axiosAnswer,
  isWebFetch,
  lowerAxios,
  lowerFetch,
  lowerWebAnswer,
  webFetching,
  webResponse,
} from './http.js'
import { storeRead } from '../stores.js'
import { routeLocation, routeMetric } from './route.js'
import { catalogCall } from './catalog.js'
import { isGlobal, lowerBuiltin, lowerSlice } from './builtin.js'
import { declareLocal, refuse, type Context, type Signature } from './context.js'
import { inlineFunction, soleResult } from './getter.js'
import { lowerNewDate } from './dates.js'
import {
  commonType,
  conform,
  describeType,
  isStandard,
  mayBeMissing,
  supportedType,
} from './type.js'
import { isTranslation, lowerTranslation } from '../i18n.js'
import { guarded, jsonExpression } from './json.js'
import { lowerSetting } from './settings.js'

type Combine = (left: ir.Expression, right: ir.Expression) => ir.Expression | undefined

const BOOLEAN = { kind: 'boolean' } as const
const DOUBLE = { kind: 'double' } as const
const INTEGER = { kind: 'integer' } as const

const TRAVERSALS: ReadonlySet<string> = new Set<ir.TraversalMethod>([
  'filter',
  'map',
  'some',
  'every',
  'findIndex',
])

/** The array methods that change the array they are called on. */
export const IN_PLACE: ReadonlySet<string> = new Set(['push', 'splice', 'sort', 'pop', 'shift'])

const FINDS: ReadonlySet<string> = new Set<ir.Find['method']>(['find', 'findLast'])

const arithmetic =
  (operator: ir.ArithmeticOperator): Combine =>
  (left, right) =>
    ir.isNumeric(left.type) && ir.isNumeric(right.type)
      ? { kind: 'arithmetic', operator, left, right, type: DOUBLE }
      : undefined

const sum: Combine = (left, right) => {
  if (left.type.kind === 'date' || right.type.kind === 'date') return undefined
  const joins = left.type.kind === 'string' || right.type.kind === 'string'
  return arithmetic('+')(left, right) ?? (joins ? ir.interpolate([left, right]) : undefined)
}

const NULLISH = ts.TypeFlags.Null | ts.TypeFlags.Undefined

const equality =
  (operator: '==' | '!='): Combine =>
  (left, right) => {
    const type = commonType(left.type, right.type)
    return type && type.kind !== 'array'
      ? { kind: 'comparison', operator, left, right, type: BOOLEAN }
      : undefined
  }

const ordering =
  (operator: '<' | '<=' | '>' | '>='): Combine =>
  (left, right) =>
    ir.isNumeric(left.type) && ir.isNumeric(right.type)
      ? { kind: 'comparison', operator, left, right, type: BOOLEAN }
      : undefined

const logical =
  (operator: ir.LogicalOperator): Combine =>
  (left, right) =>
    left.type.kind === 'boolean' && right.type.kind === 'boolean'
      ? { kind: 'logical', operator, left, right, type: BOOLEAN }
      : undefined

const operators = new Map<ts.SyntaxKind, Combine>([
  [ts.SyntaxKind.PlusToken, sum],
  [ts.SyntaxKind.MinusToken, arithmetic('-')],
  [ts.SyntaxKind.AsteriskToken, arithmetic('*')],
  [ts.SyntaxKind.SlashToken, arithmetic('/')],
  [ts.SyntaxKind.PercentToken, arithmetic('%')],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, equality('==')],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, equality('!=')],
  [ts.SyntaxKind.LessThanToken, ordering('<')],
  [ts.SyntaxKind.LessThanEqualsToken, ordering('<=')],
  [ts.SyntaxKind.GreaterThanToken, ordering('>')],
  [ts.SyntaxKind.GreaterThanEqualsToken, ordering('>=')],
  [ts.SyntaxKind.AmpersandAmpersandToken, logical('&&')],
  [ts.SyntaxKind.BarBarToken, logical('||')],
])

const strict = new Map<ts.SyntaxKind, string>([
  [ts.SyntaxKind.EqualsEqualsToken, '==='],
  [ts.SyntaxKind.ExclamationEqualsToken, '!=='],
])

/**
 * TypeScript narrows a value that may be missing once the code has made sure it is there, as
 * in `if (item)`: such a read is unwrapped, which the check before it keeps from failing.
 */
export function lowerExpression(
  node: ts.Expression,
  context: Context,
  expected?: ir.Type,
): ir.Expression {
  const lowered = lowerUnnarrowed(node, context, expected)
  if (lowered.type.kind !== 'optional' || lowered.kind === 'nothing') return lowered
  if (lowered.kind === 'lookup' && !context.program.getCompilerOptions().noUncheckedIndexedAccess)
    return lowered
  if (mayBeMissing(context.checker.getTypeAtLocation(node))) return lowered
  return { kind: 'unwrap', value: lowered, type: lowered.type.of }
}

function lowerUnnarrowed(node: ts.Expression, context: Context, expected?: ir.Type): ir.Expression {
  if (
    context.stores?.nativeScript &&
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'widthDIPs' &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'mainScreen' &&
    context.stores.imported(node.expression.expression, '@nativescript/core') === 'Screen'
  ) {
    context.natives!.ensure(ir.WINDOW_WIDTH, context.span(node))
    return {
      kind: 'invoke',
      native: true,
      function: ir.WINDOW_WIDTH,
      arguments: [],
      type: { kind: 'double' },
    }
  }
  if (isNothing(node)) return lowerNothing(node, context, expected)
  const read =
    routeMetric(node, context) ??
    jsonExpression(node, context) ??
    context.bindings.read(node) ??
    storeRead(node, context) ??
    local(node, context)
  if (read) return read
  const authored = context.bindings.expression?.(node, context)
  if (authored) return authored
  if (ts.isParenthesizedExpression(node)) return lowerExpression(node.expression, context, expected)
  if (ts.isNonNullExpression(node)) {
    const value = lowerExpression(node.expression, context, expected)
    return value.type.kind === 'optional' ? { kind: 'unwrap', value, type: value.type.of } : value
  }
  if (ts.isNumericLiteral(node)) return { kind: 'literal', value: Number(node.text), type: DOUBLE }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return ir.text(node.text)
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return { kind: 'literal', value: node.kind === ts.SyntaxKind.TrueKeyword, type: BOOLEAN }
  }
  if (ts.isTemplateExpression(node)) return lowerTemplate(node, context)
  if (ts.isElementAccessExpression(node)) return subscript(node, context)
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    ts.isElementAccessExpression(node.left)
  ) {
    return subscript(node.left, context, node.right)
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    isFind(node.left, context) &&
    !isNothing(node.right)
  ) {
    return lowerFind(node.left, context, node.right)
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  ) {
    return lowerCoalesce(node, context, expected)
  }
  if (ts.isBinaryExpression(node)) return lowerBinary(node, context)
  if (ts.isPrefixUnaryExpression(node)) return lowerUnary(node, context)
  if (ts.isConditionalExpression(node)) return lowerConditional(node, context, expected)
  const wanted = expected && ir.present(expected)
  if (ts.isArrayLiteralExpression(node))
    return lowerArray(node, context, wanted?.kind === 'array' ? wanted : undefined)
  if (ts.isObjectLiteralExpression(node))
    return wanted?.kind === 'map'
      ? lowerRecord(node, context, wanted)
      : lowerObject(node, context, wanted?.kind === 'object' ? wanted : undefined)
  if (ts.isAsExpression(node) && isJsonAnswer(node.expression, context)) {
    return lowerExpression(node.expression, context)
  }
  if (ts.isPropertyAccessExpression(node)) {
    if (node.name.text === 'ok' && webResponse(node.expression, context)) {
      return { kind: 'literal', value: true, type: { kind: 'boolean' } }
    }
    const answered = axiosAnswer(node.expression, context)
    if (answered) return axiosData(node, answered, context)
    return lowerMember(node, context)
  }
  if (ts.isAwaitExpression(node)) return lowerAwaited(node, context)
  if (ts.isCallExpression(node)) return lowerCall(node, context)
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'Date' &&
    isStandard(context.checker.getSymbolAtLocation(node.expression))
  )
    return lowerNewDate(node, context)
  if (ts.isIdentifier(node)) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${node.text} is not a state, a computed value or a local, so it cannot be read here`,
    )
  }
  throw refuse(
    context,
    node,
    'unsupported-expression',
    `This expression is not supported yet (${ts.SyntaxKind[node.kind]})`,
  )
}

/** Plain reads are sound for a known literal position or a checked counted-loop index.
 * Other dynamic reads spell out what happens when JavaScript would produce undefined. */
function subscript(
  node: ts.ElementAccessExpression,
  context: Context,
  otherwise?: ts.Expression,
): ir.Expression {
  const of = lowerExpression(node.expression, context)
  const at = node.argumentExpression
  if (of.type.kind === 'map') return lookup(of, of.type, node, context, otherwise)
  const index = lowerExpression(at, context)
  if (of.type.kind !== 'array' || !ir.isNumeric(index.type))
    throw refuse(context, node, 'unsupported-position', 'Use a numeric position to read an array')
  const checked = context.checkedIndex
  const inLoop =
    checked &&
    context.checker.getSymbolAtLocation(at) === checked.index &&
    ts.isIdentifier(node.expression) &&
    context.checker.getSymbolAtLocation(node.expression) === checked.array
  if (!otherwise && !inLoop) {
    const length =
      of.kind === 'array'
        ? of.elements.length
        : ts.isIdentifier(node.expression)
          ? (literalArrayLength(context.checker.getSymbolAtLocation(node.expression), context) ??
            (of.kind === 'computed' ? context.stores?.catalogLength(node.expression) : undefined))
          : undefined
    if (
      length === undefined ||
      index.kind !== 'literal' ||
      typeof index.value !== 'number' ||
      !Number.isInteger(index.value) ||
      index.value < 0 ||
      index.value >= length
    )
      throw refuse(
        context,
        node,
        'unsupported-position',
        'Use array[index] ?? fallback when the position can be outside the array',
      )
  }
  const fallback =
    otherwise &&
    conform(
      lowerExpression(otherwise, context, of.type.element),
      of.type.element,
      otherwise,
      context,
    )
  return { kind: 'subscript', of, index, ...(fallback && { fallback }), type: of.type.element }
}

/**
 * A record may not have the key, so its value is missing then, as JavaScript gives undefined:
 * `record[key] ?? fallback` says what to take instead.
 */
function lookup(
  of: ir.Expression,
  type: ir.MapType,
  node: ts.ElementAccessExpression,
  context: Context,
  otherwise?: ts.Expression,
): ir.Expression {
  if (node.questionDotToken)
    throw refuse(context, node, 'unsupported-operator', '?. is not supported yet')
  const key = recordKey(node.argumentExpression, context)
  const found: ir.Lookup = { kind: 'lookup', of, key, type: { kind: 'optional', of: type.value } }
  if (!otherwise) return found
  const fallback = conform(
    lowerExpression(otherwise, context, type.value),
    type.value,
    otherwise,
    context,
  )
  return { kind: 'coalesce', value: found, fallback, type: type.value }
}

export function recordKey(node: ts.Expression, context: Context): ir.Expression {
  const key = lowerExpression(node, context)
  if (key.type.kind === 'string') return key
  throw refuse(
    context,
    node,
    'unsupported-position',
    `A record is read by a string key, and this is ${describeType(key.type)}`,
  )
}

/** `{}` or `{ ...record, [key]: value }` where a record is expected, its keys in the order written. */
function lowerRecord(
  node: ts.ObjectLiteralExpression,
  context: Context,
  type: ir.MapType,
): ir.RecordLiteral {
  const entries = node.properties.map((property): ir.RecordEntry => {
    if (ts.isSpreadAssignment(property)) {
      const spread = lowerExpression(property.expression, context, type)
      return { spread: conform(spread, type, property.expression, context) }
    }
    const name = property.name
    const key =
      name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
        ? ir.text(name.text)
        : name && ts.isComputedPropertyName(name)
          ? recordKey(name.expression, context)
          : undefined
    const written = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    if (!key || !written) {
      throw refuse(
        context,
        property,
        'unsupported-expression',
        'A record is written with a value for each key, as in { tea: 4, [name]: 2 }, for now',
      )
    }
    const value = ts.isShorthandPropertyAssignment(property)
      ? shorthand(property, context)
      : lowerExpression(written, context, type.value)
    return { key, value: conform(value, type.value, written, context) }
  })
  return { kind: 'record', entries, type }
}

/** `await response.json()`, which `as Task[]` says the type of. */
export function isJsonAnswer(node: ts.Expression, context: Context): boolean {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (!ts.isAwaitExpression(node)) return false
  let call: ts.Expression = node.expression
  while (ts.isParenthesizedExpression(call)) call = call.expression
  return (
    ts.isCallExpression(call) &&
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === 'json' &&
    webResponse(call.expression.expression, context) !== undefined
  )
}

/** The `data` of an answer of axios, which is what was asked for; the rest of it is not kept. */
function axiosData(
  node: ts.PropertyAccessExpression,
  answered: 'awaited' | 'variable',
  context: Context,
): ir.Expression {
  if (node.name.text !== 'data')
    throw refuse(
      context,
      node.name,
      'invalid-request',
      'An answer of axios is read as its data, for now',
    )
  if (answered === 'variable') return lowerExpression(node.expression, context)
  let awaited: ts.Expression = node.expression
  while (ts.isParenthesizedExpression(awaited)) awaited = awaited.expression
  const value = awaitedCall(awaited as ts.AwaitExpression, context)
  if (value.kind !== 'fetch' || !value.fetching.type)
    throw refuse(
      context,
      node,
      'invalid-request',
      'Say what axios answers, as in axios.get<Task[]>(url)',
    )
  const { type, ...request } = value.fetching
  return { kind: 'fetch', ...request, type }
}

/** A value that reading again gives again: a state, a prop, a local or a field of one. */
function isPlainRead(node: ir.Expression): boolean {
  if (node.kind === 'member') return isPlainRead(node.of)
  return (
    node.kind === 'state' ||
    node.kind === 'prop' ||
    node.kind === 'local' ||
    node.kind === 'computed'
  )
}

/** A fresh, function-local literal whose only uses read its length or its elements. */
export function literalArrayLength(
  symbol: ts.Symbol | undefined,
  context: Context,
): number | undefined {
  if (!symbol || !context.variables.has(symbol)) return undefined
  const decl = symbol.valueDeclaration
  if (
    !decl ||
    !ts.isVariableDeclaration(decl) ||
    !decl.initializer ||
    !ts.isArrayLiteralExpression(decl.initializer) ||
    decl.initializer.elements.some(ts.isSpreadElement) ||
    !ts.isVariableDeclarationList(decl.parent) ||
    !(decl.parent.flags & ts.NodeFlags.Const)
  )
    return undefined
  const declarationName = decl.name
  function escapes(node: ts.Node): boolean {
    if (
      ts.isIdentifier(node) &&
      node !== declarationName &&
      context.checker.getSymbolAtLocation(node) === symbol
    ) {
      const parent = node.parent
      return !(
        (ts.isElementAccessExpression(parent) && parent.expression === node) ||
        (ts.isPropertyAccessExpression(parent) &&
          parent.expression === node &&
          parent.name.text === 'length')
      )
    }
    return ts.forEachChild(node, (child) => escapes(child) || undefined) ?? false
  }
  return escapes(decl.parent.parent.parent) ? undefined : decl.initializer.elements.length
}

export function lowerCondition(node: ts.Expression, context: Context): ir.Expression {
  const condition = lowerExpression(node, context)
  if (condition.type.kind === 'boolean') return condition
  if (
    condition.type.kind === 'optional' ||
    condition.type.kind === 'string' ||
    ir.isNumeric(condition.type)
  )
    return truthy(condition, node, context)
  throw refuse(
    context,
    node,
    'unsupported-condition',
    `A condition has to be a boolean for now, and this is ${describeType(condition.type)}`,
  )
}

/**
 * Whether a value that may be missing is there, as a condition: an object or an array is, but
 * JavaScript takes an empty string, a zero and false as missing too.
 */
function truthy(value: ir.Expression, node: ts.Node, context: Context): ir.Expression {
  const type = ir.present(value.type)
  if (type.kind === 'string' || ir.isNumeric(type))
    return { kind: 'present', truthy: true, value, type: BOOLEAN }
  if (type.kind === 'object' || type.kind === 'array') {
    return { kind: 'present', value, type: BOOLEAN }
  }
  if (type.kind === 'boolean') {
    const right: ir.Literal = { kind: 'literal', value: true, type: BOOLEAN }
    return { kind: 'comparison', operator: '==', left: value, right, type: BOOLEAN }
  }
  throw refuse(context, node, 'unsupported-condition', 'Compare this value with null explicitly')
}

function isNothing(node: ts.Expression): boolean {
  return (
    node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === 'undefined')
  )
}

/** null or undefined, typed as the value that may be missing where it is written. */
function lowerNothing(node: ts.Expression, context: Context, expected?: ir.Type): ir.Nothing {
  if (expected?.kind === 'optional') return { kind: 'nothing', type: expected }
  const contextual = context.checker.getContextualType(node)
  const type = contextual && supportedType(contextual, context)
  if (type?.kind === 'optional') return { kind: 'nothing', type }
  throw refuse(
    context,
    node,
    'unsupported-expression',
    `${node.getText()} is only supported where a value may be missing, as in ref<Item | null>(null)`,
  )
}

/** `value ?? fallback`, which gives the fallback only when the value is null or undefined. */
function lowerCoalesce(
  node: ts.BinaryExpression,
  context: Context,
  expected?: ir.Type,
): ir.Expression {
  const value = lowerExpression(node.left, context)
  if (value.type.kind !== 'optional' || isNothing(node.right)) return value
  const fallback = lowerExpression(node.right, context, expected ?? value.type.of)
  const type = commonType(value.type.of, fallback.type)
  if (type) return { kind: 'coalesce', value, fallback, type }
  throw refuse(
    context,
    node,
    'unsupported-operands',
    `?? needs a fallback of the type of the value, and these are ${describeType(value.type)} and ${describeType(fallback.type)}`,
  )
}

/**
 * `value === null` and the rest: whether a value that may be missing is there. A strict
 * comparison tells null from undefined, so it is refused for a value that may be either.
 */
function lowerPresence(node: ts.BinaryExpression, context: Context): ir.Expression | undefined {
  const token = node.operatorToken.kind
  const loose =
    token === ts.SyntaxKind.EqualsEqualsToken || token === ts.SyntaxKind.ExclamationEqualsToken
  const equal =
    token === ts.SyntaxKind.EqualsEqualsEqualsToken || token === ts.SyntaxKind.EqualsEqualsToken
  if (!loose && !equal && token !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return undefined
  const [missing, other] = isNothing(node.right)
    ? [node.right, node.left]
    : isNothing(node.left)
      ? [node.left, node.right]
      : []
  if (!missing || !other) return undefined
  const value = lowerExpression(other, context)
  if (value.type.kind !== 'optional') {
    throw refuse(
      context,
      node,
      'unsupported-operands',
      `This is ${describeType(value.type)}, which is never ${missing.getText()}`,
    )
  }
  const written = context.checker.getTypeAtLocation(other)
  const kinds = written.isUnion() ? written.types : [written]
  const flags = kinds.reduce((all, kind) => all | (kind.flags & NULLISH), 0)
  if (!loose && (flags & NULLISH) === NULLISH) {
    throw refuse(
      context,
      node.operatorToken,
      'unsupported-operator',
      `This may be null or undefined, which ${node.operatorToken.getText()} tells apart: compare with ${equal ? '== null' : '!= null'}, which takes both`,
    )
  }
  const present: ir.Present = { kind: 'present', value, type: BOOLEAN }
  return equal ? { kind: 'not', operand: present, type: BOOLEAN } : present
}

function local(node: ts.Expression, context: Context): ir.Expression | undefined {
  if (!ts.isIdentifier(node)) return undefined
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? context.checker.getShorthandAssignmentValueSymbol(node.parent)
    : context.checker.getSymbolAtLocation(node)
  return symbol && (context.locals.get(symbol) ?? context.aliases?.get(symbol))
}

function lowerTemplate(node: ts.TemplateExpression, context: Context): ir.Expression {
  return ir.interpolate([
    ir.text(node.head.text),
    ...node.templateSpans.flatMap((span) => {
      const value = lowerExpression(span.expression, context)
      if (value.type.kind === 'date') {
        throw refuse(
          context,
          span.expression,
          'unsupported-expression',
          'A date is written as each JavaScript engine writes it: use toISOString or toLocaleDateString',
        )
      }
      if (value.type.kind === 'map') {
        throw refuse(
          context,
          span.expression,
          'unsupported-expression',
          'JavaScript writes a record as [object Object]: write its keys or its values',
        )
      }
      return [value, ir.text(span.literal.text)]
    }),
  ])
}

function lowerBinary(node: ts.BinaryExpression, context: Context): ir.Expression {
  const presence = lowerPresence(node, context)
  if (presence) return presence
  if (node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
    const of = lowerExpression(node.right, context)
    if (of.type.kind !== 'map') {
      throw refuse(
        context,
        node.operatorToken,
        'unsupported-operator',
        `in looks for a key of a record, and this is ${describeType(of.type)}`,
      )
    }
    return { kind: 'hasKey', of, key: recordKey(node.left, context), type: BOOLEAN }
  }
  if (isErrorCheck(node, context))
    return { kind: 'literal', value: true, type: { kind: 'boolean' } }
  const token = node.operatorToken
  if (
    ts.isTypeOfExpression(node.left) &&
    ts.isStringLiteralLike(node.right) &&
    (token.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      token.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
  ) {
    const subject = node.left.expression
    const value = local(subject, context) ?? context.bindings.read(subject)
    if (value?.type.kind === 'optional') {
      const type = value.type.of
      const primitive = ir.isNumeric(type) ? 'number' : type.kind
      if (
        (primitive === 'string' || primitive === 'boolean' || primitive === 'number') &&
        primitive === node.right.text
      ) {
        const present: ir.Present = { kind: 'present', value, type: BOOLEAN }
        return token.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
          ? present
          : { kind: 'not', operand: present, type: BOOLEAN }
      }
    }
  }
  const combine = operators.get(token.kind)
  if (!combine) {
    const instead = strict.get(token.kind)
    throw refuse(
      context,
      token,
      'unsupported-operator',
      instead
        ? `The operator ${token.getText()} is not supported: use ${instead}`
        : `The operator ${token.getText()} is not supported yet`,
    )
  }
  // A length is non-negative and finite, so only zero takes the fallback.
  if (
    token.kind === ts.SyntaxKind.BarBarToken &&
    isNothing(node.right) &&
    ts.isPropertyAccessExpression(node.left) &&
    node.left.name.text === 'length'
  ) {
    const count = lowerExpression(node.left, context)
    if (count.kind === 'length' && isPlainRead(count.of)) {
      const type: ir.OptionalType = { kind: 'optional', of: DOUBLE }
      return {
        kind: 'conditional',
        type,
        then: count,
        else: { kind: 'nothing', type },
        condition: {
          kind: 'comparison',
          operator: '>',
          left: count,
          right: { kind: 'literal', value: 0, type: INTEGER },
          type: BOOLEAN,
        },
      }
    }
  }
  const logic =
    token.kind === ts.SyntaxKind.AmpersandAmpersandToken || token.kind === ts.SyntaxKind.BarBarToken
  const operand = (side: ts.Expression) => {
    const value = lowerExpression(
      side,
      side === node.right && token.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? guarded(context, node.left)
        : context,
    )
    return value
  }
  const a = operand(node.left)
  const b = operand(node.right)
  if (
    token.kind === ts.SyntaxKind.BarBarToken &&
    ir.present(a.type).kind === 'string' &&
    ir.present(b.type).kind === 'string'
  )
    return { kind: 'coalesce', empty: true, value: a, fallback: b, type: b.type }
  const left = logic && a.type.kind === 'optional' ? truthy(a, node.left, context) : a
  const right = logic && b.type.kind === 'optional' ? truthy(b, node.right, context) : b
  if (left.type.kind === 'date' && right.type.kind === 'date') {
    if (
      token.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      token.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    ) {
      throw refuse(
        context,
        token,
        'unsupported-operands',
        `${token.getText()} asks whether both are one Date object: compare their times, as in a.getTime() ${token.getText()} b.getTime()`,
      )
    }
    if (token.kind !== ts.SyntaxKind.PlusToken) {
      const time = (of: ir.Expression): ir.DatePart => ({
        kind: 'datePart',
        of,
        part: 'time',
        utc: false,
        type: DOUBLE,
      })
      const times = combine(time(left), time(right))
      if (times) return times
    }
  }
  const combined = combine(left, right)
  if (combined) return combined
  throw refuse(
    context,
    node,
    'unsupported-operands',
    `The operator ${token.getText()} is not supported between ${describeType(left.type)} and ${describeType(right.type)}`,
  )
}

function lowerUnary(node: ts.PrefixUnaryExpression, context: Context): ir.Expression {
  const negates = node.operator === ts.SyntaxKind.MinusToken
  if (!negates && node.operator !== ts.SyntaxKind.ExclamationToken) {
    throw refuse(
      context,
      node,
      'unsupported-operator',
      `The operator ${ts.tokenToString(node.operator)} is not supported yet`,
    )
  }
  const value = lowerExpression(node.operand, context)
  const operand =
    !negates &&
    (value.type.kind === 'optional' || value.type.kind === 'string' || ir.isNumeric(value.type))
      ? truthy(value, node.operand, context)
      : value
  if (!negates && operand.type.kind === 'boolean') return { kind: 'not', operand, type: BOOLEAN }
  if (negates && ir.isNumeric(operand.type)) {
    if (operand.kind === 'literal' && typeof operand.value === 'number' && operand.value !== 0) {
      return { ...operand, value: -operand.value }
    }
    return { kind: 'negation', operand, type: DOUBLE }
  }
  throw refuse(
    context,
    node,
    'unsupported-operands',
    `The operator ${negates ? '-' : '!'} is not supported on ${describeType(operand.type)}`,
  )
}

function lowerConditional(
  node: ts.ConditionalExpression,
  context: Context,
  expected?: ir.Type,
): ir.Expression {
  const settled = context.bindings.holds?.(node.condition)
  if (settled !== undefined)
    return lowerExpression(settled ? node.whenTrue : node.whenFalse, context, expected)
  const condition = lowerCondition(node.condition, context)
  if (isErrorCheck(node.condition, context))
    return lowerExpression(node.whenTrue, context, expected)
  const [first, second] = isNothing(node.whenTrue)
    ? [node.whenFalse, node.whenTrue]
    : [node.whenTrue, node.whenFalse]
  const scope = (value: ts.Expression) =>
    value === node.whenTrue ? guarded(context, node.condition) : context
  const one = lowerExpression(first, scope(first), expected)
  const other = lowerExpression(second, scope(second), expected ?? ir.optional(one.type))
  const [then, otherwise] = first === node.whenTrue ? [one, other] : [other, one]
  const type = commonType(then.type, otherwise.type)
  if (type) return { kind: 'conditional', condition, then, else: otherwise, type }
  throw refuse(
    context,
    node,
    'unsupported-operands',
    `Both results of ?: need the same type, and these are ${describeType(then.type)} and ${describeType(otherwise.type)}`,
  )
}

function lowerArray(
  node: ts.ArrayLiteralExpression,
  context: Context,
  expected?: ir.ArrayType,
): ir.Expression {
  const { checker } = context
  const written = checker.getTypeAtLocation(node)
  const type =
    expected ??
    [checker.getContextualType(node), written]
      .map((candidate) => candidate && supportedType(candidate, context))
      .find((candidate) => candidate?.kind === 'array')
  if (type?.kind !== 'array') {
    throw refuse(
      context,
      node,
      'unsupported-type',
      `The type ${checker.typeToString(written)} is not supported yet`,
    )
  }
  const [spread] = node.elements
  const set = spread && ts.isSpreadElement(spread) && spread.expression
  if (
    node.elements.length === 1 &&
    type.element.kind === 'string' &&
    set &&
    ts.isNewExpression(set) &&
    ts.isIdentifier(set.expression) &&
    set.expression.text === 'Set' &&
    isGlobal(set.expression, context) &&
    set.arguments?.length === 1
  ) {
    const rows = lowerExpression(set.arguments[0]!, context, type)
    return { kind: 'concat', parts: [conform(rows, type, set, context)], distinct: true, type }
  }
  const parts: ir.Expression[] = []
  let elements: ir.Expression[] = []
  const close = () => {
    if (elements.length > 0) parts.push({ kind: 'array', elements, type })
    elements = []
  }
  for (const element of node.elements) {
    if (ts.isSpreadElement(element)) {
      close()
      parts.push(conform(lowerExpression(element.expression, context), type, element, context))
    } else {
      elements.push(
        conform(
          lowerExpression(element, context, expected?.element),
          type.element,
          element,
          context,
        ),
      )
    }
  }
  if (!node.elements.some(ts.isSpreadElement)) return { kind: 'array', elements, type }
  close()
  return { kind: 'concat', parts, type }
}

function lowerObject(
  node: ts.ObjectLiteralExpression,
  context: Context,
  expected?: ir.ObjectType,
): ir.Expression {
  const { checker, models } = context
  const written = checker.getTypeAtLocation(node)
  const record = expected
    ? undefined
    : [checker.getContextualType(node), written]
        .map((candidate) => candidate && supportedType(candidate, context))
        .map((candidate) => candidate && ir.present(candidate))
        .find((candidate) => candidate?.kind === 'map' || candidate?.kind === 'object')
  if (record?.kind === 'map') return lowerRecord(node, context, record)
  const type =
    expected ??
    [checker.getContextualType(node), written]
      .map((candidate) => candidate && supportedType(candidate, context))
      .map((candidate) => candidate && ir.present(candidate))
      .find((candidate) => candidate?.kind === 'object')
  const model = type?.kind === 'object' ? models.named(type.name) : undefined
  if (type?.kind !== 'object' || !model) {
    throw refuse(
      context,
      node,
      'unsupported-type',
      'This object has no type the component declares: give it an interface',
    )
  }
  const values = new Map<string, ir.Expression>()
  for (const property of node.properties) {
    if (ts.isSpreadAssignment(property)) {
      const spread = lowerExpression(property.expression, context)
      const from = spread.type.kind === 'object' ? models.named(spread.type.name) : undefined
      if (!from || !isPlainRead(spread)) {
        throw refuse(
          context,
          property,
          'unsupported-expression',
          'An object spreads another that is read as it is, as in { ...task, done: true }',
        )
      }
      for (const field of from.fields) {
        if (!model.fields.some(({ name }) => name === field.name)) continue
        values.set(field.name, { kind: 'member', of: spread, name: field.name, type: field.type })
      }
      continue
    }
    const key =
      property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? property.name.text
        : undefined
    const fieldType = expected && model.fields.find((field) => field.name === key)?.type
    const value = ts.isPropertyAssignment(property)
      ? lowerExpression(property.initializer, context, fieldType)
      : ts.isShorthandPropertyAssignment(property)
        ? shorthand(property, context)
        : undefined
    const name = property.name
    if (!value || !name || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) {
      throw refuse(
        context,
        property,
        'unsupported-expression',
        'An object is written with a value for each of its fields, for now',
      )
    }
    values.set(name.text, value)
  }
  const fields = model.fields.flatMap((field) => {
    const value =
      values.get(field.name) ??
      (field.type.kind === 'optional' ? { kind: 'nothing', type: field.type } : undefined)
    return value ? [{ name: field.name, value: conform(value, field.type, node, context) }] : []
  })
  return { kind: 'object', fields, type }
}

function shorthand(node: ts.ShorthandPropertyAssignment, context: Context): ir.Expression {
  const symbol = context.checker.getShorthandAssignmentValueSymbol(node)
  const read = (symbol && context.locals.get(symbol)) ?? context.bindings.read(node.name)
  if (read) return read
  throw refuse(
    context,
    node,
    'unsupported-expression',
    `Write this field as ${node.name.text}: followed by its value`,
  )
}

/**
 * `of?.name` gives undefined when `of` is missing, and so does every read after it in the same
 * chain, as in `of?.name.length`: each of them reads through.
 */
function lowerMember(node: ts.PropertyAccessExpression, context: Context): ir.Expression {
  const error = caughtError(node.expression, context)
  if (error && node.name.text === 'message') return error
  const of = lowerExpression(node.expression, context)
  const name = node.name.text
  const chained = of.type.kind === 'optional' && ts.isOptionalChain(node)
  if (of.type.kind === 'optional' && !chained) {
    throw refuse(
      context,
      node.name,
      'unsupported-expression',
      `${node.expression.getText()} may be missing here: check it first, as in if (${node.expression.getText()}), or read it with ?.`,
    )
  }
  const owner = ir.present(of.type)
  if (name === 'length' && (owner.kind === 'array' || owner.kind === 'string')) {
    if (chained) {
      throw refuse(
        context,
        node.name,
        'unsupported-expression',
        `?.length is not supported yet: check that ${node.expression.getText()} is there first`,
      )
    }
    return { kind: 'length', of, type: { kind: 'integer' } }
  }
  const model = owner.kind === 'object' ? context.models.named(owner.name) : undefined
  const field = model?.fields.find((candidate) => candidate.name === name)
  if (field) {
    const type = chained ? ir.optional(field.type) : field.type
    return { kind: 'member', of, name, ...(chained && { optional: true as const }), type }
  }
  throw refuse(
    context,
    node.name,
    'unsupported-expression',
    `${name} is not supported on ${describeType(of.type)} yet`,
  )
}

function lowerCall(node: ts.CallExpression, context: Context): ir.Expression {
  const callee = node.expression
  if (isTranslation(node, context)) return lowerTranslation(node, context)
  const operation = catalogCall(node, context)
  if (operation) return operation
  const setting = lowerSetting(node, context)
  if (setting) return setting
  if (context.bindings.function(callee)) return lowerInvocation(node, context)
  if (
    ts.isPropertyAccessExpression(callee) &&
    (context.checker.isArrayType(context.checker.getTypeAtLocation(callee.expression)) ||
      (context.checker.isTupleType(context.checker.getTypeAtLocation(callee.expression)) &&
        (context.jsonEntry ||
          (ts.isIdentifier(callee.expression) &&
            context.stores?.catalogLength(callee.expression) !== undefined))))
  ) {
    return lowerArrayMethod(node, callee, context)
  }
  return lowerBuiltin(node, context) ?? lowerInvocation(node, context)
}

function lowerArrayMethod(
  node: ts.CallExpression,
  callee: ts.PropertyAccessExpression,
  context: Context,
): ir.Expression {
  const method = callee.name.text
  const unsupported = (message: string) =>
    refuse(context, callee.name, 'unsupported-expression', message)
  const optional = callee.questionDotToken ?? node.questionDotToken
  if (optional) throw refuse(context, optional, 'unsupported-operator', '?. is not supported yet')
  const of = lowerExpression(callee.expression, context)
  if (of.type.kind !== 'array') throw unsupported(`${method} is not supported here yet`)
  if (TRAVERSALS.has(method)) {
    return lowerTraversal(method as ir.TraversalMethod, of, of.type, node, context)
  }
  if (method === 'reduce') return lowerFold(of, of.type, node, context)
  if (method === 'includes' || method === 'indexOf') {
    return lowerSearch(method, of, of.type, node, context)
  }
  if (method === 'slice') return lowerSlice(of, node, context)
  if (method === 'toSorted') {
    const [given, extra] = node.arguments
    if (extra)
      throw unsupported('toSorted takes the function that compares two elements, and nothing else')
    const compare = lowerComparator(method, given, of.type.element, node, context)
    return { kind: 'sorted', of, compare, type: of.type }
  }
  if (FINDS.has(method)) return lowerFind(node, context)
  if (method === 'at') {
    const [written, extra] = node.arguments
    if (!written || extra || ts.isSpreadElement(written))
      throw unsupported('at takes the position of one element')
    const index = lowerExpression(written, context)
    if (!ir.isNumeric(index.type)) throw unsupported('at takes a numeric position')
    const element = of.type.element
    if (element.kind === 'optional')
      throw unsupported('at on an array whose elements may be missing is not supported yet')
    return { kind: 'at', of, index, type: { kind: 'optional', of: element } }
  }
  if (method === 'join') {
    const [written, extra] = node.arguments
    if (extra || (written && ts.isSpreadElement(written))) {
      throw unsupported('join takes the string to put between the elements, and nothing else')
    }
    const separator = written ? lowerExpression(written, context) : ir.text(',')
    if (separator.type.kind !== 'string')
      throw unsupported('join puts a string between the elements')
    return { kind: 'join', of, separator, type: { kind: 'string' } }
  }
  throw unsupported(
    method === 'pop' || method === 'shift'
      ? `${method} takes an element out as a statement of its own, for now: read the element first, as in items.at(${method === 'pop' ? '-1' : '0'})`
      : IN_PLACE.has(method)
        ? `${method} changes the array, so it is a statement of its own and gives nothing back, for now`
        : `${method} is not supported on an array yet`,
  )
}

/** A function written in place that only returns an expression, with the names it gives its parameters. */
function writtenFunction(given: ts.Node | undefined) {
  const written = inlineFunction(given)
  const result = written && soleResult(written)
  const names = (written?.parameters ?? []).map((parameter) =>
    !parameter.initializer && !parameter.dotDotDotToken && ts.isIdentifier(parameter.name)
      ? parameter.name
      : undefined,
  )
  return result && { result, names }
}

/** The function given to a method that hands it each element, and its position when it asks. */
function elementFunction(method: string, node: ts.CallExpression, context: Context) {
  const [given, extra] = node.arguments
  const written = writtenFunction(given)
  const [item, index] = written?.names ?? []
  const isNamed = written?.names.every((name) => name !== undefined) && written.names.length <= 2
  if (!written || extra || !item || !isNamed) {
    throw refuse(
      context,
      given ?? node,
      'unsupported-expression',
      `${method} takes a function written here that names the element, and its position when it needs it, and only returns an expression, for now`,
    )
  }
  return { result: written.result, item, index }
}

function lowerTraversal(
  method: ir.TraversalMethod,
  of: ir.Expression,
  { element }: ir.ArrayType,
  node: ts.CallExpression,
  context: Context,
): ir.Traversal {
  const { result, item, index } = elementFunction(method, node, context)
  const bound = declareLocal(context, item, element)
  const position = index && declareLocal(context, index, INTEGER)
  const body = method === 'map' ? lowerExpression(result, context) : lowerCondition(result, context)
  const type: ir.Type =
    method === 'map'
      ? { kind: 'array', element: body.type }
      : method === 'filter'
        ? of.type
        : method === 'findIndex'
          ? INTEGER
          : BOOLEAN
  return { kind: 'traverse', method, of, item: bound.name, index: position?.name, body, type }
}

/**
 * Without a value to start from, `reduce` starts from the first element and throws on an empty
 * array, so it is asked for one.
 */
function lowerFold(
  of: ir.Expression,
  { element }: ir.ArrayType,
  node: ts.CallExpression,
  context: Context,
): ir.Fold {
  const [given, first, extra] = node.arguments
  const written = inlineFunction(given)
  const result = written && soleResult(written)
  const names = (written?.parameters ?? []).map((parameter) =>
    !parameter.initializer && !parameter.dotDotDotToken && ts.isIdentifier(parameter.name)
      ? parameter.name
      : undefined,
  )
  const [total, item] = names
  if (!result || !total || !item || names.length !== 2 || extra) {
    throw refuse(
      context,
      given ?? node,
      'unsupported-expression',
      'reduce takes a function written here that names what the elements before came to and the element, and only returns an expression, and then the value to start from, for now',
    )
  }
  if (!first || ts.isSpreadElement(first)) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      'reduce needs the value to start from, which is what it gives for an empty array: without one it throws there',
    )
  }
  const initial = lowerExpression(first, context)
  if (initial.type.kind === 'array' || initial.type.kind === 'object') {
    throw refuse(
      context,
      first,
      'unsupported-expression',
      `reduce comes to a number, a string or a boolean for now, and this starts from ${describeType(initial.type)}`,
    )
  }
  const before = declareLocal(context, total, initial.type)
  const bound = declareLocal(context, item, element)
  const body = conform(lowerExpression(result, context), initial.type, result, context)
  return {
    kind: 'fold',
    of,
    initial,
    total: before.name,
    item: bound.name,
    body,
    type: initial.type,
  }
}

/** A call to `find` or `findLast`, which gives undefined when it finds nothing. */
export function isFind(node: ts.Expression, context: Context): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    FINDS.has(node.expression.name.text) &&
    context.checker.isArrayType(context.checker.getTypeAtLocation(node.expression.expression))
  )
}

/** JavaScript gives undefined when no element is accepted, and `??` gives the fallback for it. */
function lowerFind(node: ts.CallExpression, context: Context, otherwise?: ts.Expression): ir.Find {
  const callee = node.expression as ts.PropertyAccessExpression
  const method = callee.name.text as ir.Find['method']
  const optional = callee.questionDotToken ?? node.questionDotToken
  if (optional) throw refuse(context, optional, 'unsupported-operator', '?. is not supported yet')
  const of = lowerExpression(callee.expression, context)
  if (of.type.kind !== 'array') {
    throw refuse(
      context,
      callee.name,
      'unsupported-expression',
      `${method} is not supported here yet`,
    )
  }
  const { element } = of.type
  const { result, item, index } = elementFunction(method, node, context)
  const fallback =
    otherwise && conform(lowerExpression(otherwise, context, element), element, otherwise, context)
  const bound = declareLocal(context, item, element)
  const position = index && declareLocal(context, index, INTEGER)
  const body = lowerCondition(result, context)
  return {
    kind: 'find',
    method,
    of,
    item: bound.name,
    index: position?.name,
    body,
    ...(fallback ? { fallback, type: element } : { type: ir.optional(element) }),
  }
}

/**
 * How two elements of an array go in order. Without a function, JavaScript orders them as the
 * text they are written as, which is only taken for strings.
 */
export function lowerComparator(
  method: string,
  given: ts.Expression | undefined,
  element: ir.Type,
  node: ts.Node,
  context: Context,
): ir.Comparator | undefined {
  if (!given) {
    if (element.kind === 'string') return undefined
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${method} without a function orders the elements as text, which is supported for strings only, for now: give it one that compares two elements, as in (a, b) => a - b`,
    )
  }
  const written = writtenFunction(given)
  const [first, second] = written?.names ?? []
  if (!written || !first || !second || written.names.length !== 2) {
    throw refuse(
      context,
      given,
      'unsupported-expression',
      `${method} takes a function written here that names the two elements it compares and only returns a number, for now`,
    )
  }
  const one = declareLocal(context, first, element)
  const other = declareLocal(context, second, element)
  const body = lowerExpression(written.result, context)
  if (!ir.isNumeric(body.type)) {
    throw refuse(
      context,
      written.result,
      'unsupported-expression',
      `The function given to ${method} returns a number, and this is ${describeType(body.type)}`,
    )
  }
  return { first: one.name, second: other.name, body }
}

function lowerSearch(
  method: ir.Search['method'],
  of: ir.Expression,
  { element }: ir.ArrayType,
  node: ts.CallExpression,
  context: Context,
): ir.Search {
  const [value, from] = node.arguments
  if (!value || from || ts.isSpreadElement(value)) {
    throw refuse(
      context,
      from ?? node,
      'unsupported-expression',
      `${method} takes the value to look for and nothing else, for now`,
    )
  }
  if (element.kind === 'array') {
    throw refuse(
      context,
      node,
      'unsupported-operands',
      `${method} tells arrays apart by which array each one is, which is not supported yet`,
    )
  }
  return {
    kind: 'search',
    method,
    of,
    value: conform(lowerExpression(value, context), element, value, context),
    type: method === 'includes' ? BOOLEAN : INTEGER,
  }
}

function lowerInvocation(node: ts.CallExpression, context: Context): ir.Expression {
  const native = nativeCalled(node, context)
  if (native) {
    if (!native.result) {
      throw refuse(
        context,
        node,
        'unsupported-expression',
        `${native.name} gives nothing back to use here`,
      )
    }
    return {
      kind: 'invoke',
      function: native.name,
      native: true,
      arguments: lowerArguments(node, native, context),
      type: native.result,
    }
  }
  const own = context.bindings.function(node.expression)
  const called = own ?? sharedCalled(node, context)
  if (!called) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      'Only the functions of the component and of the .ts files it imports can be called for now',
    )
  }
  if (called.async) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${called.name} finishes later: await it in an async function`,
    )
  }
  if (!called.result) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${called.name} gives nothing back to use here`,
    )
  }
  return {
    kind: 'invoke',
    function: called.name,
    ...(!own && { shared: true as const }),
    arguments: lowerArguments(node, called, context),
    type: called.result,
  }
}

export function lowerArguments(
  node: ts.CallExpression,
  called: Signature,
  context: Context,
): ir.Expression[] {
  const [place] = node.arguments
  if (
    place &&
    ts.isObjectLiteralExpression(place) &&
    ts.isPropertyAccessExpression(node.expression) &&
    context.stores?.isRouter(node.expression.expression)
  )
    return [routeLocation(place, context)]
  const declared = context.checker.getResolvedSignature(node)?.declaration
  const last = declared && !ts.isJSDocSignature(declared) ? declared.parameters.at(-1) : undefined
  const restAt = last?.dotDotDotToken ? called.parameters.length - 1 : -1
  const rest = called.parameters[restAt]
  if (rest?.type.kind === 'array' && node.arguments.length >= restAt) {
    const given = node.arguments.slice(restAt)
    const [only] = given
    const element = rest.type.element
    const gathered: ir.Expression =
      only && given.length === 1 && ts.isSpreadElement(only)
        ? conform(lowerExpression(only.expression, context, rest.type), rest.type, only, context)
        : {
            kind: 'array',
            elements: given.map((argument) => {
              if (ts.isSpreadElement(argument)) {
                throw refuse(
                  context,
                  argument,
                  'unsupported-expression',
                  `${called.name} is given its values one by one, or an array spread on its own`,
                )
              }
              const value = lowerExpression(argument, context, element)
              return conform(value, element, argument, context)
            }),
            type: rest.type,
          }
    return [...positional(node.arguments.slice(0, restAt), called, context), gathered]
  }
  if (
    last?.initializer &&
    ts.isStringLiteral(last.initializer) &&
    node.arguments.length + 1 === called.parameters.length &&
    called.parameters.at(-1)?.type.kind === 'string'
  ) {
    return [...positional(node.arguments, called, context), ir.text(last.initializer.text)]
  }
  return positional(node.arguments, called, context)
}

/** The arguments of a call, each given to the parameter at its position. */
function positional(
  given: readonly ts.Expression[],
  called: Signature,
  context: Context,
): ir.Expression[] {
  return given.map((argument, position) => {
    const parameter = called.parameters[position]
    if (ts.isSpreadElement(argument) || !parameter) {
      throw refuse(
        context,
        argument,
        'unsupported-expression',
        `${called.name} takes one value for each of its parameters`,
      )
    }
    return conform(lowerExpression(argument, context), parameter.type, argument, context)
  })
}

/** `error instanceof Error`, which always holds for the error that a `catch` was given. */
function isErrorCheck(node: ts.Expression, context: Context): boolean {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
    caughtError(node.left, context) !== undefined &&
    ts.isIdentifier(node.right) &&
    node.right.text === 'Error'
  )
}

/** The message of the error that a `catch` was given, when that is what a node reads. */
export function caughtError(node: ts.Expression, context: Context): ir.LocalReference | undefined {
  let inner = node
  while (
    ts.isParenthesizedExpression(inner) ||
    ts.isAsExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  )
    inner = inner.expression
  if (!ts.isIdentifier(inner)) return undefined
  const symbol = context.checker.getSymbolAtLocation(inner)
  const declaration = symbol?.valueDeclaration
  if (declaration && ts.isParameter(declaration) && isCatchCallback(declaration.parent)) {
    return context.locals.get(symbol)
  }
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined
  return ts.isCatchClause(declaration.parent) ? context.locals.get(symbol) : undefined
}

/** The function given to `.catch(…)`, which is given the error. */
function isCatchCallback(node: ts.Node): boolean {
  const call = node.parent
  return (
    ts.isCallExpression(call) &&
    call.arguments[0] === node &&
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === 'catch'
  )
}

/** What an `await` waits for: a request, an async function, or a native that finishes later. */
export type Awaited =
  | { kind: 'fetch'; fetching: NonNullable<ReturnType<typeof lowerFetch>> }
  | { kind: 'function'; called: Signature; shared: boolean; call: ts.CallExpression }
  | { kind: 'native'; call: ts.CallExpression; native: ir.NativeFunction; permission?: string }

export function awaitedCall(
  node: ts.AwaitExpression | ts.CallExpression,
  context: Context,
): Awaited {
  let call: ts.Expression = ts.isAwaitExpression(node) ? node.expression : node
  while (ts.isParenthesizedExpression(call)) call = call.expression
  if (ts.isCallExpression(call)) {
    if (
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'pushForResult' &&
      context.stores?.isRouter(call.expression.expression) &&
      context.stores.routes.some((r) => r.native)
    ) {
      const arg = call.typeArguments?.[0]
      const resultKind =
        arg?.kind === ts.SyntaxKind.BooleanKeyword
          ? 'boolean'
          : arg?.kind === ts.SyntaxKind.NumberKeyword
            ? 'double'
            : arg?.kind === ts.SyntaxKind.StringKeyword ||
                (!arg && ts.isExpressionStatement(node.parent))
              ? 'string'
              : undefined
      if (!context.async || call.arguments.length !== 1 || !resultKind)
        throw refuse(
          context,
          call,
          'unsupported-route',
          'Await pushForResult with a single destination and a string, number or boolean result type',
        )
      const span = context.span(call)
      context.natives!.ensure(ir.routeWait(resultKind), span)
      const called = context.shared!.router('push', span, undefined, { resultKind })!
      return { kind: 'function', called, shared: true, call }
    }
    const fetching =
      lowerFetch(call, context) ??
      lowerAxios(call, context) ??
      (isWebFetch(call, context)
        ? webFetching(call, undefined, context)
        : lowerWebAnswer(call, node, context))
    const own = fetching ? undefined : context.bindings.function(call.expression)
    const called = fetching || own ? own : sharedCalled(call, context)
    if ((fetching || called?.async) && !context.async) {
      throw refuse(context, node, 'unsupported-expression', 'await is written in an async function')
    }
    if (fetching) return { kind: 'fetch', fetching }
    if (called?.async) return { kind: 'function', called, shared: !own, call }
  }
  if (!ts.isAwaitExpression(node)) {
    throw refuse(context, node, 'unsupported-expression', 'Await what finishes later')
  }
  return { kind: 'native', ...nativeAwaited(node, context) }
}

/** What an async function gives back as it is, `return load()`, which is waited for. */
export function isPending(node: ts.Expression, context: Context): node is ts.CallExpression {
  if (!context.async || !ts.isCallExpression(node)) return false
  const type = context.checker.getTypeAtLocation(node)
  return context.checker.getAwaitedType(type) !== type
}

export function lowerAwaited(
  node: ts.AwaitExpression | ts.CallExpression,
  context: Context,
): ir.Expression {
  const awaited = awaitedCall(node, context)
  const nothing = (name: string): never => {
    throw refuse(context, node, 'unsupported-expression', `${name} gives nothing back to use here`)
  }
  switch (awaited.kind) {
    case 'fetch': {
      const { type, ...request } = awaited.fetching
      return { kind: 'fetch', ...request, type: type ?? nothing('This request') }
    }
    case 'function': {
      const { called, call, shared } = awaited
      return {
        kind: 'invoke',
        function: called.name,
        ...(shared && { shared: true as const }),
        awaited: true,
        arguments: lowerArguments(call, called, context),
        type: called.result ?? nothing(called.name),
      }
    }
    case 'native': {
      const { call, native, permission } = awaited
      return {
        kind: 'invoke',
        function: native.name,
        native: true,
        awaited: true,
        arguments:
          permission === undefined ? lowerArguments(call, native, context) : [ir.text(permission)],
        type: native.result ?? nothing(native.name),
      }
    }
  }
}
