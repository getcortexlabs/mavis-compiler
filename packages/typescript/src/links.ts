import ts from 'typescript'
import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { declareLocal, refuse, type Context } from './lower/context.js'
import { lowerBody } from './lower/statement.js'

export const LINKS_MODULE = '@getcortexlabs/mavis-compiler/links'

const STRING: ir.Type = { kind: 'string' }
const LINK =
  'onLink takes what opens a link, as onLink((url) => { … }) or onLink(open) with function open(url: string)'

/** Whether a call is `onLink(…)` of the links module, and not a function of the same name. */
export function isOnLink(node: ts.Expression, c: Context): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false
  const declaration = c.checker.getSymbolAtLocation(node.expression)?.declarations?.[0]
  if (!declaration || !ts.isImportSpecifier(declaration)) return false
  const source = declaration.parent.parent.parent.moduleSpecifier
  return (
    ts.isStringLiteral(source) &&
    source.text === LINKS_MODULE &&
    (declaration.propertyName ?? declaration.name).text === 'onLink'
  )
}

/** `onLink((url) => …)`: what the app does with a link that opens it, given its whole URL. */
export function lowerLink(call: ts.CallExpression, c: Context): ir.Handler {
  const [handler, ...others] = call.arguments
  if (!handler || others.length) throw refuse(c, call, 'unsupported-link', LINK)
  const named = ts.isIdentifier(handler) ? c.bindings.function(handler) : undefined
  if (named) {
    const [only, ...more] = named.parameters
    if (!only || more.length || only.type.kind !== 'string' || named.async)
      throw refuse(c, handler, 'unsupported-link', LINK)
    const url: ir.LocalReference = { kind: 'local', name: 'url', type: STRING }
    return {
      event: 'link',
      parameters: ['url'],
      body: [{ kind: 'call', function: named.name, arguments: [url], span: c.span(handler) }],
    }
  }
  const isFunction = ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)
  const isPlain =
    isFunction &&
    !handler.asteriskToken &&
    !handler.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) &&
    handler.parameters.length <= 1
  if (!isFunction || !isPlain) throw refuse(c, handler, 'unsupported-link', LINK)
  const [parameter] = handler.parameters
  if (parameter && (!ts.isIdentifier(parameter.name) || parameter.dotDotDotToken))
    throw refuse(c, parameter, 'unsupported-link', LINK)
  const local = parameter && ts.isIdentifier(parameter.name) ? parameter.name : undefined
  if (local) declareLocal(c, local, STRING)
  return { event: 'link', parameters: local ? [local.text] : [], body: lowerBody(handler.body, c) }
}
