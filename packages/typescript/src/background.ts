import ts from 'typescript'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { refuse, type Context } from './lower/context.js'
import { lowerBody } from './lower/statement.js'

export const BACKGROUND_MODULE = '@getcortexlabs/mavis-compiler/background'

const SHAPE =
  'onBackgroundRefresh takes how often, in minutes, and what to do: onBackgroundRefresh(30, async () => { … })'
const OFTEN = 'Android runs work in the background every 15 minutes at the most often'

/** Whether a call is `onBackgroundRefresh(…)` of the background module. */
export function isOnBackground(node: ts.Expression, c: Context): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false
  const declaration = c.checker.getSymbolAtLocation(node.expression)?.declarations?.[0]
  if (!declaration || !ts.isImportSpecifier(declaration)) return false
  const source = declaration.parent.parent.parent.moduleSpecifier
  return (
    ts.isStringLiteral(source) &&
    source.text === BACKGROUND_MODULE &&
    (declaration.propertyName ?? declaration.name).text === 'onBackgroundRefresh'
  )
}

/**
 * `onBackgroundRefresh(30, async () => { … })`: what the app does when the system wakes it in the
 * background, as an async function of the component, which the app calls with no screen shown.
 */
export function lowerBackground(
  call: ts.CallExpression,
  c: Context,
): { declaration: ir.FunctionDeclaration; minutes: number } {
  const [every, handler, ...others] = call.arguments
  if (!every || !handler || others.length) throw refuse(c, call, 'unsupported-background', SHAPE)
  if (!ts.isNumericLiteral(every) || !Number.isInteger(Number(every.text)))
    throw refuse(c, every, 'unsupported-background', SHAPE)
  const minutes = Number(every.text)
  if (minutes < 15) throw refuse(c, every, 'unsupported-background', OFTEN)
  const span = c.span(call)
  const named = ts.isIdentifier(handler) ? c.bindings.function(handler) : undefined
  let body: ir.Statement[]
  if (named) {
    if (named.parameters.length) throw refuse(c, handler, 'unsupported-background', SHAPE)
    body = [
      {
        kind: 'call',
        function: named.name,
        arguments: [],
        ...(named.async && { awaited: true as const }),
        span: c.span(handler),
      },
    ]
  } else {
    const isFunction = ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)
    if (!isFunction || handler.asteriskToken || handler.parameters.length)
      throw refuse(c, handler, 'unsupported-background', SHAPE)
    const isAsync = !!handler.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
    body = lowerBody(handler.body, { ...c, result: undefined, async: isAsync })
  }
  return {
    declaration: {
      name: ir.BACKGROUND,
      async: true,
      parameters: [],
      result: undefined,
      body,
      span,
    },
    minutes,
  }
}
