import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Draft, Imported } from '@getcortexlabs/mavis-compiler-frontend'
import {
  conform,
  declareLocal,
  declareModel,
  declareType,
  getterResult,
  isTypeDeclaration,
  lowerBody,
  lowerStatements,
  onlyStopsTimers,
  withoutUnreadTimers,
  lowerExpression,
  lowerType,
  readFields,
  refuse,
  supportedType,
  storedInitial,
  AXIOS_MODULE,
  HTTP_MODULE,
  importsAxios,
  LINKS_MODULE,
  BACKGROUND_MODULE,
  isOnBackground,
  lowerBackground,
  I18N_MODULE,
  STORAGE_MODULE,
  isOnLink,
  lowerLink,
  type Context,
  type Held,
  type PendingModel,
  type Signature,
  isAsyncFunction,
  endsInChain,
  awaitedResult,
  namedFunction,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { ReactBindings, imported, UI, type Tables } from './bindings.js'
import { render } from './jsx.js'
import { importsContext, provided, type Provided } from './context.js'
import { SELECTED, zustandHook, zustandRead } from './zustand.js'
import {
  declaredIn,
  forwardsRef,
  isComponentName,
  primaryOf,
  shapeOf,
  unwrappedFunction,
  type FunctionNode,
} from './components.js'
import { isAnimation, isMapping, keptValue, refuseUnmade, stopsMotion } from './native/animated.js'
import { isIconModule } from './native/icons.js'
import { isSpreadOnShapes, isSvgModule } from './native/svg.js'
import { NATIVE_MODULES } from './native/project.js'
import { evaluate, initializerOf, unwrapped } from './native/static.js'
import { createsStyles } from './native/styles.js'
import { makesTabs } from './native/tabs.js'
import { ROUTER_MODULES } from './router.js'
import { isNavigationType, makesStack, NAVIGATION_MODULES } from './navigation.js'

/** The names and the values of the parameters of one call of a hook. */
interface HookScope {
  tables: Tables
  aliases: Map<ts.Symbol, ir.Expression>
}

/** A statement of the component or of a hook it calls, or what ends reading a hook's call. */
type Queued =
  | { s: ts.Statement; scope?: HookScope; rename?: (identifier: ts.Identifier) => string }
  | { done: () => void }

const HOOK =
  'A hook declares state, refs, memos, effects and functions, and returns what the component uses, as in return { count, increment } or return [on, toggle]'
const DESTRUCTURE_HOOK =
  'Destructure what a hook gives, as in const { count, increment } = useCounter() or const [on, toggle] = useToggle()'
const isFunction = (node: ts.Node | undefined): node is FunctionNode =>
  !!node &&
  (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node))
const has = (node: FunctionNode, kind: ts.SyntaxKind) =>
  node.modifiers?.some((m) => m.kind === kind)
const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node

/** The function that `memo(…)` or `useCallback(…, [])` is given, or the expression itself. */
function wrapped(node: ts.Expression, wrapper: string, checker: ts.TypeChecker): ts.Expression {
  const call = unwrap(node)
  const origin = ts.isCallExpression(call) ? imported(call.expression, checker) : undefined
  const [given] = ts.isCallExpression(call) ? call.arguments : []
  return given && origin?.from === 'react' && origin.name === wrapper ? unwrap(given) : call
}

/** Whether a function gives views, and not a value: it is laid out where it is called. */
function rendersViews(node: FunctionNode, checker: ts.TypeChecker): boolean {
  const result = checker.getSignatureFromDeclaration(node)?.getReturnType()
  const parts = result?.isUnion() ? result.types : result ? [result] : []
  return parts.some((part) => ['Element', 'ReactElement'].includes(part.symbol?.name ?? ''))
}

/** A constant of a React Native file that is worked out before the app runs, as its styles are. */
function isSettled(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  const initial = initializerOf(name, checker)
  if (!initial) return false
  const node = unwrapped(initial)
  const isPicture = ts.isCallExpression(node) && node.expression.getText() === 'require'
  return isPicture || createsStyles(node, checker) || evaluate(node, checker) !== undefined
}

/** Which component of a file to read, and what the file holds besides it. */
export interface Chosen {
  /** The component to read, when it is not the one the file is known by. */
  component: string | undefined
  /** Every component that the file names, whichever of its components shows it. */
  known: ReadonlySet<string>
  /** Whether the types of the file are for every component, as those of a file of several are. */
  shares: boolean
}

