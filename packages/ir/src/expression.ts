import type { Span } from './span.js'
import type { ArrayType, MapType, ObjectType, OptionalType, Type } from './type.js'

export type Expression =
  | Literal
  | JsonRead
  | JsonEntries
  | FreshIdentity
  | StateReference
  | ComputedReference
  | PropReference
  | LocalReference
  | Arithmetic
  | Negation
  | Comparison
  | Logical
  | Not
  | Conditional
  | ArrayLiteral
  | Concatenation
  | Sequence
  | Traversal
  | Fold
  | Search
  | ObjectLiteral
  | Member
  | Invocation
  | ClockPart
  | Subscript
  | Length
  | Interpolation
  | Conversion
  | Rewriting
  | Match
  | Parse
  | Fixed
  | IsNaN
  | Rounding
  | Magnitude
  | Find
  | Slice
  | Split
  | Extremum
  | Sorted
  | Nothing
  | Coalesce
  | Unwrap
  | Present
  | Join
  | TextEdit
  | Formatted
  | Fetch
  | RecordLiteral
  | Lookup
  | HasKey
  | RecordPart
  | ElementAt
  | MakeDate
  | DatePart
  | DateText
  | Translation
  | DateWith

/**
 * A `Date`: the milliseconds since 1970 in UTC, as JavaScript keeps it, which are not a number
 * for an invalid date. `parts` are the year, the month from 0 and the day, hours, minutes,
 * seconds and milliseconds that follow, in local time unless `utc`. A year from 0 to 99 is one
 * from 1900 to 1999, as JavaScript takes it, unless `exactYear`, as Dart takes it.
 *
 * A text is read as JavaScript reads it, or with `dart` as Dart's `DateTime.tryParse(text)
 * ?.toLocal()` reads it, which gives nothing for a text that is not a date.
 */
export interface MakeDate {
  kind: 'makeDate'
  from:
    | { kind: 'now' }
    | { kind: 'time'; time: Expression }
    | { kind: 'text'; text: Expression; dart?: true }
    | { kind: 'parts'; parts: Expression[]; utc: boolean; exactYear?: true }
  type: { kind: 'date' } | { kind: 'optional'; of: { kind: 'date' } }
}

/** A JSON value stays opaque until a runtime check establishes its native type. */
export interface JsonRead {
  kind: 'json'
  operation:
    | 'whole'
    | 'finiteNumber'
    | 'encodeModel'
    | 'render'
    | 'parse'
    | 'field'
    | 'typeOf'
    | 'isArray'
    | 'finite'
    | 'integer'
    | 'strings'
    | 'text'
    | 'number'
    | 'flag'
    | 'truthy'
  of: Expression
  field?: string
  type: Type
}

/** Object.fromEntries over parsed object entries. Decode and validate each entry separately
 * so a malformed value cannot discard its valid siblings. */
export interface JsonEntries {
  kind: 'jsonEntries'
  of: Expression
  key: string
  item: string
  locals: { name: string; value: Expression }[]
  predicate: Expression
  limit?: number
  type: MapType
}

export type DatePartName =
  | 'time'
  | 'year'
  | 'month'
  | 'day'
  | 'weekday'
  | 'hours'
  | 'minutes'
  | 'seconds'
  | 'milliseconds'
  | 'offset'

/** A part of a date, in local time unless `utc`: `getTime()`, `getFullYear()` and the others. */
export interface DatePart {
  kind: 'datePart'
  of: Expression
  part: DatePartName
  utc: boolean
  type: { kind: 'double' }
}

export type DateStyle = 'full' | 'long' | 'medium' | 'short'

/**
 * A date as text: `toISOString()`, Dart's `toIso8601String()` in local time or in UTC, or as a
 * locale writes it, by a style or by the fields that a skeleton of Unicode date symbols asks
 * for, as `Intl.DateTimeFormat` builds one.
 */
