import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { declareLocal, refuse, type Context } from './context.js'
import { lowerCondition, lowerExpression } from './expression.js'
import { inlineFunction, soleResult } from './getter.js'
import { conform, isStandard, supportedType } from './type.js'

const raw = { kind: 'json' } as const
const bool = { kind: 'boolean' } as const
const text = { kind: 'string' } as const

export function builtinCall(
  node: ts.Node,
  owner: string,
  method: string,
  context: Context,
): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
  const item = node.expression.expression
  return (
    ts.isIdentifier(item) &&
    item.text === owner &&
    node.expression.name.text === method &&
    isStandard(context.checker.getSymbolAtLocation(item))
  )
}

function read(of: ir.Expression, operation: ir.JsonRead['operation'], type: ir.Type): ir.JsonRead {
  return { kind: 'json', of, operation, type }
}

/** A parse result is deliberately distinct from an arbitrary TypeScript any or unknown. */
export function parsedLocal(node: ts.VariableDeclaration, context: Context): ir.Let | undefined {
  const call = node.initializer
  if (
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(node.name) ||
    !builtinCall(call, 'JSON', 'parse', context)
  )
    return
  if (
    !context.catching ||
    call.arguments.length !== 1 ||
    !ts.isVariableDeclarationList(node.parent) ||
    !(node.parent.flags & ts.NodeFlags.Const) ||
    (node.type && node.type.kind !== ts.SyntaxKind.UnknownKeyword)
  )
    throw refuse(
      context,
      call,
      'unsupported-json',
      'Read JSON.parse(text) into a const inside try/catch, then check its fields',
    )
  const source = lowerExpression(call.arguments[0]!, context)
  if (source.type.kind !== 'string')
    throw refuse(context, call, 'unsupported-json', 'JSON.parse needs a string')
  declareLocal(context, node.name, raw)
  return {
    kind: 'let',
    name: node.name.text,
    type: raw,
    value: read(source, 'parse', raw),
    mutable: false,
    span: context.span(node),
  }
}

function source(node: ts.Expression, context: Context): ir.Expression | undefined {
  if (ts.isIdentifier(node)) {
    const symbol = context.checker.getSymbolAtLocation(node)
    const value = symbol && context.locals.get(symbol)
    if (value?.type.kind === 'json') return value
  }
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const of = source(node.expression, context)
    if (of) return { ...read(of, 'field', raw), field: node.name.text }
  }
  return
}

export type Guard = 'text' | 'number' | 'flag' | 'array'

function guard(
  node: ts.Expression,
  context: Context,
): { value: ts.Expression; kind: Guard } | undefined {
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    ts.isTypeOfExpression(node.left) &&
    ts.isStringLiteralLike(node.right)
  ) {
    const kind =
      node.right.text === 'string'
        ? 'text'
        : node.right.text === 'number'
          ? 'number'
          : node.right.text === 'boolean'
            ? 'flag'
            : undefined
    if (kind) return { value: node.left.expression, kind }
  }
  if (ts.isCallExpression(node) && node.arguments.length === 1) {
    const value = node.arguments[0]!
    if (builtinCall(node, 'Array', 'isArray', context)) return { value, kind: 'array' }
    if (
      builtinCall(node, 'Number', 'isFinite', context) ||
      builtinCall(node, 'Number', 'isInteger', context)
    )
      return { value, kind: 'number' }
  }
  return
}

/** Positive, dominating guards on the same immutable parse result, including its direct fields. */
export function guarded(context: Context, test: ts.Expression): Context {
  if (ts.isParenthesizedExpression(test)) return guarded(context, test.expression)
  if (
    ts.isBinaryExpression(test) &&
    test.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  )
    return guarded(guarded(context, test.left), test.right)
  const checked = guard(test, context)
  if (!checked || !source(checked.value, context)) return context
  const field = ts.isPropertyAccessExpression(checked.value) ? checked.value.name.text : undefined
  const id = ts.isPropertyAccessExpression(checked.value) ? checked.value.expression : checked.value
  const symbol = context.checker.getSymbolAtLocation(id)
  if (!symbol) return context
  const guards = new Map(context.jsonGuards)
  guards.set(symbol, new Map(guards.get(symbol)).set(field, checked.kind))
  return { ...context, jsonGuards: guards }
}

