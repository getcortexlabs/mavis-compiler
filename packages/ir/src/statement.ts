import type { Comparator, Expression, Fetch, Place } from './expression.js'
import type { Span } from './span.js'
import type { Handler, HttpRequest } from './view.js'
import type { Type } from './type.js'

export type Statement =
  | Let
  | Assignment
  | Append
  | Remove
  | Sort
  | Call
  | Emit
  | If
  | Return
  | HttpCall
  | CountedLoop
  | Iteration
  | WhileLoop
  | Jump
  | Attempt
  | Throw
  | Send
  | Put
  | Delete
  | Together
  | Log
  | StartTimer
  | StopTimer
  | Sleep

/**
 * `setTimeout` and `setInterval`: runs `body` once after `delay` milliseconds, or every `delay`
 * milliseconds until it is stopped. The number that stops it goes to `id`, where there is one. A
 * timer that a component starts stops when the component leaves the screen.
 */
export interface StartTimer {
  kind: 'startTimer'
  repeats: boolean
  delay: Expression
  body: Statement[]
  id?: Place
  span: Span
}

/** `clearTimeout` and `clearInterval`: the timer of that number does not run again. */
export interface StopTimer {
  kind: 'stopTimer'
  id: Expression
  span: Span
}

/** Waits `delay` milliseconds in an async function, as `await new Promise((r) => setTimeout(r, ms))`. */
export interface Sleep {
  kind: 'sleep'
  delay: Expression
  span: Span
}

/** `console.log` and its levels, which the platform's log keeps. */
export interface Log {
  kind: 'log'
  level: LogLevel
  /** What it is logged as part of: the file it is written in, as `Shop` for `src/Shop.vue`. */
  category: string
  /** The text, as JavaScript's console writes the values it is given: see `logText`. */
  message: Expression
  span: Span
}

export type LogLevel = 'debug' | 'info' | 'log' | 'warn' | 'error'

/** Gives a key of a record a value, adding the key at the end when it is new: `record[key] = value`. */
export interface Put {
  kind: 'put'
  target: Place
  key: Expression
  value: Expression
  span: Span
}

/** Takes a key out of a record: `delete record[key]`. */
export interface Delete {
  kind: 'delete'
  target: Place
  key: Expression
  span: Span
}

/**
 * Starts async calls at once and waits until each has finished, as `Promise.all` does: a `let`
 * keeps what its call gives back, a `call` or a `send` gives nothing. When one fails, the
 * whole fails.
 */
export interface Together {
  kind: 'together'
  tasks: (Let | Call | Send)[]
  span: Span
}

/** `while`, or `do…while`: runs `body` for as long as `condition` holds. */
export interface WhileLoop {
  kind: 'while'
  condition: Expression
  body: Statement[]
  /** Whether the body runs once before the condition is first checked, as in `do…while`. */
  after?: true
  span: Span
}

/**
 * `try`, with `catch`, `finally` or both. `recover` runs when `body` fails, with `error` naming
 * the message of what failed; without it, the failure goes on to whoever awaited. `always` runs
 * last, whatever happened.
 */
export interface Attempt {
  kind: 'try'
  body: Statement[]
  recover?: { error?: string; body: Statement[] }
  always?: Statement[]
  span: Span
}

/** `throw new Error(message)`. */
export interface Throw {
  kind: 'throw'
  message: Expression
  span: Span
}

/** `await fetchJson(url, options)` whose answer is not read: it only fails or succeeds. */
export interface Send {
  kind: 'send'
  method: Fetch['method']
  url: Expression
  query?: Expression
  body?: Expression
  headers?: Expression
  files?: Expression
  offline?: true
  span: Span
}

/** `break` leaves the loop around it, and `continue` goes on to its next run. */
export interface Jump {
  kind: 'jump'
  to: 'break' | 'continue'
  span: Span
}

/**
 * Runs `body` once for each element of an array, in order, as JavaScript's `for…of` does. The
 * elements are the ones the array has when the loop starts: nothing in the body changes it.
 */
export interface Iteration {
  kind: 'iterate'
  of: Expression
  /** The local that holds the element. */
  item: string
  /** The local that holds the element's position, counted from 0. */
  index: string | undefined
  body: Statement[]
  span: Span
}

export interface CountedLoop {
  kind: 'loop'
  variable: Let
  condition: Expression
  step: Assignment
  body: Statement[]
  span: Span
}

/** A variable: a name for a value, in reach of the statements that follow it in its body. */
export interface Let {
  kind: 'let'
  name: string
  type: Type
  value: Expression
  /** Whether it is given another value later, or holds an array that is changed in place. */
  mutable: boolean
  span: Span
}

export type AssignmentOperator = '=' | '+=' | '-=' | '*=' | '/='

export interface Assignment {
  kind: 'assign'
  target: Place
  operator: AssignmentOperator
  value: Expression
  /** A `Date` that a setter changes, which every holder of it would see in JavaScript. */
  inPlace?: true
  span: Span
}

export interface Append {
  kind: 'append'
  target: Place
  value: Expression
  span: Span
}

/**
 * Takes `count` elements out of an array, from the position `start` on, as JavaScript's `splice`
 * does: a `start` below zero counts from the end, and what falls outside the array is left out.
 */
export interface Remove {
  kind: 'remove'
  target: Place
  start: Expression
  count: Expression
  span: Span
}

/** Puts the elements of an array in order in place, as JavaScript's `sort` does. */
export interface Sort {
  kind: 'sort'
  target: Place
  compare: Comparator | undefined
  span: Span
}

/** Runs a function for what it does. Any result it has is dropped. */
export interface Call {
  kind: 'call'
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
  /** A synchronous action whose caller must handle an error. */
  throws?: true
  arguments: Expression[]
  span: Span
}

/** Tells whoever shows the component that an event of its own happened. */
export interface Emit {
  kind: 'emit'
  event: string
  arguments: Expression[]
  span: Span
}

export interface If {
  kind: 'if'
  condition: Expression
  then: Statement[]
  else: Statement[]
  span: Span
}

/** Ends the function or the handler it is in. `value` is the function's result, when it has one. */
export interface Return {
  kind: 'return'
  value: Expression | undefined
  span: Span
}

/** Starts one native exchange immediately, scoped to this call site and component instance. */
export interface HttpCall {
  kind: 'http'
  method: HttpRequest['method']
  url: Expression
  query?: Expression
  body?: Expression
  headers?: Expression
  result?: Type
  handlers: Handler[]
  span: Span
}