export interface DateText {
  kind: 'dateText'
  of: Expression
  format:
    | { kind: 'iso' }
    | { kind: 'iso8601'; utc: boolean }
    | {
        kind: 'locale'
        locale?: string
        skeleton?: string
        dateStyle?: DateStyle
        timeStyle?: DateStyle
        timeZone?: string
      }
  type: { kind: 'string' }
}

/**
 * The text of a key in the language of the person, from the translations of the app: `t(key,
 * values)`. Each `{name}` in it is the value of that name, and `count` chooses between the plural
 * forms of a key that has them, as the language counts.
 */
export interface Translation {
  kind: 'translate'
  key: string
  values: { name: string; value: Expression }[]
  count?: Expression
  span: Span
  type: { kind: 'string' }
}

/** The date with one part given another value, as a setter gives it: `setDate`, `setHours`. */
export interface DateWith {
  kind: 'dateWith'
  of: Expression
  part: Exclude<DatePartName, 'weekday' | 'offset'>
  value: Expression
  utc: boolean
  type: { kind: 'date' }
}

/** A record written out, as `{}` or `{ tea: 4 }` where a `Record<string, T>` is expected. */
export interface RecordLiteral {
  kind: 'record'
  /** Remove the final pair's previous key before appending it, then keep this many trailing entries. */
  refreshLimit?: number
  entries: RecordEntry[]
  type: MapType
}

/** A key and its value, or every key of another record, `...other`, in its order. */
export type RecordEntry = { key: Expression; value: Expression } | { spread: Expression }

/** The value of a key of a record, missing when the record has no such key: `record[key]`. */
export interface Lookup {
  kind: 'lookup'
  of: Expression
  key: Expression
  type: OptionalType
}

/** Whether a record has a key: `key in record`. */
export interface HasKey {
  kind: 'hasKey'
  of: Expression
  key: Expression
  type: { kind: 'boolean' }
}

/** The keys or the values of a record, in the order of its keys: `Object.keys`, `Object.values`. */
export interface RecordPart {
  kind: 'recordPart'
  part: 'keys' | 'values'
  of: Expression
  type: ArrayType
}

/**
 * An element of an array counted from its start, or from its end when the index is below zero,
 * and missing when it falls outside: `at`.
 */
export interface ElementAt {
  kind: 'at'
  of: Expression
  index: Expression
  type: OptionalType
}

/** The elements of an array written one after another, as JavaScript's `join` writes them. */
export interface Join {
  kind: 'join'
  of: Expression
  separator: Expression
  type: { kind: 'string' }
}

/**
 * A string with another put in: `replace` and `replaceAll` with a string to look for and what to
 * put in its place, `padStart` and `padEnd` with the length to reach and what to fill it with.
 */
export interface TextEdit {
  kind: 'textEdit'
  method: 'replace' | 'replaceAll' | 'padStart' | 'padEnd'
  of: Expression
  arguments: [Expression, Expression]
  type: { kind: 'string' }
}

/**
 * A number written for people by the platform's own formatter, as `toLocaleString` and
 * `Intl.NumberFormat` ask for it: grouped, rounded half away from zero, in a currency or a percent.
 */
export interface Formatted {
  kind: 'formatted'
  value: Expression
  /** A BCP 47 tag, or the device's own language and region when there is none. */
  locale: string | undefined
  style: 'decimal' | 'currency' | 'percent'
  /** An ISO 4217 code, for a currency. */
  currency: string | undefined
  /**
   * How many digits to write after the point, at least and at most: always given for a decimal or a
   * percent, and for a currency only where the source says, which otherwise takes its own.
   */
  fractionDigits: { minimum: number; maximum: number } | undefined
  type: { kind: 'string' }
}

/** null or undefined, where a value may be missing. */
export interface Nothing {
  kind: 'nothing'
  type: OptionalType
}

