import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  conform,
  declareLocal,
  declaredSymbol,
  lowerBody,
  lowerExpression,
  lowerType,
  recover,
  refuse,
  type Bindings,
  type Context,
  type Held,
  type Signature,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { imported } from './bindings.js'
import type { Member, Provided } from './context.js'

const STORE =
  'A Zustand store is create<State>()((set, get) => ({ … })): its values, and functions that call set with what they change'

type Creator = (ts.ArrowFunction | ts.FunctionExpression) & {
  parameters: ts.NodeArray<ts.ParameterDeclaration>
}

/** The Zustand stores of an app, each read once, the first time a component reads it. */
const read = new WeakMap<ts.Program, Map<ts.VariableDeclaration, Provided | null>>()

/** `create(…)` of Zustand, written as `create<State>()(creator)` or `create<State>(creator)`. */
function creatorOf(
  declaration: ts.VariableDeclaration,
  checker: ts.TypeChecker,
): Creator | undefined {
  const call = declaration.initializer
  if (!call || !ts.isCallExpression(call)) return undefined
  const isCreate = (callee: ts.Expression) => {
    const origin = imported(callee, checker)
    return origin?.from === 'zustand' && origin.name === 'create'
  }
  const curried = ts.isCallExpression(call.expression) && isCreate(call.expression.expression)
  if (!curried && !isCreate(call.expression)) return undefined
  const [creator] = call.arguments
  return creator && (ts.isArrowFunction(creator) || ts.isFunctionExpression(creator))
    ? (creator as Creator)
    : undefined
}

/** The store a hook of Zustand reads, as `useCart` of `const useCart = create(…)`. */
export function zustandHook(
  node: ts.Node,
  checker: ts.TypeChecker,
): ts.VariableDeclaration | undefined {
  const declaration = declaredSymbol(node, checker)?.valueDeclaration
  return declaration && ts.isVariableDeclaration(declaration) && creatorOf(declaration, checker)
    ? declaration
    : undefined
}

/**
 * `useCart()`, or `useCart((state) => state.items)`, which reads a Zustand store: what it gives
 * by name, or the one member that the selector picks under the name `selected`.
 */
export function zustandRead(call: ts.CallExpression, c: Context): Provided | null | undefined {
  const declaration = zustandHook(call.expression, c.checker)
  if (!declaration) return undefined
  const known = read.get(c.program) ?? new Map<ts.VariableDeclaration, Provided | null>()
  read.set(c.program, known)
  if (!known.has(declaration)) {
    known.set(declaration, null)
    known.set(declaration, lowerStore(declaration, c))
  }
  const members = known.get(declaration)
  if (!members) return members
  const [selector] = call.arguments
  if (!selector) return members
  const picked = selected(selector)
  const member = picked && members.get(picked)
  if (!member || call.arguments.length !== 1)
    throw refuse(
      c,
      selector,
      'unsupported-store',
      'A selector of a Zustand store picks one of its members, as (state) => state.items',
    )
  return new Map([[SELECTED, member]])
}

/** The name a selected member is given, which a component reads under its own name. */
export const SELECTED = '\0selected'

/** `(state) => state.items`: the member that a selector picks. */
function selected(node: ts.Expression): string | undefined {
  if (!ts.isArrowFunction(node) || node.parameters.length !== 1) return undefined
  const [state] = node.parameters
  let body = node.body
  while (ts.isParenthesizedExpression(body)) body = body.expression
  return state &&
    ts.isIdentifier(state.name) &&
    ts.isPropertyAccessExpression(body) &&
    ts.isIdentifier(body.expression) &&
    body.expression.text === state.name.text
    ? body.name.text
    : undefined
}

/** What a function of the store returns: the object of its values and functions. */
function objectOf(creator: Creator): ts.ObjectLiteralExpression | undefined {
  let body: ts.Node = creator.body
  if (ts.isBlock(body)) {
    const last = body.statements.at(-1)
    if (body.statements.length !== 1 || !last || !ts.isReturnStatement(last) || !last.expression)
      return undefined
    body = last.expression
  }
  while (ts.isParenthesizedExpression(body)) body = body.expression
  return ts.isObjectLiteralExpression(body) ? body : undefined
}

/**
 * A Zustand store is a store of the app: its values are states, and its functions are copied into
 * the components that read them, where `set` assigns what it is given and `get()` reads the store.
 */
