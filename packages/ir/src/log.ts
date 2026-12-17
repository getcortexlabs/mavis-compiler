import { interpolate, text } from './build.js'
import type { Expression } from './expression.js'
import type { Model } from './module.js'
import type { Type } from './type.js'

const STRING = { kind: 'string' } as const
const BOOLEAN = { kind: 'boolean' } as const

/** How deep an object is described before it is named alone, as a model that holds its own kind. */
const DEPTH = 4

/**
 * What `console.log` writes for its values, as JavaScript's console writes them: each value
 * apart, text as it is, and the text inside an object or an array in quotes, as
 * `{ id: 1, title: 'Tea' }`.
 */
export function logText(
  parts: readonly Expression[],
  model: (name: string) => Model | undefined,
): Expression {
  let made = 0
  const local = (type: Type): Expression & { name: string } => ({
    kind: 'local',
    name: `__mvLogged${made++}`,
    type,
  })
  const described = (value: Expression, depth: number, quoted: boolean): Expression => {
    const type = value.type
    switch (type.kind) {
      case 'string':
        return quoted ? interpolate([text("'"), value, text("'")]) : value
      case 'integer':
      case 'double':
      case 'boolean':
        return interpolate([value])
      case 'json':
        return { kind: 'json', operation: 'render', of: value, type: STRING }
      case 'date':
        return { kind: 'dateText', of: value, format: { kind: 'iso' }, type: STRING }
      case 'optional':
        return {
          kind: 'conditional',
          condition: { kind: 'present', value, type: BOOLEAN },
          then: described({ kind: 'unwrap', value, type: type.of }, depth, quoted),
          else: text('null'),
          type: STRING,
        }
      case 'array': {
        if (depth >= DEPTH) return text('[Array]')
        const item = local(type.element)
        const each: Expression = {
          kind: 'traverse',
          method: 'map',
          of: value,
          item: item.name,
          index: undefined,
          body: described(item, depth + 1, true),
          type: { kind: 'array', element: STRING },
        }
        return interpolate([
          text('['),
          { kind: 'join', of: each, separator: text(', '), type: STRING },
          text(']'),
        ])
      }
      case 'map': {
        if (depth >= DEPTH) return text('[Object]')
        const key = local(STRING)
        const keys: Expression = {
          kind: 'recordPart',
          part: 'keys',
          of: value,
          type: { kind: 'array', element: STRING },
        }
        const entry = interpolate([
          key,
          text(': '),
          described(
            {
              kind: 'lookup',
              of: value,
              key,
              type: { kind: 'optional', of: type.value },
            } as Expression,
            depth + 1,
            true,
          ),
        ])
        const each: Expression = {
          kind: 'traverse',
          method: 'map',
          of: keys,
          item: key.name,
          index: undefined,
          body: entry,
          type: { kind: 'array', element: STRING },
        }
        return interpolate([
          text('{ '),
          { kind: 'join', of: each, separator: text(', '), type: STRING },
          text(' }'),
        ])
      }
      case 'object': {
        const fields = model(type.name)?.fields
        if (!fields || depth >= DEPTH) return text(`[${type.name}]`)
        return interpolate([
          text('{ '),
          ...fields.flatMap((field, position) => [
            text(`${position ? ', ' : ''}${field.name}: `),
            described(
              { kind: 'member', of: value, name: field.name, type: field.type },
              depth + 1,
              true,
            ),
          ]),
          text(' }'),
        ])
      }
    }
  }
  return interpolate(
    parts.flatMap((part, position) => [
      ...(position ? [text(' ')] : []),
      described(part, 0, false),
    ]),
  )
}