/** `value ?? fallback`: the value when it is there, the fallback when it is not. */
export interface Coalesce {
  kind: 'coalesce'
  /** A string fallback written with || also replaces an empty value. */
  empty?: true
  value: Expression
  fallback: Expression
  type: Type
}

/**
 * A value that may be missing, where the source has already made sure it is there, as after
 * `if (item)`: Swift's `!` and Kotlin's `!!`, which never fail there.
 */
export interface Unwrap {
  kind: 'unwrap'
  value: Expression
  type: Type
}

/** Whether a value that may be missing is there: `value != null`. */
export interface Present {
  kind: 'present'
  /** Test the JavaScript value, including zero, NaN and empty text. */
  truthy?: true
  value: Expression
  type: { kind: 'boolean' }
}

export interface Literal {
  kind: 'literal'
  value: number | string | boolean
  type: Type
}

/** A new opaque identity for a reference represented by a native value type. */
export interface FreshIdentity {
  kind: 'freshIdentity'
  type: { kind: 'string' }
}

export interface StateReference {
  kind: 'state'
  name: string
  /** The store that holds it, when it is a state that every component shares. */
  store?: string
  type: Type
}

export interface ComputedReference {
  kind: 'computed'
  name: string
  /** The store that holds it, when it is a value that every component shares. */
  store?: string
  type: Type
}

export interface PropReference {
  kind: 'prop'
  name: string
  type: Type
}

/** A name bound by what surrounds the expression: a parameter, a variable, the item of an `each`. */
export interface LocalReference {
  kind: 'local'
  name: string
  type: Type
}

export interface ClockPart {
  kind: 'clockPart'
  part: 'year' | 'month' | 'day' | 'hour' | 'minute'
  type: { kind: 'integer' }
}

export interface Subscript {
  kind: 'subscript'
  of: Expression
  index: Expression
  /** JS fallback is evaluated only when the index is absent. */
  fallback?: Expression
  type: Type
}

export type ArithmeticOperator = '+' | '-' | '*' | '/' | '%' | 'modulo'

export interface Arithmetic {
  kind: 'arithmetic'
  operator: ArithmeticOperator
  left: Expression
  right: Expression
  type: Type
}

export interface Negation {
  kind: 'negation'
  operand: Expression
  type: Type
}

export type ComparisonOperator = '==' | '!=' | '<' | '<=' | '>' | '>='

/** Both sides have the same type. Only numbers are ordered. */
export interface Comparison {
  kind: 'comparison'
  operator: ComparisonOperator
  left: Expression
  right: Expression
  type: { kind: 'boolean' }
}

export type LogicalOperator = '&&' | '||'

export interface Logical {
  kind: 'logical'
  operator: LogicalOperator
  left: Expression
  right: Expression
  type: { kind: 'boolean' }
}

export interface Not {
  kind: 'not'
  operand: Expression
  type: { kind: 'boolean' }
}

export interface Conditional {
  kind: 'conditional'
  condition: Expression
  then: Expression
  else: Expression
  type: Type
}

export interface ArrayLiteral {
  kind: 'array'
  elements: Expression[]
  type: ArrayType
}

/** Arrays put end to end into a new one. */
export interface Concatenation {
  kind: 'concat'
  /** A spread of one Set of strings, keeping first occurrences in insertion order. */
  distinct?: true
  parts: Expression[]
  type: ArrayType
}

/** The whole numbers from 1 to `count`, in order. */
export interface Sequence {
  kind: 'sequence'
  count: Expression
  type: ArrayType
}

export type TraversalMethod =
  'indexBy' | 'compactMap' | 'filter' | 'map' | 'some' | 'every' | 'findIndex'

/**
 * One of JavaScript's array methods that hand every element, in order, to a function: the
 * elements it accepts, what it gives for each, whether it accepts any or all of them, or the
 * position of the first it accepts, which is -1 when it accepts none.
 */