function known(node: ts.Expression, context: Context): Guard | undefined {
  if (!context.jsonGuards) return
  const field = ts.isPropertyAccessExpression(node) ? node.name.text : undefined
  const id = ts.isPropertyAccessExpression(node) ? node.expression : node
  if (!ts.isIdentifier(id)) return
  const symbol = context.checker.getSymbolAtLocation(id)
  return symbol && context.jsonGuards.get(symbol)?.get(field)
}

/** Filter out nonstrings before passing a typed item to the rest of the predicate. A second
 * callback argument would observe the old indices, so this optimization only accepts one. */
function strings(
  call: ts.CallExpression,
  of: ir.Expression,
  context: Context,
): ir.Expression | undefined {
  const callback = inlineFunction(call.arguments[0])
  const item = callback?.parameters[0]
  const result = callback && soleResult(callback)
  if (
    !callback ||
    !item ||
    !result ||
    !ts.isIdentifier(item.name) ||
    item.initializer ||
    item.dotDotDotToken ||
    callback.parameters.length !== 1 ||
    call.arguments.length !== 1
  )
    return
  const chain =
    ts.isBinaryExpression(result) &&
    result.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      ? result
      : undefined
  const checked = guard(chain?.left ?? result, context)
  if (
    checked?.kind !== 'text' ||
    !ts.isIdentifier(checked.value) ||
    context.checker.getSymbolAtLocation(checked.value) !==
      context.checker.getSymbolAtLocation(item.name)
  )
    return
  const type: ir.ArrayType = { kind: 'array', element: text }
  const values = read(of, 'strings', type)
  if (!chain) return values
  const scope = { ...context, locals: new Map(context.locals) }
  declareLocal(scope, item.name, text)
  return {
    kind: 'traverse',
    method: 'filter',
    of: values,
    item: item.name.text,
    index: undefined,
    body: lowerCondition(chain.right, scope),
    type,
  }
}

export function jsonExpression(node: ts.Expression, context: Context): ir.Expression | undefined {
  if (ts.isAsExpression(node)) return jsonEntries(node, context)
  if (ts.isTypeOfExpression(node)) {
    const value = source(node.expression, context)
    if (value) return read(value, 'typeOf', text)
    if (
      (context.jsonEntry || context.stores?.nativeScript) &&
      (ts.isIdentifier(node.expression) || ts.isPropertyAccessExpression(node.expression))
    ) {
      const { type } = lowerExpression(node.expression, context)
      if (type.kind === 'string' || type.kind === 'boolean') return ir.text(type.kind)
      if (ir.isNumeric(type)) return ir.text('number')
    }
  }
  if (ts.isCallExpression(node) && node.arguments.length === 1) {
    if (context.stores?.nativeScript && builtinCall(node, 'JSON', 'stringify', context)) {
      const held = lowerExpression(node.arguments[0]!, context)
      if (held.type.kind === 'object') return read(held, 'encodeModel', text)
    }
    const value = source(node.arguments[0]!, context)
    if (value) {
      if (builtinCall(node, 'Array', 'isArray', context)) return read(value, 'isArray', bool)
      if (builtinCall(node, 'Number', 'isFinite', context)) return read(value, 'finite', bool)
      if (builtinCall(node, 'Number', 'isInteger', context)) return read(value, 'integer', bool)
    }
    if (
      context.jsonEntry &&
      builtinCall(node, 'Array', 'isArray', context) &&
      ts.isIdentifier(node.arguments[0]!) &&
      lowerExpression(node.arguments[0]!, context).type.kind === 'array'
    )
      return { kind: 'literal', value: true, type: bool }
    if (
      builtinCall(node, 'Number', 'isInteger', context) ||
      builtinCall(node, 'Number', 'isFinite', context)
    ) {
      const arg = lowerExpression(node.arguments[0]!, context)
      if (ir.isNumeric(arg.type))
        return read(
          arg,
          builtinCall(node, 'Number', 'isInteger', context) ? 'whole' : 'finiteNumber',
          bool,
        )
    }
    const called = node.expression
    if (
      ts.isPropertyAccessExpression(called) &&
      called.name.text === 'filter' &&
      known(called.expression, context) === 'array'
    ) {
      const of = source(called.expression, context)
      if (of) return strings(node, of, context)
    }
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const value = source(node.operand, context)
    if (value) return { kind: 'not', operand: read(value, 'truthy', bool), type: bool }
  }
  if (ts.isPropertyAccessExpression(node) || ts.isIdentifier(node)) {
    const kind = known(node, context)
    const value = source(node, context)
    if (!value) return
    if (kind && kind !== 'array')
      return read(
        value,
        kind,
        kind === 'number' ? { kind: 'double' } : kind === 'text' ? text : bool,
      )
    throw refuse(
      context,
      node,
      'unsupported-json',
      'Check a parsed JSON value with typeof, Number.isFinite or Array.isArray before reading it',
    )
  }
  return
}

