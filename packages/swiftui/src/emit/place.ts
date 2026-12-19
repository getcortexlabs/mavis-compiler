import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { refuse, type Site } from '../site.js'
import { identifier } from '../swift.js'
import { expression } from './expression.js'

/**
 * The binding a control reads and writes a place through: the projection of the state or the
 * bound prop that holds it, or else of the object it is a field of.
 */
export function projected(place: ir.Place, site: Site): string {
  if (place.kind === 'state' && place.store) {
    return `Bindable(${place.store}.shared).${identifier(place.name)}`
  }
  if (place.kind === 'state' || place.kind === 'prop') {
    return `${site.locals.has(place.name) ? 'self.' : ''}$${place.name}`
  }
  if (place.kind === 'local') {
    refuse(site, 'unsupported-binding', 'A control cannot keep its value in a variable')
    return identifier(place.name)
  }
  const holder = isRooted(place.of)
    ? projected(place.of, site)
    : `Bindable(${expression(place.of, site)})`
  return `${holder}.${identifier(place.name)}`
}

/** Whether a place is reached from a state through fields alone. */
function isRooted(node: ir.Expression): node is ir.StateReference | ir.Member {
  return (node.kind === 'state' && !node.store) || (node.kind === 'member' && isRooted(node.of))
}