function componentFunction(
  source: ts.SourceFile,
  chosen: Chosen,
  sheets: ReadonlySet<string>,
  context: Context,
  native: boolean,
): FunctionNode {
  const { checker } = context
  const { known } = chosen
  const shape = shapeOf(source)
  const name = chosen.component ?? primaryOf(shape, source.fileName)
  const declared = name === undefined ? undefined : declaredIn(shape, name)
  const fn = declared?.fn
  for (const s of source.statements) {
    if (
      s === declared?.owner ||
      isTypeDeclaration(s) ||
      ts.isEmptyStatement(s) ||
      ts.isFunctionDeclaration(s) ||
      ts.isExportAssignment(s) ||
      ts.isExportDeclaration(s)
    )
      continue
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
      const from = s.moduleSpecifier.text,
        c = s.importClause
      if (
        from === 'react' ||
        from === UI ||
        from === STORAGE_MODULE ||
        from === HTTP_MODULE ||
        from === AXIOS_MODULE ||
        from === LINKS_MODULE ||
        from === BACKGROUND_MODULE ||
        from === I18N_MODULE ||
        ROUTER_MODULES.has(from) ||
        NAVIGATION_MODULES.has(from) ||
        NATIVE_MODULES.has(from) ||
        (native && (isIconModule(from) || isSvgModule(from))) ||
        (native && /\.(png|jpe?g)$/.test(from)) ||
        c?.isTypeOnly ||
        (!c && sheets.has(from)) ||
        (c?.name && known.has(c.name.text))
      )
        continue
      const isRead = (e: ts.ImportSpecifier) => {
        const sym = context.checker.getSymbolAtLocation(e.name)
        return (
          e.isTypeOnly ||
          known.has(e.name.text) ||
          (native && isSettled(e.name, checker)) ||
          (sym && !(context.checker.getAliasedSymbol(sym).flags & ts.SymbolFlags.Value)) ||
          context.natives?.of(e.name) !== undefined ||
          context.shared?.of(e.name) !== undefined ||
          context.shared?.hook(e.name) !== undefined ||
          importsContext(e.name, context.checker) ||
          makesRouter(e.name, context.checker) ||
          zustandHook(e.name, context.checker) !== undefined ||
          importsAxios(e.name, context.checker)
        )
      }
      const named =
        c?.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : []
      if (c && !c.name && named.length > 0 && named.every(isRead)) continue
      const module = checker.getSymbolAtLocation(s.moduleSpecifier)?.declarations?.[0]
      const isPackage = !module || /[\\/]node_modules[\\/]/.test(module.getSourceFile().fileName)
      if (isPackage)
        throw refuse(
          context,
          s.moduleSpecifier,
          'unsupported-import',
          `${from} is a package that Mavis Compiler does not read yet`,
        )
      const unread: ts.Node[] = [
        ...(c?.name ? [c.name] : []),
        ...(c?.namedBindings && ts.isNamespaceImport(c.namedBindings) ? [c.namedBindings] : []),
        ...named.filter((e) => !isRead(e)).map((e) => e.name),
      ]
      const last = unread.pop() ?? s
      const unreadable = (node: ts.Node) =>
        refuse(
          context,
          node,
          'unsupported-import',
          node === s
            ? `${from} is imported for what it does as it loads, which is not supported yet`
            : `${ts.isNamespaceImport(node) ? node.name.text : node.getText()} of ${from} is not a component, a hook, a function or a constant that is worked out before the app runs`,
        )
      for (const node of unread) context.diagnostics.push(unreadable(node).diagnostic)
      throw unreadable(last)
    }
    if (
      ts.isVariableStatement(s) &&
      s.declarationList.declarations.every(
        ({ name, initializer }) =>
          makesStack(initializer, checker) ||
          makesTabs(initializer, checker) ||
          (initializer && isFunction(unwrappedFunction(initializer))) ||
          (native && ts.isIdentifier(name) && isSettled(name, checker)),
      )
    )
      continue
    if (native && ts.isVariableStatement(s))
      for (const { initializer } of s.declarationList.declarations)
        refuseUnmade(initializer, context)
    throw refuse(
      context,
      s,
      'unsupported-declaration',
      'At its top, a TSX file declares function components, the functions and the hooks they call, types, and constants that are worked out before the app runs',
    )
  }
  const exported = [...new Set(shape.exports.values())].filter(
    (each) => isComponentName(each) && shape.functions.has(each),
  )
  if (!fn && exported.length > 1)
    throw refuse(
      context,
      source,
      'unsupported-component',
      `This file exports ${exported.join(', ')} and none is named as the file: export the one to show as the default`,
    )
  if (
    !fn ||
    !fn.body ||
    fn.typeParameters ||
    fn.asteriskToken ||
    has(fn, ts.SyntaxKind.AsyncKeyword)
  )
    throw refuse(
      context,
      source,
      'unsupported-component',
      'Export one synchronous React function component from the file',
    )
  const made = declared && ts.isVariableStatement(declared.owner) ? declared.owner : undefined
  const wrapper = made?.declarationList.declarations.find(
    ({ initializer }) => initializer && unwrappedFunction(initializer) === fn,
  )?.initializer
  const given =
    wrapper ??
    (declared && ts.isExportAssignment(declared.owner) ? declared.owner.expression : undefined)
  if (given && forwardsRef(given))
    throw refuse(
      context,
      given,
      'unsupported-component',
      'A component that is given a ref with forwardRef is not supported yet',
    )
  return fn
}

/** Whether a prop holds a style of React Native, as `style` and `containerStyle` do. */
function holdsStyle(name: string, type: ts.Type, checker: ts.TypeChecker): boolean {
  if (name !== 'style' && !name.endsWith('Style')) return false
  const written = checker.typeToString(checker.getNonNullableType(type))
  return /\b(StyleProp|ViewStyle|TextStyle|ImageStyle)\b/.test(written)
}

/** Whether a prop holds views, as `ReactNode`, `ReactElement` and `JSX.Element` say. */
function holdsViews(type: ts.Type, checker: ts.TypeChecker): boolean {
  const named = (each: ts.Type) => {
    const name = (each.aliasSymbol ?? each.getSymbol())?.name
    return name === 'ReactNode' || name === 'ReactElement' || name === 'Element'
  }
  if (named(type)) return true
  const given = checker.getNonNullableType(type)
  return named(given) || (given.isUnion() && given.types.some(named))
}

/**
 * The props for views that the component asks about, as in `icon && <View>{icon}</View>`, by
 * their names: every reading of one that is not the place where its views are shown.
 */
function slotsAsked(fn: FunctionNode, bindings: ReactBindings): string[] {
  const asked: string[] = []
  const shows = (node: ts.Node): boolean => {
    const { parent } = node
    if (ts.isParenthesizedExpression(parent)) return shows(parent)
    if (ts.isJsxExpression(parent)) return !ts.isJsxAttribute(parent.parent)
    const falls =
      ts.isBinaryExpression(parent) &&
      parent.left === node &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    return falls && shows(parent)
  }
  const visit = (node: ts.Node): void => {
    const slot = ts.isBindingElement(node.parent) ? undefined : bindings.slot(node)
    if (slot && !shows(node)) {
      const name = [...bindings.slotProps].find(([, each]) => each === slot)?.[0]
      if (name) asked.push(name)
      return
    }
    ts.forEachChild(node, visit)
  }
  if (fn.body) visit(fn.body)
  return asked
}