function trailingLimit(call: ts.CallExpression): number | undefined {
  const n = call.arguments[0]
  if (
    call.arguments.length !== 1 ||
    !n ||
    !ts.isPrefixUnaryExpression(n) ||
    n.operator !== ts.SyntaxKind.MinusToken ||
    !ts.isNumericLiteral(n.operand)
  )
    return
  const limit = Number(n.operand.text)
  return Number.isSafeInteger(limit) && limit > 0 && limit <= 2147483647 ? limit : undefined
}

/** Object.fromEntries([...Object.entries(record).filter(([k]) => k !== id), [id, value]].slice(-n)).
 * Only remove a key when it is the very same binding the next entry inserts. */
export function refreshRecord(
  node: ts.CallExpression,
  context: Context,
): ir.RecordLiteral | undefined {
  const slice = node.arguments[0]
  if (
    node.arguments.length !== 1 ||
    !slice ||
    !ts.isCallExpression(slice) ||
    !ts.isPropertyAccessExpression(slice.expression) ||
    slice.expression.name.text !== 'slice'
  )
    return
  const limit = trailingLimit(slice)
  const list = slice.expression.expression
  if (!limit || !ts.isArrayLiteralExpression(list) || list.elements.length !== 2) return
  const [spread, pair] = list.elements
  if (
    !spread ||
    !ts.isSpreadElement(spread) ||
    !pair ||
    !ts.isArrayLiteralExpression(pair) ||
    pair.elements.length !== 2
  )
    return
  const [key, written] = pair.elements
  const filter = spread.expression
  if (
    !key ||
    !ts.isIdentifier(key) ||
    !written ||
    ts.isSpreadElement(written) ||
    !ts.isCallExpression(filter) ||
    filter.arguments.length !== 1 ||
    !ts.isPropertyAccessExpression(filter.expression) ||
    filter.expression.name.text !== 'filter'
  )
    return
  const entries = filter.expression.expression
  if (
    !ts.isCallExpression(entries) ||
    !builtinCall(entries, 'Object', 'entries', context) ||
    entries.arguments.length !== 1
  )
    return
  const fn = inlineFunction(filter.arguments[0])
  const arg = fn?.parameters[0]
  if (
    !fn ||
    !arg ||
    fn.parameters.length !== 1 ||
    arg.initializer ||
    arg.dotDotDotToken ||
    !ts.isArrayBindingPattern(arg.name) ||
    arg.name.elements.length !== 1
  )
    return
  const element = arg.name.elements[0]
  const condition = soleResult(fn)
  const symbol = (n: ts.Node) => context.checker.getSymbolAtLocation(n)
  if (
    !element ||
    !ts.isBindingElement(element) ||
    !ts.isIdentifier(element.name) ||
    element.initializer ||
    element.dotDotDotToken ||
    !condition ||
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    !ts.isIdentifier(condition.left) ||
    !ts.isIdentifier(condition.right) ||
    !symbol(key) ||
    symbol(key) !== symbol(condition.right) ||
    !symbol(element.name) ||
    symbol(element.name) !== symbol(condition.left)
  )
    return
  const of = lowerExpression(entries.arguments[0]!, context)
  const id = lowerExpression(key, context)
  if (of.type.kind !== 'map' || id.type.kind !== 'string') return
  const value = conform(
    lowerExpression(written, context, of.type.value),
    of.type.value,
    written,
    context,
  )
  return {
    kind: 'record',
    entries: [{ spread: of }, { key: id, value }],
    refreshLimit: limit,
    type: of.type,
  }
}