export interface Traversal {
  kind: 'traverse'
  method: TraversalMethod
  of: Expression
  /** The local that holds the element. */
  item: string
  /** The local that holds the element's position, counted from 0. */
  index: string | undefined
  /** What the function gives back for one element. */
  body: Expression
  type: Type
}

/**
 * JavaScript's `reduce` with a value to start from: what the elements of an array come to, taken
 * in order, each with what the ones before it came to. It is that first value for an empty array.
 */
export interface Fold {
  kind: 'fold'
  of: Expression
  initial: Expression
  /** The local that holds what the elements before came to. */
  total: string
  /** The local that holds the element. */
  item: string
  /** What the function gives back for one element, which is the total for the next. */
  body: Expression
  type: Type
}

/**
 * Whether a value is among the elements of an array, or the position where it first is, which
 * is -1 when it is nowhere. Two objects are the same when they are one object.
 */
export interface Search {
  kind: 'search'
  method: 'includes' | 'indexOf'
  of: Expression
  value: Expression
  type: Type
}

/** A new object, with a value for every field of its model, in the model's order. */
export interface ObjectLiteral {
  kind: 'object'
  fields: FieldValue[]
  type: ObjectType
}

export interface FieldValue {
  name: string
  value: Expression
}

export interface Member {
  kind: 'member'
  of: Expression
  name: string
  /** `of?.name`: missing when what it is read from is, so its type is optional. */
  optional?: true
  type: Type
}

/** What a function that has a result gives for these arguments. */
export interface Invocation {
  kind: 'invoke'
  function: string
  /** Whether the function is one of a `.ts` file, which the component has a copy of. */
  shared?: true
  /** Whether the function is a native one, which each target implements by hand. */
  native?: true
  /**
   * Whether it is awaited, in an async function: a native that finishes later, or an async
   * function, which may fail.
   */
  awaited?: true
  arguments: Expression[]
  type: Type
}

/**
 * What holds a value that can be replaced: a state, a variable, a field of an object, or a bound
 * prop, which hands the value to the place it was given.
 */
export type Place = StateReference | LocalReference | Member | PropReference

/** How many elements an array has, or how many UTF-16 code units a string has. */
export interface Length {
  kind: 'length'
  of: Expression
  type: { kind: 'integer' }
}

/** Each part that is not a string becomes text the way JavaScript's `String()` converts it. */
export interface Interpolation {
  kind: 'interpolation'
  parts: Expression[]
  type: { kind: 'string' }
}

export interface Conversion {
  kind: 'convert'
  value: Expression
  type: Type
}

/**
 * A string as one of JavaScript's methods gives it back: without the white space at its ends,
 * with its letters in one case, or as `encodeURIComponent` writes it into a URL.
 */
export interface Rewriting {
  kind: 'rewrite'
  method:
    'searchFold' | 'groupThousands' | 'trim' | 'toUpperCase' | 'toLowerCase' | 'encodeURIComponent'
  of: Expression
  type: { kind: 'string' }
}

/** Whether a string has another in it, at its start or at its end. Every string has the empty one. */
export interface Match {
  kind: 'match'
  method: 'includes' | 'startsWith' | 'endsWith'
  of: Expression
  value: Expression
  type: { kind: 'boolean' }
}

/** The number that a string spells, as JavaScript's `Number()` reads it: NaN when it spells none. */
export interface Parse {
  kind: 'parse'
  text: Expression
  /**
   * Number reads the whole text. `parseFloat` reads the number at its start, and `parseInt` the
   * whole one there: in base 10, or in base 16 after `0x` when no base is given.
   */
  as?: 'float' | 'integer' | 'decimal'
  type: { kind: 'double' }
}

/** A number written with so many digits after the point, as `toFixed` writes it. */
export interface Fixed {
  kind: 'fixed'
  value: Expression
  /** From 0 to 100. */
  digits: number
  type: { kind: 'string' }
}

