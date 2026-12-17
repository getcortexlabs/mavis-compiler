import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { builtinCall } from './json.js'
import { inlineFunction, soleResult } from './getter.js'
import { lowerExpression } from './expression.js'
import { scriptDeclaration } from '../symbols.js'
import { declarationOf } from './frame.js'
import { conform, describeType } from './type.js'

const CORE = '@nativescript/core'
const SETTINGS = '@nativescript/core/application-settings'
const CODE = 'unsupported-settings'

const KINDS: Readonly<Record<string, ir.Type>> = {
  String: { kind: 'string' },
  Number: { kind: 'double' },
  Boolean: { kind: 'boolean' },
}

/**
 * The function of ApplicationSettings that a call makes: `getString` for
 * `ApplicationSettings.getString('name')`, and for `getString('name')` imported from
 * `@nativescript/core/application-settings`.
 */
export function settingsMethod(
  node: ts.CallExpression,
  checker: ts.TypeChecker,
): string | undefined {
  const callee = node.expression
  const named = ts.isPropertyAccessExpression(callee) ? callee.expression : callee
  if (!ts.isIdentifier(named)) return undefined
  const declaration = declarationOf(named, checker)
  if (!declaration) return undefined
  const from = (module: ts.Expression) => (ts.isStringLiteral(module) ? module.text : undefined)
  if (ts.isPropertyAccessExpression(callee)) {
    if (ts.isImportSpecifier(declaration)) {
      const imported = (declaration.propertyName ?? declaration.name).text
      const module = from(declaration.parent.parent.parent.moduleSpecifier)
      return module === CORE && imported === 'ApplicationSettings' ? callee.name.text : undefined
    }
    return ts.isNamespaceImport(declaration) &&
      from(declaration.parent.parent.moduleSpecifier) === SETTINGS
      ? callee.name.text
      : undefined
  }
  if (!ts.isImportSpecifier(declaration)) return undefined
  return from(declaration.parent.parent.parent.moduleSpecifier) === SETTINGS
    ? (declaration.propertyName ?? declaration.name).text
    : undefined
}

// Resolve the actual declaration, never a string literal type asserted on a dynamic key.
function settingKey(node: ts.Expression, checker: ts.TypeChecker): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text
  if (!ts.isIdentifier(node)) return
  const declaration = scriptDeclaration(node, checker)
  if (
    !declaration ||
    !ts.isVariableDeclaration(declaration) ||
    !ts.isVariableDeclarationList(declaration.parent) ||
    !(declaration.parent.flags & ts.NodeFlags.Const)
  )
    return
  const value = declaration.initializer
  return value && ts.isStringLiteralLike(value) ? value.text : undefined
}

/** The type of what is kept under each key, as the gets and sets of the whole app give it. */
const kinds = new WeakMap<ts.Program, Map<string, ir.Type | null>>()

function keptTypes(context: Context): Map<string, ir.Type | null> {
  const known = kinds.get(context.program)
  if (known) return known
  const found = new Map<string, ir.Type | null>()
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const method = settingsMethod(node, context.checker)
      const kind = method && /^(?:get|set)(String|Number|Boolean)$/.exec(method)?.[1]
      const key = kind && node.arguments[0] && settingKey(node.arguments[0], context.checker)
      if (kind && key !== undefined) {
        const type = KINDS[kind]!
        const before = found.get(key)
        found.set(key, before === undefined || before?.kind === type.kind ? type : null)
      }
    }
    ts.forEachChild(node, visit)
  }
  for (const source of context.program.getSourceFiles()) {
    if (source.isDeclarationFile || source.fileName.includes('/node_modules/')) continue
    visit(source)
  }
  kinds.set(context.program, found)
  return found
}

/** The state shared by all reads and writes of the same static key. */
function kept(node: ts.CallExpression, method: string, context: Context): ir.StateReference {
  const [key] = node.arguments
  const name = key && settingKey(key, context.checker)
  if (!key || name === undefined)
    throw refuse(
      context,
      key ?? node,
      CODE,
      `${method} takes a string literal or a const initialized with one`,
    )
  const type = keptTypes(context).get(name)
  if (type === null)
    throw refuse(context, key, CODE, `${name} is kept as one type, the same in every get and set`)
  if (type === undefined)
    throw refuse(
      context,
      key,
      CODE,
      `Nothing gets or sets ${name} with a type, as setString or getNumber do`,
    )
  const stores = context.stores ?? context.settings
  if (!stores) throw refuse(context, node, CODE, 'ApplicationSettings is not supported here')
  return stores.setting(name, type, context.span(node))
}

/** Some other module of `@nativescript/core`, as `Dialogs` or `Utils`, which is not supported. */
function coreModule(node: ts.CallExpression, context: Context): string | undefined {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression))
    return undefined
  const declaration = declarationOf(callee.expression, context.checker)
  if (!declaration || !ts.isImportSpecifier(declaration)) return undefined
  const module = declaration.parent.parent.parent.moduleSpecifier
  if (!ts.isStringLiteral(module) || !module.text.startsWith(CORE)) return undefined
  return `${(declaration.propertyName ?? declaration.name).text}.${callee.name.text}`
}

const HINTS: Readonly<Record<string, string>> = {
  Dialogs: ': show an <Alert v-model="shown" title="…"> in the Page',
}

