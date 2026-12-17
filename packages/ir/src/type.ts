export type Type =
  | { kind: 'integer' }
  | { kind: 'double' }
  | { kind: 'string' }
  | { kind: 'boolean' }
  | ArrayType
  | ObjectType
  | OptionalType
  | MapType
  | { kind: 'date' }
  | { kind: 'json' }

/**
 * An object used as a dictionary, as `Record<string, T>` is: string keys, in the order each was
 * first given a value, as JavaScript keeps them.
 */
export interface MapType {
  kind: 'map'
  value: Type
}

/** A value that may be missing, as null or undefined is: Swift's Optional, Kotlin's nullable. */
export interface OptionalType {
  kind: 'optional'
  /** What it holds when it is there, which is never itself optional. */
  of: Type
}

/** The type that may be missing a value of the type, which an optional already is. */
export function optional(type: Type): Type {
  return type.kind === 'optional' ? type : { kind: 'optional', of: type }
}

/** What a value of the type is when it is there. */
export function present(type: Type): Type {
  return type.kind === 'optional' ? type.of : type
}

export interface ArrayType {
  kind: 'array'
  element: Type
}

/** An object of a model, named here: one of the component's own or one of the module's. */
export interface ObjectType {
  kind: 'object'
  name: string
}

export function isNumeric(type: Type): boolean {
  return type.kind === 'integer' || type.kind === 'double'
}

/** The model of the objects that a value of the type is or has in it, when it has any. */
export function modelOf(type: Type): string | undefined {
  if (type.kind === 'array') return modelOf(type.element)
  if (type.kind === 'map') return modelOf(type.value)
  if (type.kind === 'optional') return modelOf(type.of)
  return type.kind === 'object' ? type.name : undefined
}

/** Whether a value of the type is an object or has objects in it. */
export function holdsObjects(type: Type): boolean {
  return modelOf(type) !== undefined
}

/** Whether two types hold the same values, an integer being a number like a double. */
export function sameType(first: Type, second: Type): boolean {
  if (first.kind === 'optional' || second.kind === 'optional') {
    return first.kind === 'optional' && second.kind === 'optional' && sameType(first.of, second.of)
  }
  if (isNumeric(first) && isNumeric(second)) return true
  if (first.kind === 'array' && second.kind === 'array') {
    return sameType(first.element, second.element)
  }
  if (first.kind === 'object' && second.kind === 'object') return first.name === second.name
  if (first.kind === 'map' && second.kind === 'map') return sameType(first.value, second.value)
  return first.kind === second.kind
}

export function describeType(type: Type): string {
  switch (type.kind) {
    case 'integer':
    case 'double':
      return 'a number'
    case 'string':
      return 'a string'
    case 'boolean':
      return 'a boolean'
    case 'array':
      return 'an array'
    case 'object':
      return `a ${type.name}`
    case 'optional':
      return `${describeType(type.of)} or null`
    case 'map':
      return 'a record'
    case 'json':
      return 'an unchecked JSON value'
    case 'date':
      return 'a date'
  }
}