export interface IsNaN {
  kind: 'isNaN'
  operand: Expression
  type: { kind: 'boolean' }
}

export type RoundingMethod = 'round' | 'floor' | 'ceil' | 'trunc'

/**
 * A number that may have a fraction brought to a whole one, as JavaScript's `Math` brings it:
 * `round` takes a number halfway between two whole ones up. It stays a double, which holds what
 * no integer does.
 */
export interface Rounding {
  kind: 'round'
  method: RoundingMethod
  operand: Expression
  type: { kind: 'double' }
}

/** A number without its sign. */
export interface Magnitude {
  kind: 'abs'
  operand: Expression
  type: Type
}

/**
 * JavaScript's `find`, or `findLast`, followed by `??`: the first element that the function
 * accepts, or the last one, and `fallback` when it accepts none. The fallback is worked out only
 * then.
 */
export interface Find {
  /** A route catalog can reuse the index of an explicitly prepared public entry. */
  routePattern?: string
  kind: 'find'
  method: 'find' | 'findLast'
  of: Expression
  /** The local that holds the element. */
  item: string
  /** The local that holds the element's position, counted from 0. */
  index: string | undefined
  /** Whether the function accepts the element. */
  body: Expression
  /** What it gives when no element is accepted. Without one, it gives nothing and is optional. */
  fallback?: Expression
  type: Type
}

/**
 * The elements of an array, or the UTF-16 code units of a string, from `start` up to `end`, as
 * JavaScript's `slice` takes them: a fraction is dropped, a position below zero counts from the
 * end, NaN is 0, and what falls outside is left out. Without an `end`, it goes to the last one.
 *
 * A `checked` one is Dart's `substring`, of a string by integers: positions that are not in
 * order within the string stop the app, as Dart throws a `RangeError`.
 */
export interface Slice {
  kind: 'slice'
  of: Expression
  start: Expression
  end: Expression | undefined
  checked?: true
  /** A bounded text prefix never ends in an unpaired high surrogate. */
  prefixLimit?: number
  type: Type
}

/**
 * A string cut at every place where `separator` is, as JavaScript's `split` cuts it: an empty
 * string gives one empty string, and two separators side by side give an empty one between them.
 */
export interface Split {
  kind: 'split'
  of: Expression
  /** Never empty. */
  separator: string
  type: ArrayType
}

/**
 * The largest or the smallest of two numbers or more, as JavaScript's `Math.max` and `Math.min`
 * give it: NaN when any of them is NaN, and 0 above -0.
 */
export interface Extremum {
  kind: 'extremum'
  method: 'max' | 'min'
  operands: Expression[]
  type: Type
}

/**
 * How two elements of an array go in order: the first after the second when `body` is above
 * zero. Below zero, zero and NaN keep them as they are.
 */
export interface Comparator {
  first: string
  second: string
  /** A number. */
  body: Expression
}

/**
 * A new array with the elements of one in order, as JavaScript's `toSorted` gives it. Elements
 * that compare as equal keep their order. Without a comparator, the elements are strings, ordered
 * by their UTF-16 code units.
 */
export interface Sorted {
  kind: 'sorted'
  of: Expression
  compare: Comparator | undefined
  type: ArrayType
}

/**
 * `await fetchJson<T>(url, options)`: an HTTP request whose JSON answer is read as `type`. It
 * fails with the message of the answer, or with what went wrong on the way.
 */
export interface Fetch {
  kind: 'fetch'
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  url: Expression
  query?: Expression
  body?: Expression
  /** A record of texts, as `{ Authorization: \`Bearer ${token}\` }`. */
  headers?: Expression
  /**
   * The files to send, a record of their `file:` URLs by the name of their field: the request is
   * multipart, and each field of the body is a field of its own.
   */
  files?: Expression
  /** Answers with the last answer kept for the request when the network fails. */
  offline?: true
  type: Type
}