/** Decode a typed record one entry at a time. The assertion supplies a decoder, not
 * permission to cast unchecked JSON to a model. Run the source predicate on each result. */
function jsonEntries(node: ts.AsExpression, context: Context): ir.JsonEntries | undefined {
  const call = node.expression
  if (
    !ts.isCallExpression(call) ||
    !builtinCall(call, 'Object', 'fromEntries', context) ||
    call.arguments.length !== 1
  )
    return
  const type = supportedType(context.checker.getTypeAtLocation(node.type), context)
  if (type?.kind !== 'map') return
  let filter = call.arguments[0]!
  let limit: number | undefined
  if (
    ts.isCallExpression(filter) &&
    ts.isPropertyAccessExpression(filter.expression) &&
    filter.expression.name.text === 'slice'
  ) {
    limit = trailingLimit(filter)
    if (!limit) return
    filter = filter.expression.expression
  }
  if (
    !ts.isCallExpression(filter) ||
    !ts.isPropertyAccessExpression(filter.expression) ||
    filter.expression.name.text !== 'filter' ||
    filter.arguments.length !== 1
  )
    return
  const entries = filter.expression.expression
  if (
    !ts.isCallExpression(entries) ||
    !builtinCall(entries, 'Object', 'entries', context) ||
    entries.arguments.length !== 1
  )
    return
  const of = source(entries.arguments[0]!, context)
  if (of?.kind !== 'local') return
  const fn = inlineFunction(filter.arguments[0])
  const pair = fn?.parameters[0]
  if (
    !pair ||
    !fn ||
    fn.parameters.length !== 1 ||
    pair.initializer ||
    pair.dotDotDotToken ||
    !ts.isArrayBindingPattern(pair.name) ||
    pair.name.elements.length !== 2
  )
    return
  const [key, item] = pair.name.elements
  if (
    !key ||
    !item ||
    !ts.isBindingElement(key) ||
    !ts.isBindingElement(item) ||
    key.initializer ||
    item.initializer ||
    key.dotDotDotToken ||
    item.dotDotDotToken ||
    !ts.isIdentifier(key.name) ||
    !ts.isIdentifier(item.name)
  )
    return
  const scope = {
    ...context,
    jsonEntry: true,
    locals: new Map(context.locals),
    aliases: new Map(context.aliases),
  }
  declareLocal(scope, key.name, text)
  const element = declareLocal(scope, item.name, type.value)
  const locals: ir.JsonEntries['locals'] = []
  let result: ts.Expression | undefined
  if (ts.isBlock(fn.body)) {
    const last = fn.body.statements.at(-1)
    if (!last || !ts.isReturnStatement(last)) return
    result = last.expression
    for (const statement of fn.body.statements.slice(0, -1)) {
      if (
        !ts.isVariableStatement(statement) ||
        !(statement.declarationList.flags & ts.NodeFlags.Const)
      )
        return
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer
        if (!init || !ts.isIdentifier(declaration.name)) return
        const symbol = context.checker.getSymbolAtLocation(declaration.name)
        if (
          ts.isAsExpression(init) &&
          ts.isIdentifier(init.expression) &&
          symbol &&
          context.checker.getSymbolAtLocation(init.expression) ===
            context.checker.getSymbolAtLocation(item.name)
        ) {
          const cast = supportedType(context.checker.getTypeAtLocation(init.type), context)
          if (!cast || !ir.sameType(cast, type.value)) return
          scope.aliases.set(symbol, element)
        } else {
          const value = lowerExpression(init, scope)
          if (value.kind !== 'find') return
          locals.push({ name: declaration.name.text, value })
          declareLocal(scope, declaration.name, value.type)
        }
      }
    }
  } else result = fn.body
  if (!result) return
  const predicate = lowerCondition(result, scope)
  return {
    kind: 'jsonEntries',
    of,
    key: key.name.text,
    item: item.name.text,
    locals,
    predicate,
    ...(limit && { limit }),
    type,
  }
}
