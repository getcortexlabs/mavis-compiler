import type { Type } from '@getcortexlabs/mavis-compiler-ir'
import { refuse, type Site } from './site.js'

const KEYWORDS = new Set([
  'Any',
  'Self',
  'as',
  'associatedtype',
  'defer',
  'deinit',
  'extension',
  'fallthrough',
  'fileprivate',
  'func',
  'guard',
  'init',
  'inout',
  'internal',
  'is',
  'nil',
  'open',
  'operator',
  'precedencegroup',
  'protocol',
  'repeat',
  'rethrows',
  'self',
  'struct',
  'subscript',
  'throws',
  'typealias',
  'where',
])

const VIEW_MEMBERS = new Set(['body'])

/** The types of Swift and SwiftUI that generated views name, which no view or model is named as. */
export const USED_TYPES: ReadonlySet<string> = new Set([
  'AnyHashable',
  'Array',
  'Bindable',
  'Bool',
  'Button',
  'Double',
  'ForEach',
  'Group',
  'HStack',
  'Int',
  'ObjectIdentifier',
  'Observable',
  'State',
  'String',
  'Swift',
  'Text',
  'TextField',
  'Toggle',
  'VStack',
  'View',
])
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

const ESCAPES = new Map([
  ['\\', '\\\\'],
  ['"', '\\"'],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
  ['\0', '\\0'],
])

export function identifier(name: string): string {
  return KEYWORDS.has(name) ? `\`${name}\`` : name
}

/** The name of a view, which is a type next to the ones that views are made of. */
export function viewName(name: string, site: Site): string {
  if (!NAME.test(name) || name === '_') {
    refuse(site, 'unsupported-name', `${name} cannot be a Swift name`)
  } else if (USED_TYPES.has(name)) {
    refuse(site, 'reserved-name', `${name} is a type that the generated view itself uses`)
  }
  return identifier(name)
}

/**
 * The name of a model. One that a view declares for itself may hide a model of the module, which
 * is then out of that view's reach.
 */
export function modelName(name: string, site: Site): string {
  if (site.components.has(name)) {
    refuse(site, 'reserved-name', `${name} is also the name of a component`)
  }
  return viewName(name, site)
}

/** A name that a closure or a declaration binds, which hides whatever else has that name. */
export function local(name: string, site: Site): string {
  if (site.models.has(name)) {
    refuse(site, 'reserved-name', `${name} is also the name of a kind of object`)
  }
  return modelName(name, site)
}

/** The closure a view calls for an event: `onChange` for `change`, `onItemRemoved` for `item-removed`. */
export function handlerName(event: string): string {
  const words = event.split(/[^A-Za-z0-9]+/).filter((word) => word !== '')
  return `on${words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')}`
}

/** A name that the view declares. */
export function member(name: string, site: Site): string {
  if (VIEW_MEMBERS.has(name)) {
    refuse(site, 'reserved-name', `${name} is taken by the SwiftUI view itself`)
  }
  return local(name, site)
}

/** A member of the view where it is used, since a local of the same name would hide it. */
export function owned(name: string, site: Site): string {
  return site.locals.has(name) ? `self.${identifier(name)}` : identifier(name)
}

export function typeName(type: Type): string {
  switch (type.kind) {
    case 'integer':
      return 'Int'
    case 'double':
      return 'Double'
    case 'string':
      return 'String'
    case 'boolean':
      return 'Bool'
    case 'array':
      return `[${typeName(type.element)}]`
    case 'object':
      return identifier(type.name)
    case 'map':
      return `MvMap<${typeName(type.value)}>`
    case 'json':
      return 'MvJSON'
    case 'date':
      return 'MvDate'
    case 'optional':
      return `${typeName(type.of)}?`
  }
}

export function escaped(text: string): string {
  return text.replace(
    /[\\"\u0000-\u001f\u007f\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/gu,
    (character) =>
      ESCAPES.get(character) ?? `\\u{${character.codePointAt(0)!.toString(16).toUpperCase()}}`,
  )
}

export function doubleLiteral(value: number): string {
  const text = String(value)
  return /^-?\d+$/.test(text) ? `${text}.0` : text
}