function declareProps(
  fn: FunctionNode,
  bindings: ReactBindings,
  c: Context,
  out: Omit<ir.Component, 'view'>,
) {
  const [param, extra] = fn.parameters
  if (!param) return
  if (extra || param.initializer || param.dotDotDotToken || param.questionToken)
    throw refuse(
      c,
      param,
      'unsupported-props',
      'A function component takes one required props object',
    )
  const type = c.checker.getTypeAtLocation(param)
  const navigation = new Set<string>()
  const pattern = ts.isObjectBindingPattern(param.name) ? param.name : undefined
  const initial = new Map<string, ts.Expression>()
  for (const e of pattern?.elements ?? []) {
    if (e.initializer && !e.dotDotDotToken && ts.isIdentifier(e.name))
      initial.set((e.propertyName ?? e.name).getText(), e.initializer)
  }
  for (const p of c.checker.getPropertiesOfType(type)) {
    const decl = p.valueDeclaration ?? p.declarations?.[0] ?? param
    const span = c.span(decl.getSourceFile() === param.getSourceFile() ? decl : param)
    const pt = c.checker.getTypeOfSymbolAtLocation(p, param)
    if ((p.name === 'navigation' || p.name === 'route') && isNavigationType(pt)) {
      navigation.add(p.name)
      continue
    }
    const views = holdsViews(pt, c.checker)
    if (p.name === 'children' || views) {
      if (!views)
        throw refuse(
          c,
          param,
          'unsupported-props',
          'children takes views, as ReactNode says: give text and functions in props of their own',
        )
      const slot = p.name === 'children' ? ir.DEFAULT_SLOT : p.name
      bindings.slotProps.set(p.name, slot)
      ;(out.slots ??= []).push({ name: slot, fallback: false, span })
      continue
    }
    if (bindings.isNative && holdsStyle(p.name, pt, c.checker)) {
      bindings.boxProps.add(p.name)
      continue
    }
    const called = c.checker.getNonNullableType(pt)
    const [signature] = called.getCallSignatures()
    if (signature) {
      if (
        !/^on[A-Z]/.test(p.name) ||
        called.getCallSignatures().length !== 1 ||
        !(signature.getReturnType().flags & ts.TypeFlags.Void)
      )
        throw refuse(
          c,
          param,
          'unsupported-events',
          'A callback prop is named onEvent and returns void',
        )
      const parameters = signature.parameters.map((sym): ir.Parameter => {
        const d = sym.valueDeclaration
        if (
          !d ||
          !ts.isParameter(d) ||
          !ts.isIdentifier(d.name) ||
          d.dotDotDotToken ||
          d.questionToken ||
          d.initializer
        )
          throw refuse(
            c,
            param,
            'unsupported-events',
            'A callback takes named, required parameters',
          )
        return {
          name: sym.name,
          type: lowerType(c.checker.getTypeOfSymbolAtLocation(sym, param), param, c),
        }
      })
      const event = { name: p.name[2]!.toLowerCase() + p.name.slice(3), parameters, span }
      bindings.callbacks.set(p.name, event)
      out.events.push(event)
    } else {
      const written = lowerType(pt, param, c)
      const otherwise = initial.get(p.name)
      const kind = otherwise && written.kind === 'optional' ? written.of : written
      bindings.props.set(p.name, { kind: 'prop', name: p.name, type: kind })
      out.props.push({
        name: p.name,
        type: kind,
        ...(otherwise
          ? { default: conform(lowerExpression(otherwise, c), kind, otherwise, c) }
          : kind.kind === 'optional' && { default: { kind: 'nothing' as const, type: kind } }),
        span,
      })
    }
  }
  const asked = pattern ? [] : slotsAsked(fn, bindings)
  for (const e of pattern?.elements ?? []) {
    if (e.dotDotDotToken || !ts.isIdentifier(e.name)) continue
    const written = (e.propertyName ?? e.name).getText()
    const slot = bindings.slotProps.get(written)
    const symbol = bindings.symbol(e.name)
    if (slot && symbol) bindings.slots.set(symbol, slot)
    if (symbol && bindings.boxProps.has(written)) bindings.boxes.set(symbol, written)
  }
  if (pattern) asked.push(...slotsAsked(fn, bindings))
  for (const name of new Set(asked)) {
    const given = {
      kind: 'prop' as const,
      name: `${name}Given`,
      type: { kind: 'boolean' as const },
    }
    if (out.props.some((prop) => prop.name === given.name)) continue
    bindings.props.set(name, given)
    out.props.push({
      name: given.name,
      type: given.type,
      default: { kind: 'literal', value: false, type: given.type },
      span: c.span(param),
    })
  }
  for (const value of [...out.props, ...out.events.flatMap((e) => e.parameters)]) {
    if (c.models.kept(value.type))
      throw refuse(
        c,
        param,
        'unsupported-props',
        'Declare models passed between components in a shared .ts file',
      )
  }
  if (ts.isIdentifier(param.name)) {
    bindings.propsObject = bindings.symbol(param.name)
    return
  }
  if (!ts.isObjectBindingPattern(param.name))
    throw refuse(
      c,
      param,
      'unsupported-props',
      'Destructure named props or read them from a props parameter',
    )
  for (const e of param.name.elements) {
    const name = (e.propertyName ?? e.name).getText()
    if (e.dotDotDotToken)
      throw refuse(
        c,
        e,
        'unsupported-props',
        'Name each prop that the component takes: the props that are left over cannot be handed on yet',
      )
    if (!ts.isIdentifier(e.name) || (e.propertyName && !ts.isIdentifier(e.propertyName)))
      throw refuse(c, e, 'unsupported-props', 'Take each prop apart by its name')
    if (bindings.boxProps.has(name) && !e.initializer) continue
    if (e.initializer && !bindings.props.has(name))
      throw refuse(
        c,
        e,
        'unsupported-props',
        `${name} has no value of its own when it is not given: only a prop that holds a value takes one`,
      )
    const sym = bindings.symbol(e.name)!
    if (navigation.has(name)) {
      if (name === 'navigation') bindings.navigators.add(sym)
      else bindings.routeObjects.add(sym)
      continue
    }
    const prop = bindings.props.get(name),
      event = bindings.callbacks.get(name)
    if (prop) bindings.held.set(sym, prop)
    if (event) bindings.events.set(sym, event)
  }
}

/**
 * The route that a screen of React Navigation is given: each `route.params.id` that it reads is a
 * prop that the stack gives it, from the param of its path.
 */