/** `getString('name', '')`, which reads what is kept, and `hasKey('name')`, whether there is any. */
export function lowerSetting(node: ts.CallExpression, context: Context): ir.Expression | undefined {
  const method = settingsMethod(node, context.checker)
  if (!method) {
    const other = coreModule(node, context)
    if (!other) return undefined
    const hint = HINTS[other.split('.')[0]!] ?? ''
    throw refuse(context, node, CODE, `${other} of @nativescript/core is not supported yet${hint}`)
  }
  const get = /^get(String|Number|Boolean)$/.exec(method)
  if (get || method === 'hasKey') {
    const state = kept(node, method, context)
    const [, fallback, ...more] = node.arguments
    if (more.length > 0 || (fallback && !get))
      throw refuse(context, more[0] ?? fallback!, CODE, `${method} takes a key and a default`)
    if (!get) return { kind: 'present', value: state, type: { kind: 'boolean' } }
    if (!fallback) return state
    const type = (state.type as ir.OptionalType).of
    const value = conform(lowerExpression(fallback, context, type), type, fallback, context)
    return { kind: 'coalesce', value: state, fallback: value, type }
  }
  if (/^(?:set(?:String|Number|Boolean)|remove|clear)$/.test(method))
    throw refuse(context, node, CODE, `${method} changes what is kept: call it on its own`)
  throw refuse(context, node, CODE, `ApplicationSettings.${method} is not supported yet`)
}

/** `setString('name', name)`, which keeps a value under a key, and `remove('name')`. */
export function settingsUpdates(node: ts.Expression, context: Context): ir.Statement[] | undefined {
  if (!ts.isCallExpression(node)) return undefined
  const method = settingsMethod(node, context.checker)
  if (!method) {
    if (
      coreModule(node, context) === 'Utils.copyToClipboard' &&
      node.arguments.length === 1 &&
      context.stores?.nativeScript
    )
      return
    lowerSetting(node, context)
    return undefined
  }
  const span = context.span(node)
  const set = /^set(String|Number|Boolean)$/.exec(method)
  if (set) {
    const state = kept(node, method, context)
    const [, written, ...more] = node.arguments
    if (!written || more.length > 0)
      throw refuse(context, node, CODE, `${method} takes a key and the value to keep`)
    const type = (state.type as ir.OptionalType).of
    const value = lowerExpression(written, context, type)
    if (!ir.sameType(value.type, type))
      throw refuse(
        context,
        written,
        CODE,
        `${method} keeps ${describeType(type)}, and this is ${describeType(value.type)}`,
      )
    return [{ kind: 'assign', target: state, operator: '=', value, span }]
  }
  if (method === 'remove') {
    const state = kept(node, method, context)
    if (node.arguments.length > 1) throw refuse(context, node, CODE, 'remove takes a key')
    const nothing: ir.Expression = { kind: 'nothing', type: state.type as ir.OptionalType }
    return [{ kind: 'assign', target: state, operator: '=', value: nothing, span }]
  }
  if (method === 'clear')
    throw refuse(context, node, CODE, 'clear is not supported yet: remove each key')
  return undefined
}

/** Compile module watch(ref, value => ApplicationSettings.set*(key, value)) once on
 * the owning store. Never attach a second observer when another page reads that store. */
export function watchSetting(call: ts.CallExpression, store: ir.Store, context: Context): void {
  const fail = () =>
    refuse(
      context,
      call,
      'unsupported-watch',
      'A module watch saves its own ref to ApplicationSettings using the new value or JSON.stringify(value). Only flush: "sync" is supported as an explicit option',
    )
  const [source, callback, options, extra] = call.arguments
  if (!source || !ts.isIdentifier(source) || extra) throw fail()
  const held = context.stores?.of(source)
  const state =
    held?.kind === 'state' &&
    held.store === store.name &&
    store.state.find((s) => s.name === held.name)
  if (!state || state.setting || call.getStart() < sourceDeclarationStart(source, context))
    throw fail()
  if (options) {
    if (!ts.isObjectLiteralExpression(options)) throw fail()
    for (const flag of options.properties)
      if (
        !ts.isPropertyAssignment(flag) ||
        !ts.isIdentifier(flag.name) ||
        flag.name.text !== 'flush' ||
        !ts.isStringLiteralLike(flag.initializer) ||
        flag.initializer.text !== 'sync'
      )
        throw fail()
  }
  const fn = inlineFunction(callback)
  const param = fn?.parameters[0]
  if (
    !fn ||
    fn.parameters.length !== 1 ||
    !param ||
    !ts.isIdentifier(param.name) ||
    param.initializer ||
    param.dotDotDotToken
  )
    throw fail()
  const only =
    ts.isBlock(fn.body) && fn.body.statements.length === 1 ? fn.body.statements[0] : undefined
  const write = only && ts.isExpressionStatement(only) ? only.expression : soleResult(fn)
  if (!write || !ts.isCallExpression(write) || write.arguments.length !== 2) throw fail()
  const method = settingsMethod(write, context.checker)
  if (!method || !/^set(String|Boolean|Number)$/.test(method)) throw fail()
  const input = write.arguments[1]!
  const json =
    ts.isCallExpression(input) &&
    input.arguments.length === 1 &&
    builtinCall(input, 'JSON', 'stringify', context)
  const value = json && ts.isCallExpression(input) ? input.arguments[0]! : input
  if (
    !ts.isIdentifier(value) ||
    context.checker.getSymbolAtLocation(value) !== context.checker.getSymbolAtLocation(param.name)
  )
    throw fail()
  const target = kept(write, method, context)
  const expected = ir.present(target.type)
  if (json ? expected.kind !== 'string' : !ir.sameType(expected, state.type)) throw fail()
  state.setting = { target, json }
}

function sourceDeclarationStart(source: ts.Identifier, context: Context): number {
  return scriptDeclaration(source, context.checker)?.getStart() ?? Infinity
}
