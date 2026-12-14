import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { lowerExpression } from './expression.js'

const STRING: ir.Type = { kind: 'string' }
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
    parts.push(text(value, context))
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
