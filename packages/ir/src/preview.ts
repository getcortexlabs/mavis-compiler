import type { Expression } from './expression.js'
import type { Component, Model } from './module.js'
import type { Type } from './type.js'

/** How deep the objects of a sample hold other objects, past which their lists are empty. */
const DEPTH = 3

/** A name as a person reads it: `firstName` as `First name`. */
function spoken(name: string): string {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Text'
}

/**
 * A value of the type that a preview shows a view with, where its parent would give one: a name
 * as text, one for a number, false, now, one element in a list, and each field of an object.
 */
export function sample(
  type: Type,
  name: string,
  model: (name: string) => Model | undefined,
  depth = 0,
): Expression {
  switch (type.kind) {
    case 'string':
      return { kind: 'literal', value: spoken(name), type }
    case 'integer':
    case 'double':
      return { kind: 'literal', value: 1, type }
    case 'boolean':
      return { kind: 'literal', value: false, type }
    case 'json':
      throw new Error('Raw JSON is local to a function')
    case 'date':
      return { kind: 'makeDate', from: { kind: 'now' }, type }
    case 'optional':
      return { kind: 'nothing', type }
    case 'map':
      return { kind: 'record', entries: [], type }
    case 'array':
      return {
        kind: 'array',
        elements: depth < DEPTH ? [sample(type.element, name, model, depth + 1)] : [],
        type,
      }
    case 'object': {
      const fields = model(type.name)?.fields ?? []
      return {
        kind: 'object',
        fields: fields.map((field) => ({
          name: field.name,
          value: sample(field.type, field.name, model, depth + 1),
        })),
        type,
      }
    }
  }
}

/**
 * Whether a preview can show the component on its own: one that shows what its parent puts in
 * its slots is shown in its parent's.
 */
export function previewable(component: Component): boolean {
  return !component.slots?.length
}