export function declareRoute(
  fn: FunctionNode,
  bindings: ReactBindings,
  c: Context,
  out: Omit<ir.Component, 'view'>,
) {
  const declare = (name: string, node: ts.Node): Held => {
    const known = bindings.props.get(name)
    if (known) return known
    const prop: Held = {
      kind: 'prop',
      name,
      type: lowerType(c.checker.getTypeAtLocation(node), node, c),
    }
    bindings.props.set(name, prop)
    out.props.push({ name, type: prop.type, span: c.span(node) })
    return prop
  }
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && bindings.isParams(node.expression))
      declare(node.name.text, node)
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isObjectBindingPattern(node.name) &&
      bindings.isParams(unwrap(node.initializer))
    )
      for (const element of node.name.elements) {
        const written = element.propertyName ?? element.name
        if (!ts.isIdentifier(element.name) || !ts.isIdentifier(written) || element.initializer)
          throw refuse(c, element, 'unsupported-navigation', 'Take the params apart by name')
        const prop = declare(written.text, element.name)
        const symbol = bindings.symbol(element.name)
        if (symbol) bindings.held.set(symbol, prop)
      }
    ts.forEachChild(node, visit)
  }
  if (fn.body) visit(fn.body)
}

/** The names that a statement gives the route of React Navigation, and its params. */
function nameRoute(d: ts.VariableDeclaration, bindings: ReactBindings): boolean {
  if (!d.initializer) return false
  const from = unwrap(d.initializer)
  const symbol = bindings.symbol(d.name)
  if (ts.isIdentifier(d.name)) {
    const names = bindings.isRoute(from)
      ? bindings.routeObjects
      : bindings.isParams(from)
        ? bindings.paramObjects
        : undefined
    if (symbol) names?.add(symbol)
    return names !== undefined
  }
  if (!ts.isObjectBindingPattern(d.name)) return false
  if (bindings.isParams(from)) return true
  const isRoute =
    bindings.isRoute(from) ||
    (ts.isIdentifier(from) && bindings.routeObjects.has(bindings.symbol(from)!))
  const [params, ...others] = d.name.elements
  if (
    !isRoute ||
    others.length > 0 ||
    (params?.propertyName ?? params?.name)?.getText() !== 'params'
  )
    return false
  const named = bindings.symbol(params!.name)
  if (named) bindings.paramObjects.add(named)
  return named !== undefined
}

