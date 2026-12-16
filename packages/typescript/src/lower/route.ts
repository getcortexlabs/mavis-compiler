import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { lowerExpression } from './expression.js'

const STRING = { kind: 'string' } as const
const PLACE =
  "A place of vue-router is { name: 'profile', params: { id } } or { path: '/about' }, for now"

/**
 * The path of a place of vue-router: `{ path }`, or `{ name, params }`, which writes the params
 * into the path of the route of that name.
 */
export function routeLocation(
  written: ts.ObjectLiteralExpression,
  context: Context,
): ir.Expression {
  const fail = (at: ts.Node, message: string) => refuse(context, at, 'unsupported-route', message)
  const given = new Map<string, ts.Expression>()
  for (const property of written.properties) {
    const name = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    if (!name || !value || !['name', 'params', 'path'].includes(name)) throw fail(property, PLACE)
    given.set(name, value)
  }
  const path = given.get('path')
  const named = given.get('name')
  if (path) {
    if (named || given.has('params')) throw fail(written, PLACE)
    return text(path, context)
  }
  if (!named || !ts.isStringLiteralLike(named))
    throw fail(named ?? written, "Name the route in place, as { name: 'profile', params: { id } }")
  const route = context.stores?.routes.find((each) => each.name === named.text)
  if (!route) throw fail(named, `No route of createRouter is named ${named.text}`)
  const params = new Map<string, ts.Expression>()
  const params_ = given.get('params')
  if (params_) {
    if (!ts.isObjectLiteralExpression(params_))
      throw fail(params_, 'Write the params in place, as { id: user.id }')
    for (const property of params_.properties) {
      const name =
        property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
          ? property.name.text
          : undefined
      const value = ts.isPropertyAssignment(property)
        ? property.initializer
        : ts.isShorthandPropertyAssignment(property)
          ? property.name
          : undefined
      if (!name || !value) throw fail(property, 'Write each param by its name, as { id: user.id }')
      params.set(name, value)
    }
  }
  const parts: ir.Expression[] = []
  route.path.split('/').forEach((segment, position) => {
    if (position > 0) parts.push(ir.text('/'))
    if (!segment.startsWith(':')) return parts.push(ir.text(segment))
    const key = segment.slice(1)
    const value = params.get(key)
    if (!value) throw fail(params_ ?? written, `The route ${named.text} takes the param ${key}`)
    params.delete(key)
    const part = text(value, context)
    parts.push(
      route.native
        ? { kind: 'rewrite', method: 'encodeURIComponent', of: part, type: STRING }
        : part,
    )
  })
  const [extra] = params.keys()
  if (extra !== undefined)
    throw fail(
      params_ ?? written,
      `${extra} is no param of ${route.path}, the path of ${named.text}`,
    )
  return ir.interpolate(parts)
}

/** A value written into a path: a string, or a number or a boolean as JavaScript writes it. */
function text(node: ts.Expression, context: Context): ir.Expression {
  const value = lowerExpression(node, context)
  if (value.type.kind === 'string') return value
  if (['integer', 'double', 'boolean'].includes(value.type.kind)) return ir.interpolate([value])
  throw refuse(context, node, 'unsupported-route', 'A param of a path is a string or a number')
}

/** Actions are lowered at the call site so navigation options cannot be mistaken for a
 * location, or dropped when a named location is already an object. */
export function routerAction(node: ts.CallExpression, context: Context): ir.Statement {
  const fail = (at: ts.Node, message: string) => refuse(context, at, 'unsupported-route', message)
  const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ''
  if (method !== 'backToRoot' && method !== 'push' && method !== 'replace' && method !== 'back')
    throw fail(node, `router.${method} is not supported yet`)
  const opens = method === 'push' || method === 'replace'
  const args = node.arguments
  const destination = opens ? args[0] : undefined
  const options = args[opens ? 1 : 0]
  if ((opens && !destination) || args.length > (opens ? 2 : 1))
    throw fail(node, `Check the arguments to router.${method}`)
  const flags: { clearHistory?: boolean; withParents?: boolean } = {}
  let frame: string | undefined
  if (options) {
    if (!ts.isObjectLiteralExpression(options))
      throw fail(options, 'Write the navigation options in place')
    for (const property of options.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name))
        throw fail(property, 'Write the navigation options by name')
      const key = property.name.text
      const value = property.initializer
      if (key === 'frame' && ts.isStringLiteralLike(value)) frame = value.text
      else if (
        opens &&
        (key === 'clearHistory' || key === 'withParents') &&
        (value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword)
      )
        flags[key] = value.kind === ts.SyntaxKind.TrueKeyword
      else
        throw fail(
          property,
          `Unsupported router.${method} option ${key}. Give a literal frame name or a supported boolean flag`,
        )
    }
  }
  const value =
    destination &&
    (ts.isObjectLiteralExpression(destination)
      ? routeLocation(destination, context)
      : lowerExpression(destination, context))
  if (value && value.type.kind !== 'string') throw fail(node, 'Navigate to a path or a named route')
  const signature = context.shared?.router(method, context.span(node), frame, flags)
  if (!signature) throw fail(node, 'A router action needs a RouterView')
  return {
    kind: 'call',
    function: signature.name,
    shared: true,
    arguments: value ? [value] : [],
    span: context.span(node),
  }
}

export function diagnosticCall(node: ts.Expression, method: string, context: Context): boolean {
  if (
    !context.stores?.routeLimits ||
    !ts.isCallExpression(node) ||
    node.arguments.length ||
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== method
  )
    return false
  const base = node.expression.expression
  return (
    ts.isPropertyAccessExpression(base) &&
    base.name.text === 'diagnostics' &&
    context.stores.isRouter(base.expression)
  )
}

/** Only scalar observations are exposed. A recording never becomes an unchecked object. */
export function routeMetric(node: ts.Expression, context: Context): ir.Expression | undefined {
  if (!context.stores?.routeLimits?.maxRecords || !ts.isPropertyAccessExpression(node)) return
  const field = node.name.text
  const base = node.expression
  const count =
    field === 'length' && ts.isPropertyAccessExpression(base) && base.name.text === 'records'
  if (!count && field !== 'retainedBytes' && field !== 'droppedRecords') return
  if (!diagnosticCall(count ? base.expression : base, 'recording', context)) return
  context.natives!.ensure(ir.ROUTE_METRIC, context.span(node))
  return {
    kind: 'invoke',
    native: true,
    function: ir.ROUTE_METRIC,
    arguments: [ir.text(count ? 'records' : field)],
    type: { kind: 'double' },
  }
}
