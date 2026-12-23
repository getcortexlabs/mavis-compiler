import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type ts from 'typescript'
import { Refusal } from '../refusal.js'
import type { SharedFunctions } from '../functions.js'
import type { Stores } from '../stores.js'
import type { Natives } from '../native.js'
import type { Models } from './models.js'

export type Signature = Pick<
  ir.FunctionDeclaration,
  'name' | 'parameters' | 'result' | 'async' | 'throws'
>

export type Held = ir.StateReference | ir.ComputedReference | ir.PropReference

/** An event raised by a call, with what is written for each of its values. */
export interface Emission {
  event: ir.Event
  values: readonly ts.Expression[]
}

/** How the authoring framework spells what a component holds in TypeScript. */
export interface Bindings {
  read(node: ts.Node): Held | undefined
  routeQuery?(node: ts.Node): ir.PropReference | undefined
  /** The bound prop that assigning the node assigns, when it names one. */
  bound?(node: ts.Node): ir.PropReference | undefined
  function(node: ts.Node): Signature | undefined
  emission(node: ts.CallExpression): Emission | undefined
  setter?(node: ts.Expression): ir.StateReference | undefined
  update?(node: ts.CallExpression, context: Context): ir.Statement | undefined
  /** What a call that changes several things at once does, as `set({ … })` of a Zustand store. */
  updates?(node: ts.Expression, context: Context): ir.Statement[] | undefined
  expression?(node: ts.Expression, context: Context): ir.Expression | undefined
  /** What declaring a variable does, where the framework reads what it is given by its name. */
  declares?(node: ts.VariableDeclaration, context: Context): ir.Statement[] | undefined
  /**
   * Whether a condition holds, where that is settled before the app runs, as what an app asks of
   * the platform it is compiled for. What the other answer would have run is not read then.
   */
  holds?(node: ts.Expression): boolean | undefined
}

export interface Context {
  /** Inside a record predicate whose values have been decoded against the record type. */
  jsonEntry?: boolean
  jsonGuards?: Map<ts.Symbol, Map<string | undefined, import('./json.js').Guard>>
  checkedIndex?: { index: ts.Symbol; array: ts.Symbol }
  program: ts.Program
  checker: ts.TypeChecker
  bindings: Bindings
  models: Models
  /** Local helpers whose exact implementation can be lowered to a native string operation. */
  folds?: Set<ts.Symbol>
  locals: Map<ts.Symbol, ir.LocalReference>
  /** Names that stand for a read of something else, as the value of each key of a record. */
  aliases?: Map<ts.Symbol, ir.Expression>
  /** The statement that declared each variable among the locals. */
  variables: Map<ts.Symbol, ir.Let>
  /** The type of what the function being lowered gives back, when it gives anything. */
  result?: ir.Type | undefined
  diagnostics: ir.Diagnostic[]
  /** What the names of the app stand for when they are natives. */
  natives?: Natives | undefined
  /** The functions of the `.ts` files that components import. */
  shared?: SharedFunctions | undefined
  /** The refs and computed values of `.ts` files, which every component shares. */
  stores?: Stores | undefined
  /** What ApplicationSettings keeps, which even the first value of a state may read. */
  settings?: Stores | undefined
  /** Whether the function being lowered is async, which is where things are awaited. */
  async?: boolean | undefined
  /** Whether what is lowered is in the body of a `try` with a `catch`, which takes what fails. */
  catching?: boolean | undefined
  /** The enclosing shared action propagates synchronous errors. */
  throws?: boolean | undefined
  span(node: ts.Node): ir.Span
}

/** What it takes to read a type, where no value is read. */
export type Typing = Pick<Context, 'checker' | 'models' | 'span'>

export function refuse(
  context: Pick<Context, 'span'>,
  node: ts.Node,
  code: string,
  message: string,
): Refusal {
  return new Refusal({ code, message, span: context.span(node) })
}

export function declareLocal(
  context: Context,
  name: ts.Identifier,
  type: ir.Type,
): ir.LocalReference {
  const local: ir.LocalReference = { kind: 'local', name: name.text, type }
  const symbol = context.checker.getSymbolAtLocation(name)
  if (symbol) context.locals.set(symbol, local)
  return local
}