export function lowerComponent(
  name: string,
  source: ts.SourceFile,
  imports: Imported,
  sheets: ReadonlySet<string>,
  bindings: ReactBindings,
  c: Context,
  chosen: Chosen,
): Draft {
  const fn = componentFunction(source, chosen, sheets, c, bindings.isNative),
    body = fn.body!
  const out: Omit<ir.Component, 'view'> = {
    name,
    props: [],
    events: [],
    state: [],
    computed: [],
    functions: [],
    effects: [],
    watchers: [],
    models: [],
    span: c.span(source),
  }
  const statements = ts.isBlock(body) ? [...body.statements] : []
  const last = statements.at(-1)
  const returned = ts.isBlock(body) ? last && ts.isReturnStatement(last) && last.expression : body
  if (!returned)
    throw refuse(
      c,
      body,
      'unsupported-component',
      'Return the native view as the last statement of the component',
    )
  const defs = ts.isBlock(body) ? statements.slice(0, -1) : []
  const own: PendingModel[] = []
  const param = fn.parameters[0]
  const propsType = param && c.checker.getTypeAtLocation(param)
  const outside = chosen.shares ? [] : source.statements
  for (const s of [...outside, ...defs].filter(isTypeDeclaration)) {
    if (propsType && c.checker.getTypeAtLocation(s.name) === propsType) continue
    const model = declareType(s, c)
    if (model) own.push(model)
  }
  const fields = (pending: PendingModel) => {
    pending.model.fields = readFields(pending, c, c.diagnostics)
    out.models.push(pending.model)
  }
  own.forEach(fields)
  declareProps(fn, bindings, c, out)
  for (const s of defs) {
    if (!ts.isVariableStatement(s)) continue
    for (const d of s.declarationList.declarations) {
      const hook =
        d.initializer && ts.isCallExpression(d.initializer)
          ? imported(d.initializer.expression, c.checker)
          : undefined
      nameRoute(d, bindings)
      if (!hook || !NAVIGATION_MODULES.has(hook.from) || !ts.isIdentifier(d.name)) continue
      const symbol = bindings.symbol(d.name)
      if (hook.name === 'useNavigation' && symbol) bindings.navigators.add(symbol)
    }
  }
  declareRoute(fn, bindings, c, out)
  const members = new Set([...bindings.props.keys(), ...bindings.callbacks.keys()])
  /** The call of a hook whose declarations are being read, and the names that call gives them. */
  let scope: HookScope | undefined
  let rename: ((identifier: ts.Identifier) => string) | undefined
  function keep<T>(table: Map<ts.Symbol, T>, symbol: ts.Symbol, value: T) {
    table.set(symbol, value)
    if (!scope) return
    const own = scope.tables.get(table) ?? new Map<ts.Symbol, unknown>()
    scope.tables.set(table, own)
    own.set(symbol, value)
  }
  const inScope = <T>(within: HookScope | undefined, run: () => T): T => {
    if (!within) return run()
    const aliases = c.aliases
    c.aliases = new Map([...(aliases ?? []), ...within.aliases])
    try {
      return bindings.within(within.tables, run)
    } finally {
      c.aliases = aliases
    }
  }
  function memberName(identifier: ts.Identifier) {
    let name = rename ? rename(identifier) : identifier.text
    while (members.has(name)) name += '_'
    members.add(name)
    return name
  }
  const functions: { sig: Signature; fn: FunctionNode; written: ts.Node; scope?: HookScope }[] = []
  const values: {
    name: ts.Identifier
    value: ts.Expression
    held: ir.StateReference | ir.ComputedReference
    deps?: ts.Expression
    ref?: boolean
    scope?: HookScope
  }[] = []
  const effects: { call: ts.CallExpression; scope?: HookScope }[] = []
  let link: { call: ts.CallExpression; scope?: HookScope } | undefined
  let background: { call: ts.CallExpression; scope?: HookScope } | undefined

  function signature(id: ts.Identifier, f: FunctionNode, written: ts.Node) {
    if (!f.body || f.typeParameters || f.asteriskToken)
      throw refuse(c, f, 'unsupported-function', 'Use a function with a body')
    const isAsync = isAsyncFunction(f)
    const parameters = f.parameters.map((p, position) => {
      const isRest = p.dotDotDotToken && position === f.parameters.length - 1
      if (
        !ts.isIdentifier(p.name) ||
        (p.dotDotDotToken && !isRest) ||
        p.questionToken ||
        p.initializer
      )
        throw refuse(c, p, 'unsupported-function', 'A function takes named required parameters')
      return { name: p.name.text, type: lowerType(c.checker.getTypeAtLocation(p), p, c) }
    })
    const ret = c.checker.getSignatureFromDeclaration(f)!.getReturnType()
    const sig = {
      name: memberName(id),
      parameters,
      result: isAsync
        ? awaitedResult(f, id, c)
        : ret.flags & ts.TypeFlags.Void
          ? undefined
          : lowerType(ret, id, c),
      ...(isAsync && { async: true as const }),
    }
    functions.push({ sig, fn: f, written, scope })
    keep(bindings.functions, bindings.symbol(id)!, sig)
  }

  /** A hook of the app that is written out where it is called, which one that reads a context is not. */
  const hookOf = (callee: ts.Expression) =>
    ts.isIdentifier(callee) && importsContext(callee, c.checker)
      ? undefined
      : c.shared?.hook(callee)

  /**
   * `const { count, increment } = useCounter(5)` or `const [on, toggle] = useToggle()`: what the
   * hook declares becomes the component's own, under the names the component gives it, and what it
   * keeps to itself under its own name after the hook's, so that two calls never share a value.
   */
  function expandHook(
    pattern: ts.ObjectBindingPattern | ts.ArrayBindingPattern,
    call: ts.CallExpression,
    outer: { scope?: HookScope; rename?: (identifier: ts.Identifier) => string },
  ): boolean {
    const hook = hookOf(call.expression)
    if (!hook?.body) return false
    const body = hook.body.statements
    const last = body.at(-1)
    let returned = last && ts.isReturnStatement(last) ? last.expression : undefined
    while (returned && (ts.isAsExpression(returned) || ts.isParenthesizedExpression(returned)))
      returned = returned.expression
    const given = new Map<string, ts.Identifier>()
    if (returned && ts.isObjectLiteralExpression(returned) && ts.isObjectBindingPattern(pattern))
      for (const property of returned.properties) {
        if (ts.isShorthandPropertyAssignment(property)) given.set(property.name.text, property.name)
        else if (
          ts.isPropertyAssignment(property) &&
          ts.isIdentifier(property.name) &&
          ts.isIdentifier(property.initializer)
        )
          given.set(property.name.text, property.initializer)
        else throw refuse(c, property, 'unsupported-hook', HOOK)
      }
    else if (returned && ts.isArrayLiteralExpression(returned) && ts.isArrayBindingPattern(pattern))
      returned.elements.forEach((element, position) => {
        if (!ts.isIdentifier(element)) throw refuse(c, element, 'unsupported-hook', HOOK)
        given.set(String(position), element)
      })
    else throw refuse(c, last ?? hook.node, 'unsupported-hook', HOOK)
    const names = new Map<string, string>()
    const pairs: { binding: ts.Identifier; local: ts.Identifier }[] = []
    pattern.elements.forEach((element, position) => {
      if (ts.isOmittedExpression(element)) return
      const key = ts.isArrayBindingPattern(pattern)
        ? String(position)
        : element.propertyName && ts.isIdentifier(element.propertyName)
          ? element.propertyName.text
          : ts.isIdentifier(element.name)
            ? element.name.text
            : undefined
      const local = key === undefined ? undefined : given.get(key)
      if (element.dotDotDotToken || element.initializer || !ts.isIdentifier(element.name) || !local)
        throw refuse(c, element, 'unsupported-hook', DESTRUCTURE_HOOK)
      names.set(local.text, outer.rename ? outer.rename(element.name) : element.name.text)
      pairs.push({ binding: element.name, local })
    })
    const prefix = hook.name.slice(3)
    const own = (identifier: ts.Identifier) =>
      names.get(identifier.text) ??
      prefix.charAt(0).toLowerCase() +
        prefix.slice(1) +
        identifier.text.charAt(0).toUpperCase() +
        identifier.text.slice(1)
    const inner: HookScope = { tables: new Map(), aliases: new Map() }
    hook.parameters.forEach((parameter, position) => {
      const value = call.arguments[position] ?? parameter.initializer
      const symbol = c.checker.getSymbolAtLocation(parameter.name)
      if (!ts.isIdentifier(parameter.name) || parameter.dotDotDotToken || !value || !symbol)
        throw refuse(
          c,
          parameter,
          'unsupported-hook',
          'A parameter of a hook is a name that each call gives a value',
        )
      const type = lowerType(c.checker.getTypeAtLocation(parameter.name), parameter.name, c)
      inner.aliases.set(
        symbol,
        inScope(outer.scope, () => conform(lowerExpression(value, c), type, value, c)),
      )
    })
    queue.unshift(
      ...body.slice(0, -1).map((statement) => ({ s: statement, scope: inner, rename: own })),
      {
        done: () => {
          scope = outer.scope
          for (const { binding, local } of pairs) {
            const from = bindings.symbol(local)
            const to = bindings.symbol(binding)
            if (!from || !to) continue
            for (const table of [
              bindings.held,
              bindings.setters,
              bindings.refs,
              bindings.functions,
              bindings.moved,
              bindings.mapped,
              bindings.composed,
            ] as Map<ts.Symbol, unknown>[]) {
              const value = inner.tables.get(table)?.get(from)
              if (value !== undefined) keep(table, to, value)
            }
          }
        },
      },
    )
    return true
  }

  const queue: Queued[] = defs.map((s) => ({ s }))
  for (let item = queue.shift(); item; item = queue.shift()) {
    if ('done' in item) {
      item.done()
      continue
    }
    const { s } = item
    scope = item.scope
    rename = item.rename
    if (isTypeDeclaration(s)) continue
    if (ts.isFunctionDeclaration(s) && s.name) {
      if (rendersViews(s, c.checker)) bindings.renderers.set(bindings.symbol(s.name)!, s)
      else signature(s.name, s, s)
      continue
    }
    if (ts.isExpressionStatement(s) && ts.isCallExpression(s.expression)) {
      const hook = imported(s.expression.expression, c.checker)
      if (hook?.from === 'react' && hook.name === 'useEffect') {
        effects.push({ call: s.expression, scope })
        continue
      }
      if (isOnLink(s.expression, c)) {
        if (link) throw refuse(c, s, 'unsupported-link', 'A component calls onLink once')
        link = { call: s.expression, scope }
        continue
      }
      if (isOnBackground(s.expression, c)) {
        if (background)
          throw refuse(c, s, 'unsupported-background', 'A component calls onBackgroundRefresh once')
        background = { call: s.expression, scope }
        continue
      }
    }
    if (!(ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const))
      throw refuse(
        c,
        s,
        'unsupported-hook',
        'Declare hooks and derived values unconditionally before returning JSX',
      )
    for (const d of s.declarationList.declarations) {
      const init = d.initializer && wrapped(d.initializer, 'useCallback', c.checker)
      if (!init)
        throw refuse(c, d, 'unsupported-declaration', 'A declaration needs an initial value')
      if (
        ts.isCallExpression(init) &&
        (ts.isObjectBindingPattern(d.name) || ts.isArrayBindingPattern(d.name)) &&
        expandHook(d.name, init, item)
      )
        continue
      if (ts.isCallExpression(init) && hookOf(init.expression))
        throw refuse(c, d, 'unsupported-hook', DESTRUCTURE_HOOK)
      if (bindings.isNative && ts.isIdentifier(d.name) && isSpreadOnShapes(d.name, c.checker))
        continue
      const moved = bindings.isNative ? keptValue(d, c) : undefined
      if (moved) {
        const state: ir.StateReference = {
          kind: 'state',
          name: memberName(moved.name),
          type: { kind: 'double' },
        }
        keep(bindings.moved, bindings.symbol(moved.name)!, {
          state,
          initial: moved.initial,
          ref: moved.ref,
        })
        values.push({ name: moved.name, value: moved.initial, held: state, ref: true, scope })
        continue
      }
      if (bindings.isNative) refuseUnmade(init, c)
      if (bindings.isNative && ts.isIdentifier(d.name)) {
        const declared = scope
        const named = { node: init, within: <T>(run: () => T) => inScope(declared, run) }
        const table = isAnimation(init, c)
          ? bindings.composed
          : inScope(declared, () => isMapping(init, bindings, c))
            ? bindings.mapped
            : undefined
        if (table) {
          keep(table, bindings.symbol(d.name)!, named)
          continue
        }
      }
      if (nameRoute(d, bindings)) continue
      const routing = ts.isCallExpression(init) ? imported(init.expression, c.checker) : undefined
      if (routing && NAVIGATION_MODULES.has(routing.from)) {
        if (['useNavigation', 'useRoute'].includes(routing.name) && ts.isIdentifier(d.name))
          continue
        throw refuse(
          c,
          init,
          'unsupported-navigation',
          `${routing.name} is not supported yet: a screen goes elsewhere with useNavigation, and reads its params with useRoute`,
        )
      }
      if (routing && ROUTER_MODULES.has(routing.from)) {
        if (routing.name === 'useNavigate' && ts.isIdentifier(d.name)) {
          const symbol = bindings.symbol(d.name)
          if (symbol) bindings.navigates.add(symbol)
          continue
        }
        if (routing.name === 'useParams' && ts.isObjectBindingPattern(d.name)) {
          for (const element of d.name.elements) {
            const written = element.propertyName ?? element.name
            if (!ts.isIdentifier(element.name) || !ts.isIdentifier(written) || element.initializer)
              throw refuse(c, element, 'unsupported-router', 'Take the params apart by name')
            const prop: Held = { kind: 'prop', name: written.text, type: { kind: 'string' } }
            bindings.props.set(written.text, prop)
            const symbol = bindings.symbol(element.name)
            if (symbol) bindings.held.set(symbol, prop)
            out.props.push({ name: written.text, type: { kind: 'string' }, span: c.span(element) })
          }
          continue
        }
        throw refuse(
          c,
          init,
          'unsupported-router',
          `${routing.name} is not supported yet: a screen takes its params apart with useParams, and goes elsewhere with useNavigate`,
        )
      }
      const reading = ts.isCallExpression(init)
        ? (provided(init, c) ?? zustandRead(init, c))
        : undefined
      if (reading === null) {
        throw refuse(
          c,
          init,
          'refused-context',
          `${init.getText()} cannot be read: its provider is refused`,
        )
      }
      if (reading) {
        readContext(d.name, reading, bindings, c)
        continue
      }
      const call = ts.isCallExpression(init) ? init : undefined
      const from = call && imported(call.expression, c.checker)
      const hook = from?.from === 'react' ? from.name : undefined
      if (hook?.startsWith('use') && !['useState', 'useMemo', 'useRef'].includes(hook))
        throw refuse(c, init, 'unsupported-hook', `${hook} is not supported in this declaration`)
      if (ts.isIdentifier(d.name) && isFunction(init)) {
        if (rendersViews(init, c.checker)) bindings.renderers.set(bindings.symbol(d.name)!, init)
        else signature(d.name, init, d)
        continue
      }
      const state = hook === 'useState',
        ref = hook === 'useRef'
      let id: ts.Identifier
      let setter: ts.Identifier | undefined
      if (state && ts.isArrayBindingPattern(d.name)) {
        const [first, second] = d.name.elements
        const plain = (e: ts.ArrayBindingElement | undefined) =>
          e &&
          ts.isBindingElement(e) &&
          !e.initializer &&
          !e.dotDotDotToken &&
          ts.isIdentifier(e.name)
            ? e.name
            : undefined
        const a = plain(first)
        setter = plain(second)
        if (!a || (second && !setter) || d.name.elements.length > 2)
          throw refuse(c, d, 'unsupported-state', 'Destructure useState as [value, setValue]')
        id = a
      } else if (!state && ts.isIdentifier(d.name)) id = d.name
      else throw refuse(c, d, 'unsupported-state', 'Destructure useState as [value, setValue]')
      let value: ts.Expression = init
      let deps: ts.Expression | undefined
      if (state || ref || hook === 'useMemo') {
        const arg = call!.arguments[0]
        if (!arg || call!.arguments.length !== (hook === 'useMemo' ? 2 : 1))
          throw refuse(
            c,
            init,
            'unsupported-hook',
            'Give the hook its initial value or its calculation and dependencies',
          )
        if (hook === 'useMemo' || (state && isFunction(arg))) {
          const result = getterResult(arg)
          if (!result || !isFunction(arg) || arg.parameters.length)
            throw refuse(
              c,
              arg,
              'unsupported-hook',
              'A calculation returns one expression and takes no parameters',
            )
          value = result
        } else value = arg
        deps = call!.arguments[1]
      }
      let type = c.checker.getTypeAtLocation(id)
      if (ref) {
        const current = type.getProperty('current')
        if (current) type = c.checker.getTypeOfSymbolAtLocation(current, id)
      }
      if ((state || ref) && ts.isObjectLiteralExpression(value) && !supportedType(type, c)) {
        fields(declareModel(id.text[0]!.toUpperCase() + id.text.slice(1), value, type, value, c))
      }
      const held = {
        kind: state || ref ? ('state' as const) : ('computed' as const),
        name: memberName(id),
        type: lowerType(type, id, c),
      }
      if (ref && held.kind === 'state')
        keep(bindings.refs, bindings.symbol(id)!, { ...held, kind: 'state' as const })
      else
        keep(bindings.held, bindings.symbol(id)!, held as ir.StateReference | ir.ComputedReference)
      if (setter)
        keep(bindings.setters, bindings.symbol(setter)!, { ...held, kind: 'state' as const })
      values.push({ name: id, value, held, deps, ref, scope })
    }
  }
  for (const entry of values)
    inScope(entry.scope, () => {
      const { held } = entry
      const { value, storageKey, secure } =
        held.kind === 'state' && !entry.ref
          ? storedInitial(entry.value, c)
          : { value: entry.value, storageKey: undefined, secure: undefined }
      let lowered = lowerExpression(value, c, held.type)
      if (held.kind === 'state') {
        if (entry.ref && lowered.kind === 'state') {
          if (lowered.type.kind === 'object' || lowered.type.kind === 'array')
            throw refuse(
              c,
              value,
              'unsupported-initializer',
              'Initialize the ref with its own value. A model or array shared at initialization needs a common native reference.',
            )
          const read = lowered.name
          lowered = out.state.find((s) => s.name === read)?.initial ?? lowered
        }
        ir.visitExpression(lowered, c.span(value), {
          expression(e) {
            if (['state', 'prop', 'computed', 'invoke'].includes(e.kind))
              throw refuse(
                c,
                value,
                'unsupported-initializer',
                'Initial state needs a constant value',
              )
          },
        })
        out.state.push({
          ...(storageKey && { storageKey }),
          ...(secure && { secure }),
          name: held.name,
          type: held.type,
          initial: conform(lowered, held.type, value, c),
          span: c.span(entry.name),
        })
      } else {
        out.computed.push({
          name: held.name,
          type: held.type,
          value: conform(lowered, held.type, value, c),
          span: c.span(entry.name),
        })
        if (entry.deps) out.computed.at(-1)!.dependencies = dependencies(entry.deps, c, bindings)
      }
    })
  for (const { fn: f, sig, written, scope: within } of functions)
    inScope(within, () => {
      f.parameters.forEach((p, i) =>
        declareLocal(c, p.name as ts.Identifier, sig.parameters[i]!.type),
      )
      out.functions.push({
        ...sig,
        body: lowerBody(f.body!, { ...c, result: sig.result, async: sig.async }),
        span: c.span(written),
      })
    })
  for (const { call, scope: within } of effects)
    inScope(within, () => {
      const [run, deps] = call.arguments
      if (!run || !deps || call.arguments.length !== 2)
        throw refuse(
          c,
          call,
          'unsupported-watch',
          'useEffect needs an explicit dependency array for native rendering',
        )
      const effectType = c.checker.getTypeAtLocation(run).getCallSignatures()[0]?.getReturnType()
      const cleanup = timerCleanup(run, deps, c, bindings)
      const stopped = cleanup ? undefined : motionCleanup(run, c, bindings)
      if (effectType && !(effectType.flags & ts.TypeFlags.Void) && !cleanup && !stopped) {
        throw refuse(
          c,
          run,
          'unsupported-effect-cleanup',
          bindings.isNative
            ? 'An effect cleans up by stopping its animations, or its timers in an effect that runs once: [] as its dependencies. Other cleanups are not supported yet.'
            : 'An effect cleans up by stopping its timers, in an effect that runs once: [] as its dependencies. Other cleanups are not supported yet.',
        )
      }
      const reads = dependencies(deps, c, bindings)
      const handler = bindings.function(run) ?? namedFunction(run, c)
      let action: ir.Statement[]
      if (handler && !handler.parameters.length && !handler.result)
        action = [
          {
            kind: 'call',
            function: handler.name,
            ...('shared' in handler && handler.shared === true ? { shared: true as const } : {}),
            arguments: [],
            span: c.span(run),
          },
        ]
      else if (
        isFunction(run) &&
        run.body &&
        !run.parameters.length &&
        !run.asteriskToken &&
        !cleanup &&
        !stopped &&
        endsInChain(run)
      ) {
        const name = `${ir.MOUNTED}${out.functions.length}`
        out.functions.push({
          name,
          async: true,
          parameters: [],
          result: undefined,
          body: lowerBody(run.body, { ...c, result: undefined, async: true }),
          span: c.span(run),
        })
        action = [{ kind: 'call', function: name, arguments: [], span: c.span(run) }]
      } else if (
        isFunction(run) &&
        run.body &&
        !run.parameters.length &&
        !has(run, ts.SyntaxKind.AsyncKeyword) &&
        !run.asteriskToken
      )
        action = cleanup
          ? withoutUnreadTimers(lowerStatements(cleanup, c))
          : stopped
            ? [...lowerBody(stopped.stops, c), ...lowerStatements(stopped.statements, c)]
            : lowerBody(run.body, c)
      else
        throw refuse(
          c,
          run,
          'unsupported-watch',
          'An effect takes a synchronous callback without parameters or cleanup',
        )
      if (!reads.length) reads.push({ kind: 'literal', type: { kind: 'boolean' }, value: true })
      out.watchers.push({
        sameValue: true,
        immediate: true,
        sources: reads.map((source) => ({ source, value: undefined, previous: undefined })),
        body: action,
        span: c.span(call),
      })
    })
  if (link) {
    const { call, scope: within } = link
    out.links = inScope(within, () => lowerLink(call, c))
  }
  if (background) {
    const { call, scope: within } = background
    const refreshed = inScope(within, () => lowerBackground(call, c))
    out.functions.push(refreshed.declaration)
    out.background = { minutes: refreshed.minutes }
  }
  const root = render(returned, imports, bindings, c, out.slots, (state) => out.state.push(state))
  const boxes = [...bindings.boxProps]
  return { declared: out, root, ...(boxes.length > 0 && { boxes }) }
}

