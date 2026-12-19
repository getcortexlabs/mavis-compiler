import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  awaitedResult,
  conform,
  declareLocal,
  declaredSymbol,
  getterResult,
  isAsyncFunction,
  lowerBody,
  lowerExpression,
  lowerType,
  recover,
  refuse,
  storedInitial,
  type Context,
  type Signature,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { ReactBindings, imported } from './bindings.js'

/** What a context gives to the components that read it, by the name of each. */
export type Member =
  | { kind: 'held'; held: ir.StateReference | ir.ComputedReference }
  | { kind: 'setter'; held: ir.StateReference }
  | { kind: 'function'; signature: Signature }

export type Provided = ReadonlyMap<string, Member>

type FunctionNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression

const PROVIDER =
  'A provider declares useState, derived values and functions, and returns <Context.Provider value={{ … }}>{children}</Context.Provider>'

/** The contexts of an app, each read once, from its provider, the first time a component reads it. */
const read = new WeakMap<ts.Program, Map<ts.VariableDeclaration, Provided | null>>()

const isFunctionNode = (node: ts.Node | undefined): node is FunctionNode =>
  !!node &&
  (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node))

function callsReact(call: ts.CallExpression, name: string, checker: ts.TypeChecker): boolean {
  const origin = imported(call.expression, checker)
  return origin?.from === 'react' && origin.name === name
}

/** The `createContext` declaration that a name stands for. */
function contextNamed(node: ts.Node, checker: ts.TypeChecker): ts.VariableDeclaration | undefined {
  const declaration = declaredSymbol(node, checker)?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined
  const made = declaration.initializer
  const isMade = made && ts.isCallExpression(made) && callsReact(made, 'createContext', checker)
  return isMade ? declaration : undefined
}

/** The function that a name stands for, declared or written as a constant. */
function functionNamed(node: ts.Node, checker: ts.TypeChecker): FunctionNode | undefined {
  const declaration = declaredSymbol(node, checker)?.valueDeclaration
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration
  const value = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
  return value && isFunctionNode(value) ? value : undefined
}

/** `useContext(CartContext)`, or a hook of the app that reads one, as `useCart()`. */
function contextRead(
  call: ts.CallExpression,
  checker: ts.TypeChecker,
): ts.VariableDeclaration | undefined {
  if (callsReact(call, 'useContext', checker)) {
    const [given] = call.arguments
    return given && contextNamed(given, checker)
  }
  const hook = functionNamed(call.expression, checker)
  if (!hook?.body || hook.getSourceFile().isDeclarationFile) return undefined
  let found: ts.VariableDeclaration | undefined
  const look = (node: ts.Node): void => {
    if (found) return
    if (ts.isCallExpression(node) && callsReact(node, 'useContext', checker)) {
      const [given] = node.arguments
      found = given && contextNamed(given, checker)
      return
    }
    ts.forEachChild(node, look)
  }
  look(hook.body)
  return found
}

/** `<CartContext.Provider value={…}>`, as the last thing a provider returns. */
function providing(fn: FunctionNode, checker: ts.TypeChecker) {
  const body = fn.body
  const last = body && ts.isBlock(body) ? body.statements.at(-1) : undefined
  let returned = last && ts.isReturnStatement(last) ? last.expression : undefined
  while (returned && ts.isParenthesizedExpression(returned)) returned = returned.expression
  if (!returned || !ts.isJsxElement(returned)) return undefined
  const tag = returned.openingElement.tagName
  if (!ts.isPropertyAccessExpression(tag) || tag.name.text !== 'Provider') return undefined
  const context = contextNamed(tag.expression, checker)
  return context && { context, element: returned }
}

/** The provider of a context: the function of its file that returns its `Provider`. */
function providerOf(
  context: ts.VariableDeclaration,
  checker: ts.TypeChecker,
): { fn: FunctionNode; element: ts.JsxElement } | undefined {
  for (const statement of context.getSourceFile().statements) {
    const written: (ts.Node | undefined)[] = ts.isFunctionDeclaration(statement)
      ? [statement]
      : ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.map(({ initializer }) => initializer)
        : []
    for (const fn of written) {
      if (!isFunctionNode(fn)) continue
      const found = providing(fn, checker)
      if (found?.context === context) return { fn, element: found.element }
    }
  }
  return undefined
}

/** Whether a tag shows the provider of a context, which shows what it is given. */
export function isProvider(tag: ts.JsxTagNameExpression, checker: ts.TypeChecker): boolean {
  const fn = functionNamed(tag, checker)
  return fn !== undefined && providing(fn, checker) !== undefined
}