function lowerStore(declaration: ts.VariableDeclaration, outer: Context): Provided | null {
  const { checker } = outer
  const source = declaration.getSourceFile()
  const span = outer.stores?.spans(source)
  if (!span || !outer.stores) return null
  const diagnostics: ir.Diagnostic[] = []
  const fail = (node: ts.Node, message: string) =>
    diagnostics.push({ code: 'unsupported-store', message, span: span(node) })
  const creator = creatorOf(declaration, checker)!
  const object = objectOf(creator)
  const [setter, getter, ...more] = creator.parameters
  const setName = setter && ts.isIdentifier(setter.name) ? setter.name : undefined
  const getName = getter && ts.isIdentifier(getter.name) ? getter.name : undefined
  if (!object || more.length > 0 || (setter && !setName) || (getter && !getName)) {
    fail(declaration, STORE)
    outer.stores.diagnostics.push(...diagnostics)
    return null
  }
  const hook = ts.isIdentifier(declaration.name) ? declaration.name.text : 'Store'
  const stem = hook.replace(/^use/, '').replace(/Store$/, '') || 'Zustand'
  const name = `${stem[0]!.toUpperCase()}${stem.slice(1)}Store`
  const store: ir.Store = { name, state: [], computed: [], span: span(declaration) }
  const contextual = checker.getContextualType(object)
  const typeOf = (property: ts.ObjectLiteralElementLike & { name: ts.PropertyName }) => {
    const declared = contextual?.getProperty(property.name.getText())
    return declared
      ? checker.getTypeOfSymbolAtLocation(declared, property.name)
      : checker.getTypeAtLocation(property.name)
  }
  const held = new Map<string, ir.StateReference>()
  const actions: {
    key: string
    fn: ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration
  }[] = []
  const base: Context = {
    ...outer,
    bindings: { read: () => undefined, function: () => undefined, emission: () => undefined },
    locals: new Map(),
    variables: new Map(),
    diagnostics,
    span,
    result: undefined,
    async: undefined,
    catching: undefined,
  }
  for (const property of object.properties) {
    recover(diagnostics, () => {
      if (!property.name || !ts.isIdentifier(property.name)) return fail(property, STORE)
      const key = property.name.text
      if (ts.isMethodDeclaration(property)) return actions.push({ key, fn: property })
      if (!ts.isPropertyAssignment(property)) return fail(property, STORE)
      const value = property.initializer
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
        return actions.push({ key, fn: value })
      const type = lowerType(typeOf(property), property.name, base)
      held.set(key, { kind: 'state', name: key, store: name, type })
      const initial = conform(lowerExpression(value, base, type), type, value, base)
      store.state.push({ name: key, type, initial, span: span(property.name) })
    })
  }
  const symbolOf = (node: ts.Node | undefined) => node && checker.getSymbolAtLocation(node)
  const setSymbol = symbolOf(setName)
  const getSymbol = symbolOf(getName)
  const signatures = new Map<string, Signature>()
  for (const { key, fn } of actions) {
    recover(diagnostics, () => {
      const parameters = fn.parameters.map((p) =>
        ts.isIdentifier(p.name) && !p.initializer && !p.dotDotDotToken && !p.questionToken
          ? { name: p.name.text, type: lowerType(checker.getTypeAtLocation(p), p, base) }
          : undefined,
      )
      if (parameters.includes(undefined))
        return fail(fn, 'A function takes named required parameters')
      signatures.set(key, {
        name: key,
        parameters: parameters as ir.Parameter[],
        result: undefined,
      })
    })
  }
  /** `state.items` of `set((state) => …)`, or `get().items`: a value of the store. */
  const states = new Set<ts.Symbol>()
  const readsStore = (node: ts.Expression): boolean => {
    if (ts.isIdentifier(node)) {
      const symbol = symbolOf(node)
      return symbol !== undefined && states.has(symbol)
    }
    return (
      ts.isCallExpression(node) &&
      node.arguments.length === 0 &&
      getSymbol !== undefined &&
      symbolOf(node.expression) === getSymbol
    )
  }
  const bindings: Bindings = {
    read(node): Held | undefined {
      if (!ts.isPropertyAccessExpression(node) || !readsStore(node.expression)) return undefined
      return held.get(node.name.text)
    },
    function(node) {
      return ts.isPropertyAccessExpression(node) && readsStore(node.expression)
        ? signatures.get(node.name.text)
        : undefined
    },
    emission: () => undefined,
    updates(node, context) {
      if (!ts.isCallExpression(node) || !setSymbol || symbolOf(node.expression) !== setSymbol)
        return undefined
      const [given] = node.arguments
      let changed: ts.Expression | undefined = given
      if (given && (ts.isArrowFunction(given) || ts.isFunctionExpression(given))) {
        const [state] = given.parameters
        const own = state && ts.isIdentifier(state.name) ? symbolOf(state.name) : undefined
        if (own) states.add(own)
        changed = ts.isBlock(given.body) ? undefined : given.body
      }
      while (changed && ts.isParenthesizedExpression(changed)) changed = changed.expression
      if (!changed || !ts.isObjectLiteralExpression(changed) || node.arguments.length !== 1)
        throw refuse(
          context,
          node,
          'unsupported-store',
          'set takes what it changes, as set({ items: [] }) or set((state) => ({ count: state.count + 1 }))',
        )
      return changed.properties.map((property): ir.Statement => {
        const key = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
        const target = key && held.get(key)
        const value = ts.isPropertyAssignment(property)
          ? property.initializer
          : ts.isShorthandPropertyAssignment(property)
            ? property.name
            : undefined
        if (!target || !value)
          throw refuse(
            context,
            property,
            'unsupported-store',
            `The store has no value ${key ?? ''}`,
          )
        return {
          kind: 'assign',
          target,
          operator: '=',
          value: conform(lowerExpression(value, context, target.type), target.type, value, context),
          span: context.span(property),
        }
      })
    },
  }
  for (const { key, fn } of actions) {
    const signature = signatures.get(key)
    if (!signature || !fn.body) continue
    recover(diagnostics, () => {
      const inside: Context = { ...base, bindings, locals: new Map(), variables: new Map() }
      fn.parameters.forEach((parameter, position) => {
        const type = signature.parameters[position]?.type
        if (type && ts.isIdentifier(parameter.name)) declareLocal(inside, parameter.name, type)
      })
      const body = lowerBody(fn.body!, inside)
      const clash = outer.shared?.adopt({ ...signature, body, span: span(fn) })
      if (clash) diagnostics.push(clash)
    })
  }
  outer.stores.diagnostics.push(...diagnostics)
  if (diagnostics.length > 0) return null
  outer.stores.adopt(store)
  const members = new Map<string, Member>()
  for (const [key, state] of held) members.set(key, { kind: 'held', held: state })
  for (const [key, signature] of signatures) members.set(key, { kind: 'function', signature })
  return members
}