function dependencies(node: ts.Expression, c: Context, bindings: ReactBindings): ir.Expression[] {
  if (!ts.isArrayLiteralExpression(node))
    throw refuse(c, node, 'unsupported-dependencies', 'Write dependencies as an inline array')
  return node.elements.flatMap((element) =>
    bindings.lookup(bindings.setters, element) || bindings.isSteady(element, c)
      ? []
      : [lowerExpression(element, c)],
  )
}

/** `const { items, add } = useCart()`, or `const cart = useCart()` read as `cart.items`. */
function readContext(
  name: ts.BindingName,
  members: Provided,
  bindings: ReactBindings,
  c: Context,
): void {
  const picked = members.get(SELECTED)
  if (picked && ts.isIdentifier(name)) {
    const symbol = bindings.symbol(name)
    if (!symbol) return
    if (picked.kind === 'held') bindings.held.set(symbol, picked.held)
    else if (picked.kind === 'setter') bindings.setters.set(symbol, picked.held)
    else bindings.functions.set(symbol, picked.signature)
    return
  }
  if (ts.isIdentifier(name)) {
    const symbol = bindings.symbol(name)
    if (symbol) bindings.provided.set(symbol, members)
    return
  }
  if (!ts.isObjectBindingPattern(name)) {
    throw refuse(
      c,
      name,
      'unsupported-context',
      'Name what a context gives, or take it apart by name',
    )
  }
  for (const element of name.elements) {
    const written = element.propertyName ?? element.name
    if (
      element.dotDotDotToken ||
      element.initializer ||
      !ts.isIdentifier(element.name) ||
      !ts.isIdentifier(written)
    ) {
      throw refuse(c, element, 'unsupported-context', 'Take what a context gives apart by name')
    }
    const member = members.get(written.text)
    if (!member) {
      throw refuse(c, element, 'unsupported-context', `The context gives no ${written.text}`)
    }
    const symbol = bindings.symbol(element.name)
    if (!symbol) continue
    if (member.kind === 'held') bindings.held.set(symbol, member.held)
    else if (member.kind === 'setter') bindings.setters.set(symbol, member.held)
    else bindings.functions.set(symbol, member.signature)
  }
}

