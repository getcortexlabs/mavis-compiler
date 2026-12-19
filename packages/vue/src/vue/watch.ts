import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  declareLocal,
  getterResult,
  lowerBody,
  lowerExpression,
  lowerType,
  refuse,
  type Context,
  namedFunction,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import type { ComponentBindings } from './bindings.js'

type Inline = ts.ArrowFunction | ts.FunctionExpression

interface Options {
  immediate: boolean
  deep: boolean
}

/** What a callback calls the value of each source, by the source's position. */
interface Callback {
  values: (string | undefined)[]
  previous: (string | undefined)[]
  body: ir.Statement[]
}

const FLAGS = new Set([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword])

export function lowerWatcher(
  call: ts.CallExpression,
  bindings: ComponentBindings,
  context: Context,
): ir.Watcher {
  const unsupported = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-watch', message)

  const [watched, run, written, extra] = call.arguments
  if (!watched || !run || extra) {
    throw unsupported(call, 'watch takes a source, a callback and its options')
  }
  const isSeveral = ts.isArrayLiteralExpression(watched)
  const options = readOptions(written, context)

  const source = (node: ts.Expression): ir.Expression => {
    const getter = getterResult(node)
    const read =
      bindings.ref(node) ??
      (ts.isIdentifier(node) ? context.stores?.of(node) : undefined) ??
      (getter && lowerExpression(getter, context))
    if (!read) {
      throw unsupported(node, 'watch needs a ref, a computed value or a getter as its source')
    }
    if (ir.holdsObjects(read.type)) {
      throw unsupported(
        node,
        'Watching an object is not supported yet: watch one of its fields with a getter',
      )
    }
    if (read.type.kind === 'array' && !options.deep) {
      throw unsupported(
        node,
        'Without deep: true a watcher only sees an array being replaced, which is not supported yet',
      )
    }
    return read
  }

  const named = (parameter: ts.ParameterDeclaration | undefined): ts.Identifier[] => {
    if (!parameter) return []
    const { name } = parameter
    const isPlain = !parameter.initializer && !parameter.dotDotDotToken
    if (isPlain && !isSeveral && ts.isIdentifier(name)) return [name]
    const elements = isPlain && isSeveral && ts.isArrayBindingPattern(name) ? name.elements : []
    const names = elements.flatMap((element) =>
      ts.isBindingElement(element) && ts.isIdentifier(element.name) && !element.initializer
        ? [element.name]
        : [],
    )
    if (names.length > 0 && names.length === elements.length) return names
    throw unsupported(
      parameter,
      isSeveral
        ? 'With several sources, a watch callback names their values as [first, second]'
        : 'A watch callback can only name its parameters for now',
    )
  }

  const callback = (node: ts.Expression): Callback => {
    const byName = calling(node, bindings, context)
    if (byName) return { values: [], previous: [], body: byName }
    if (!isInline(node) || node.parameters.length > 2) {
      throw unsupported(
        node,
        'A watch callback takes the new value and the previous one, and cannot be async yet',
      )
    }
    const [after, before] = node.parameters
    if (before && options.immediate) {
      throw unsupported(
        before,
        'With immediate, the first run has no previous value, which is not supported yet',
      )
    }
    const bound = (parameter: ts.ParameterDeclaration | undefined) =>
      named(parameter).map((name) => {
        const type = lowerType(context.checker.getTypeAtLocation(name), name, context)
        if (parameter === before && type.kind === 'array') {
          throw unsupported(
            name,
            'A change inside an array gives the same array as both values, so its previous value is not supported',
          )
        }
        return declareLocal(context, name, type).name
      })
    return { values: bound(after), previous: bound(before), body: lowerBody(node.body, context) }
  }

  const { values, previous, body } = callback(run)
  const sources = (isSeveral ? [...watched.elements] : [watched]).map((node, position) => ({
    source: source(node),
    value: values[position],
    previous: previous[position],
  }))
  return { sources, immediate: options.immediate, body, span: context.span(call) }
}

export function lowerWatchEffect(
  call: ts.CallExpression,
  bindings: ComponentBindings,
  context: Context,
): ir.Effect {
  const [run, extra] = call.arguments
  if (!run || extra) {
    throw refuse(
      context,
      call,
      'unsupported-watch',
      'watchEffect takes one function and no options, for now',
    )
  }
  const byName = calling(run, bindings, context)
  if (byName) return { body: byName, span: context.span(call) }
  if (!isInline(run) || run.parameters.length > 0) {
    throw refuse(
      context,
      run,
      'unsupported-watch',
      'watchEffect takes a function without parameters, which cannot be async yet',
    )
  }
  return { body: lowerBody(run.body, context), span: context.span(call) }
}

/** The call that a callback given by name stands for. Vue hands it values that it cannot take. */
function calling(
  node: ts.Expression,
  bindings: ComponentBindings,
  context: Context,
): ir.Statement[] | undefined {
  const called = bindings.function(node) ?? namedFunction(node, context)
  if (!called) return undefined
  if (called.parameters.length > 0) {
    throw refuse(
      context,
      node,
      'unsupported-watch',
      `${called.name} takes parameters: call it from a function written here`,
    )
  }
  const shared = 'shared' in called && called.shared === true
  return [
    {
      kind: 'call',
      function: called.name,
      ...(shared ? { shared: true as const } : {}),
      arguments: [],
      span: context.span(node),
    },
  ]
}

function isInline(node: ts.Expression): node is Inline {
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return false
  const isAsync = node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
  return !isAsync && !node.asteriskToken
}

function readOptions(node: ts.Expression | undefined, context: Context): Options {
  const options: Options = { immediate: false, deep: false }
  if (!node) return options
  if (!ts.isObjectLiteralExpression(node)) {
    throw refuse(
      context,
      node,
      'unsupported-watch',
      'The options of watch have to be written as an object',
    )
  }
  for (const property of node.properties) {
    const name = ts.isPropertyAssignment(property) ? property.name.getText() : undefined
    const flag = ts.isPropertyAssignment(property) ? property.initializer.kind : undefined
    // Changes already run in SwiftUI onChange or Compose LaunchedEffect after the update.
    // Vue's immediate invocation still runs on creation, even with flush: 'post'.
    if (
      name === 'flush' &&
      ts.isPropertyAssignment(property) &&
      ts.isStringLiteralLike(property.initializer) &&
      property.initializer.text === 'post'
    )
      continue
    if ((name !== 'immediate' && name !== 'deep') || !flag || !FLAGS.has(flag)) {
      throw refuse(
        context,
        property,
        'unsupported-watch',
        'Use boolean immediate or deep, or flush: "post" in a component watch',
      )
    }
    options[name] = flag === ts.SyntaxKind.TrueKeyword
  }
  return options
}