/** Whether a name that a component imports is a context, its provider or a hook that reads it. */
export function importsContext(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  if (contextNamed(name, checker) || isProvider(name, checker)) return true
  const fn = functionNamed(name, checker)
  if (!fn?.body) return false
  let reads = false
  const look = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && callsReact(node, 'useContext', checker)) reads = true
    if (!reads) ts.forEachChild(node, look)
  }
  look(fn.body)
  return reads
}

/**
 * What a call that reads a context gives: undefined when the call reads none, and null when its
 * provider is refused, which is said where the provider is written.
 */
export function provided(call: ts.CallExpression, c: Context): Provided | null | undefined {
  const context = contextRead(call, c.checker)
  if (!context) return undefined
  const known = read.get(c.program) ?? new Map<ts.VariableDeclaration, Provided | null>()
  read.set(c.program, known)
  if (!known.has(context)) {
    known.set(context, null)
    known.set(context, lowerProvider(context, c))
  }
  return known.get(context)
}

/**
 * A provider is a store, made once for the whole app: its states are the store's, its derived
 * values are computed values of the store, and its functions are copied into the components
 * that read the context.
 */
function lowerProvider(context: ts.VariableDeclaration, outer: Context): Provided | null {
  const { checker } = outer
  const found = providerOf(context, checker)
  const source = context.getSourceFile()
  const span = outer.stores?.spans(source)
  if (!span || !outer.stores) return null
  const bindings = new ReactBindings(checker)
  const c: Context = {
    ...outer,
    bindings,
    locals: new Map(),
    variables: new Map(),
    diagnostics: [],
    span,
    result: undefined,
    async: undefined,
    catching: undefined,
  }
  const stores = outer.stores
  const fail = (node: ts.Node, message: string) =>
    c.diagnostics.push({ code: 'unsupported-context', message, span: span(node) })
  if (!found?.fn.body || !ts.isBlock(found.fn.body)) {
    fail(context, PROVIDER)
    stores.diagnostics.push(...c.diagnostics)
    return null
  }
  const named =
    found.fn.name ?? (ts.isVariableDeclaration(found.fn.parent) ? found.fn.parent.name : undefined)
  const written = named && ts.isIdentifier(named) ? named.text : 'Context'
  const name = `${written.replace(/Provider$/, '') || 'Context'}Store`
  const store: ir.Store = { name, state: [], computed: [], span: span(found.fn) }
  const symbol = (node: ts.Node) => checker.getSymbolAtLocation(node)
  const functions: { node: FunctionNode; signature: Signature; at: ts.Node }[] = []
  const pending: (() => void)[] = []

  const declareFunction = (id: ts.Identifier, node: FunctionNode, at: ts.Node) => {
    if (!node.body || node.typeParameters || node.asteriskToken) return fail(at, PROVIDER)
    const parameters = node.parameters.map((p) =>
      ts.isIdentifier(p.name) && !p.initializer && !p.dotDotDotToken && !p.questionToken
        ? { name: p.name.text, type: lowerType(checker.getTypeAtLocation(p), p, c) }
        : undefined,
    )
    if (parameters.includes(undefined))
      return fail(at, 'A function takes named required parameters')
    const returned = checker.getSignatureFromDeclaration(node)?.getReturnType()
    const isAsync = isAsyncFunction(node)
    const signature: Signature = {
      name: id.text,
      parameters: parameters as ir.Parameter[],
      result: isAsync
        ? awaitedResult(node, id, c)
        : !returned || returned.flags & ts.TypeFlags.Void
          ? undefined
          : lowerType(returned, id, c),
      ...(isAsync && { async: true as const }),
    }
    const own = symbol(id)
    if (own) bindings.functions.set(own, signature)
    functions.push({ node, signature, at })
  }

  for (const statement of found.fn.body.statements.slice(0, -1)) {
    recover(c.diagnostics, () => {
      if (ts.isFunctionDeclaration(statement) && statement.name) {
        return declareFunction(statement.name, statement, statement)
      }
      const isConstant =
        ts.isVariableStatement(statement) &&
        (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
      if (!isConstant) return fail(statement, PROVIDER)
      for (const d of statement.declarationList.declarations) {
        const init = d.initializer
        if (!init) {
          fail(d, PROVIDER)
          continue
        }
        if (ts.isIdentifier(d.name) && isFunctionNode(init)) {
          declareFunction(d.name, init, d)
          continue
        }
        const call = ts.isCallExpression(init) ? init : undefined
        if (call && callsReact(call, 'useState', checker) && ts.isArrayBindingPattern(d.name)) {
          const [first, second] = d.name.elements
          const value =
            first && ts.isBindingElement(first) && ts.isIdentifier(first.name)
              ? first.name
              : undefined
          const setter =
            second && ts.isBindingElement(second) && ts.isIdentifier(second.name)
              ? second.name
              : undefined
          const [given] = call.arguments
          if (!value || !given || call.arguments.length !== 1 || isFunctionNode(given)) {
            fail(d, 'Destructure useState as [value, setValue], with its initial value')
            continue
          }
          const type = lowerType(checker.getTypeAtLocation(value), value, c)
          const held: ir.StateReference = { kind: 'state', name: value.text, store: name, type }
          const own = symbol(value)
          if (own) bindings.held.set(own, held)
          const writes = setter && symbol(setter)
          if (writes) bindings.setters.set(writes, held)
          pending.push(() => {
            const initially = { ...c, bindings: new ReactBindings(checker) }
            const { value: seed, storageKey, secure } = storedInitial(given, c)
            const initial = conform(lowerExpression(seed, initially, type), type, seed, c)
            store.state.push({
              ...(storageKey && { storageKey }),
              ...(secure && { secure }),
              name: held.name,
              type,
              initial,
              span: span(value),
            })
          })
          continue
        }
        if (!ts.isIdentifier(d.name)) {
          fail(d, PROVIDER)
          continue
        }
        const memo =
          call && callsReact(call, 'useMemo', checker) ? getterResult(call.arguments[0]) : undefined
        if (call && !memo && imported(call.expression, checker)?.from === 'react') {
          fail(d, PROVIDER)
          continue
        }
        const id = d.name
        const value = memo ?? init
        const type = lowerType(checker.getTypeAtLocation(id), id, c)
        const held: ir.ComputedReference = { kind: 'computed', name: id.text, store: name, type }
        const own = symbol(id)
        if (own) bindings.held.set(own, held)
        pending.push(() => {
          const lowered = conform(lowerExpression(value, c, type), type, value, c)
          store.computed.push({ name: held.name, type, value: lowered, span: span(id) })
        })
      }
    })
  }
  for (const lower of pending) recover(c.diagnostics, lower)

  const members = new Map<string, Member>()
  const given = found.element.openingElement.attributes.properties.find(
    (p) => ts.isJsxAttribute(p) && p.name.getText() === 'value',
  )
  const initializer = given && ts.isJsxAttribute(given) ? given.initializer : undefined
  const object =
    initializer &&
    ts.isJsxExpression(initializer) &&
    initializer.expression &&
    ts.isObjectLiteralExpression(initializer.expression)
      ? initializer.expression
      : undefined
  if (!object) fail(found.element, PROVIDER)
  for (const property of object?.properties ?? []) {
    const value = ts.isShorthandPropertyAssignment(property)
      ? property.name
      : ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)
        ? property.initializer
        : undefined
    const key = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
    const own =
      value &&
      (ts.isShorthandPropertyAssignment(property)
        ? checker.getShorthandAssignmentValueSymbol(property)
        : symbol(value))
    const held = own && bindings.held.get(own)
    const setter = own && bindings.setters.get(own)
    const signature = own && bindings.functions.get(own)
    if (!key || !(held || setter || signature)) {
      fail(
        property,
        'The value of a provider names its states, derived values, setters and functions',
      )
      continue
    }
    members.set(
      key,
      held && held.kind !== 'prop'
        ? { kind: 'held', held }
        : setter
          ? { kind: 'setter', held: setter }
          : { kind: 'function', signature: signature! },
    )
  }

  for (const { node, signature, at } of functions) {
    recover(c.diagnostics, () => {
      const inside: Context = {
        ...c,
        locals: new Map(),
        variables: new Map(),
        result: signature.result,
        async: signature.async,
      }
      node.parameters.forEach((parameter, position) => {
        const type = signature.parameters[position]?.type
        if (type && ts.isIdentifier(parameter.name)) declareLocal(inside, parameter.name, type)
      })
      const body = lowerBody(node.body!, inside)
      const declaration: ir.FunctionDeclaration = { ...signature, body, span: span(at) }
      const clash = outer.shared?.adopt(declaration)
      if (clash) c.diagnostics.push(clash)
    })
  }

  stores.diagnostics.push(...c.diagnostics)
  if (c.diagnostics.length > 0) return null
  stores.adopt(store)
  return members
}