/** `router` of `export const router = createBrowserRouter([...])`, which RouterProvider shows. */
function makesRouter(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  const symbol = checker.getSymbolAtLocation(name)
  const declaration = symbol && checker.getAliasedSymbol(symbol).valueDeclaration
  const made = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
  const origin = made && ts.isCallExpression(made) ? imported(made.expression, checker) : undefined
  return !!origin && ROUTER_MODULES.has(origin.from) && /^create\w*Router$/.test(origin.name)
}

/**
 * The statements of an effect that runs once and gives back a function that only stops timers:
 * a timer stops when its component leaves the screen, so the cleanup has nothing more to do.
 */
function timerCleanup(
  run: ts.Expression,
  deps: ts.Expression,
  c: Context,
  bindings: ReactBindings,
): readonly ts.Statement[] | undefined {
  if (!ts.isArrayLiteralExpression(deps) || deps.elements.length > 0) return undefined
  if (!(ts.isArrowFunction(run) || ts.isFunctionExpression(run)) || !ts.isBlock(run.body))
    return undefined
  const statements = run.body.statements
  const last = statements.at(-1)
  const stops = (call: ts.CallExpression) => bindings.isNative && stopsMotion(call, bindings, c)
  if (!last || !ts.isReturnStatement(last) || !onlyStopsTimers(last.expression, c, stops))
    return undefined
  return statements.slice(0, -1)
}

/**
 * The statements of an effect that gives back a function that only stops animations, and what
 * that function does: an effect that runs again stops them first, and they stop by themselves
 * when the component leaves the screen.
 */
function motionCleanup(
  run: ts.Expression,
  c: Context,
  bindings: ReactBindings,
): { statements: readonly ts.Statement[]; stops: ts.ConciseBody } | undefined {
  if (!bindings.isNative) return undefined
  if (!(ts.isArrowFunction(run) || ts.isFunctionExpression(run)) || !ts.isBlock(run.body))
    return undefined
  const statements = run.body.statements
  const last = statements.at(-1)
  const given = last && ts.isReturnStatement(last) ? last.expression : undefined
  if (!given || !(ts.isArrowFunction(given) || ts.isFunctionExpression(given))) return undefined
  const stops = (call: ts.CallExpression) => stopsMotion(call, bindings, c)
  const only = (node: ts.Node): boolean => {
    if (ts.isExpressionStatement(node)) return only(node.expression)
    if (ts.isBlock(node)) return node.statements.every(only)
    return ts.isCallExpression(node) && stops(node)
  }
  if (given.parameters.length > 0 || !only(given.body)) return undefined
  return { statements: statements.slice(0, -1), stops: given.body }
}
