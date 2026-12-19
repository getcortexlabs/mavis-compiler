import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, binding, refuse, type Site } from '../site.js'
import { local } from '../swift.js'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { expression, primary } from './expression.js'
import { statements } from './statement.js'

export function watcher(node: ir.Watcher, out: Writer, parent: Site): void {
  const site = at(parent, node.span)
  const initial = node.immediate ? ', initial: true' : ''
  if (node.sameValue) {
    const keys = dependencyKeys(
      node.sources.map((s) => s.source),
      site,
    )
    out.block(`.onChange(of: ${keys}${initial}) {`, () => statements(node.body, out, site))
    return
  }
  const [only] = node.sources
  if (only && node.sources.length === 1) {
    alone(only, node.body, initial, out, site)
    return
  }
  if (node.sources.some((watched) => watched.previous !== undefined)) {
    refuse(
      site,
      'unsupported-watch',
      'The previous values of several sources are not supported yet',
    )
  }
  const named = node.sources.flatMap(({ source, value }) =>
    value === undefined ? [] : [{ source, name: value }],
  )
  const inside = binding(
    site,
    named.map(({ name }) => name),
  )
  const sources = node.sources.map(({ source }) => source)
  out.block(`.onChange(of: ${together(sources, site)}${initial}) {`, () => {
    for (const { source, name } of named) {
      out.line(`let ${local(name, site)} = ${expression(source, inside)}`)
    }
    statements(node.body, out, inside)
  })
}

export function dependencyKeys(keys: ir.Expression[], site: Site): string {
  const values = keys.map((key) => {
    const value = expression(key, site)
    if (key.type.kind === 'double')
      return `{ (v: Double) in (v.isNaN ? Double.nan : v).bitPattern }(${value})`
    if (key.type.kind === 'optional' && key.type.of.kind === 'double')
      return `${primary(key, site)}.map { (v: Double) in (v.isNaN ? Double.nan : v).bitPattern }`
    return identified(key, site)
  })
  return `[${values.join(', ')}] as [AnyHashable]`
}

/** `onChange` hands its closure the previous value first. */
function alone(
  { source, value, previous }: ir.Watched,
  body: ir.Statement[],
  initial: string,
  out: Writer,
  site: Site,
): void {
  const names = [previous, value]
  const isNamed = names.some((name) => name !== undefined)
  const parameters = names.map((name) => (name === undefined ? '_' : local(name, site)))
  const closure = isNamed ? `{ ${parameters.join(', ')} in` : '{'
  out.block(`.onChange(of: ${expression(source, site)}${initial}) ${closure}`, () =>
    statements(body, out, binding(site, names)),
  )
}

/**
 * One value that is different whenever any of several is, so that one `onChange` runs once for
 * however many of them changed. An object counts by which object it is.
 */
export function together(sources: ir.Expression[], site: Site): string {
  const [only] = sources
  if (only && sources.length === 1) return identified(only, site)
  return `[${sources.map((source) => identified(source, site)).join(', ')}] as [AnyHashable]`
}

function identified(source: ir.Expression, site: Site): string {
  const { type } = source
  if (type.kind === 'object') return `ObjectIdentifier(${expression(source, site)})`
  if (type.kind === 'optional' && type.of.kind === 'object') {
    return `${primary(source, site)}.map { ObjectIdentifier($0) }`
  }
  if (type.kind === 'optional' && ir.holdsObjects(type)) {
    refuse(
      site,
      'unsupported-watch',
      'An array of objects that may be missing cannot be watched yet',
    )
  }
  if (type.kind !== 'array' || !ir.holdsObjects(type)) return expression(source, site)
  if (type.element.kind !== 'object') {
    refuse(site, 'unsupported-watch', 'Arrays of arrays of objects cannot be watched yet')
  }
  return `${primary(source, site)}.map { ObjectIdentifier($0) }`
}
