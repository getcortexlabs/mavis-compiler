import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { isGlobal } from './builtin.js'
import { declareLocal, type Context } from './context.js'
import { lowerExpression } from './expression.js'
import { inlineFunction, soleResult } from './getter.js'

function receiver(call: ts.Node | undefined, name: string, count: number) {
  if (
    call &&
    ts.isCallExpression(call) &&
    !call.questionDotToken &&
    ts.isPropertyAccessExpression(call.expression) &&
    !call.expression.questionDotToken &&
    call.expression.name.text === name &&
    call.arguments.length === count
  )
    return call.expression.expression
}

function parameter(fn: ReturnType<typeof inlineFunction>) {
  const param = fn?.parameters[0]
  if (
    param &&
    fn?.parameters.length === 1 &&
    !param.initializer &&
    !param.dotDotDotToken &&
    ts.isIdentifier(param.name)
  )
    return param.name
}
function same(node: ts.Node | undefined, expected: ts.Identifier, context: Context) {
  const symbol = context.checker.getSymbolAtLocation(expected)
  return (
    !!symbol &&
    !!node &&
    ts.isIdentifier(node) &&
    context.checker.getSymbolAtLocation(node) === symbol
  )
}

/** Recognize a one-argument search key without making arbitrary regexes or closures executable. */
export function searchHelper(decl: ts.VariableDeclaration, context: Context) {
  const fn = inlineFunction(decl.initializer)
  const arg = parameter(fn)
  if (!fn || !arg || !ts.isIdentifier(decl.name)) return false
  const replace = receiver(soleResult(fn), 'toLowerCase', 0)
  if (!replace || !ts.isCallExpression(replace)) return false
  const normalize = receiver(replace, 'replace', 2)
  const [pattern, replacement] = replace.arguments
  if (
    !normalize ||
    !ts.isCallExpression(normalize) ||
    !pattern ||
    pattern.getText() !== String.raw`/[\u0300-\u036f]/g` ||
    !replacement ||
    !ts.isStringLiteral(replacement) ||
    replacement.text !== ''
  )
    return false
  const form = normalize.arguments[0]
  if (
    !form ||
    !ts.isStringLiteral(form) ||
    form.text !== 'NFD' ||
    !same(receiver(normalize, 'normalize', 1), arg, context)
  )
    return false
  const symbol = context.checker.getSymbolAtLocation(decl.name)
  if (!symbol) return false
  ;(context.folds ??= new Set()).add(symbol)
  return true
}

/** A read-only string index. Both targets keep the last row when keys repeat. */
export function catalogIndex(node: ts.Expression, context: Context): ir.Traversal | undefined {
  if (
    !ts.isNewExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== 'Map' ||
    !isGlobal(node.expression, context) ||
    node.arguments?.length !== 1
  )
    return
  const map = node.arguments[0]!
  const rows = receiver(map, 'map', 1)
  if (!rows || !ts.isCallExpression(map)) return
  const fn = inlineFunction(map.arguments[0]),
    item = parameter(fn)
  const pair = fn && soleResult(fn)
  if (
    !item ||
    !pair ||
    !ts.isArrayLiteralExpression(pair) ||
    pair.elements.length !== 2 ||
    !same(pair.elements[1], item, context)
  )
    return
  const key = pair.elements[0]!
  if (
    !ts.isPropertyAccessExpression(key) ||
    key.questionDotToken ||
    !same(key.expression, item, context)
  )
    return
  const of = lowerExpression(rows, context)
  if (of.type.kind !== 'array' || of.type.element.kind !== 'object') return
  const bound = declareLocal(context, item, of.type.element)
  const body = lowerExpression(key, context)
  if (body.type.kind !== 'string') return
  return {
    kind: 'traverse',
    method: 'indexBy',
    item: bound.name,
    of,
    index: undefined,
    body,
    type: { kind: 'map', value: of.type.element },
  }
}

export function catalogCall(node: ts.CallExpression, context: Context): ir.Expression | undefined {
  const callee = node.expression
  if (ts.isIdentifier(callee) && context.folds && node.arguments.length === 1) {
    const symbol = context.checker.getSymbolAtLocation(callee)
    if (symbol && context.folds.has(symbol)) {
      const of = lowerExpression(node.arguments[0]!, context)
      if (of.type.kind === 'string')
        return { kind: 'rewrite', method: 'searchFold', of, type: { kind: 'string' } }
    }
  }
  const keys = receiver(node, 'flatMap', 1)
  if (!keys) return
  const fn = inlineFunction(node.arguments[0]),
    param = parameter(fn)
  if (!param || !fn || !ts.isBlock(fn.body) || fn.body.statements.length !== 2) return
  const [first, last] = fn.body.statements
  if (
    !first ||
    !ts.isVariableStatement(first) ||
    !(first.declarationList.flags & ts.NodeFlags.Const) ||
    first.declarationList.declarations.length !== 1 ||
    !last ||
    !ts.isReturnStatement(last)
  )
    return
  const binding = first.declarationList.declarations[0]!
  const map = receiver(binding.initializer, 'get', 1)
  if (
    !ts.isIdentifier(binding.name) ||
    !map ||
    !ts.isIdentifier(map) ||
    !binding.initializer ||
    !ts.isCallExpression(binding.initializer) ||
    !same(binding.initializer.arguments[0], param, context)
  )
    return
  const result = last.expression
  if (
    !result ||
    !ts.isConditionalExpression(result) ||
    !same(result.condition, binding.name, context) ||
    !ts.isArrayLiteralExpression(result.whenTrue) ||
    result.whenTrue.elements.length !== 1 ||
    !same(result.whenTrue.elements[0], binding.name, context) ||
    !ts.isArrayLiteralExpression(result.whenFalse) ||
    result.whenFalse.elements.length
  )
    return
  const symbol = context.checker.getSymbolAtLocation(map)
  const index = symbol && context.variables.get(symbol)?.value
  if (index?.kind !== 'traverse' || index.method !== 'indexBy' || index.type.kind !== 'map') return
  const of = lowerExpression(keys, context)
  if (of.type.kind !== 'array' || of.type.element.kind !== 'string') return
  const key = declareLocal(context, param, of.type.element)
  const body: ir.Lookup = {
    kind: 'lookup',
    of: lowerExpression(map, context),
    key,
    type: { kind: 'optional', of: index.type.value },
  }
  return {
    kind: 'traverse',
    of,
    method: 'compactMap',
    item: key.name,
    index: undefined,
    body,
    type: { kind: 'array', element: index.type.value },
  }
}
