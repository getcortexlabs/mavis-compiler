import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  conform,
  inlineFunction,
  soleResult,
  lowerExpression,
  refuse,
  type Bindings,
  type Context,
  type Held,
  type Signature,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import type { Routes } from '@getcortexlabs/mavis-compiler-frontend'
import type { Member, Provided } from './context.js'
import {
  animatedUpdates,
  isAnimation,
  isMapping,
  isShown,
  refuseUnmade,
  SHOWN,
  movedReading,
  type Moved,
  type Named,
} from './native/animated.js'
import { settledExpression } from './native/settled.js'
import { evaluate, initializerOf, settledCondition, unwrapped } from './native/static.js'
import { navigated } from './navigation.js'

export const UI = '@getcortexlabs/mavis-compiler-react/ui'

/** Resolve the import declaration so aliases work and local functions with hook names stay local. */
export function imported(
  node: ts.Node,
  checker: ts.TypeChecker,
): { from: string; name: string } | undefined {
  const member = ts.isPropertyAccessExpression(node) ? node : undefined
  const decl = checker.getSymbolAtLocation(member?.expression ?? node)?.declarations?.[0]
  if (!decl) return undefined
  if (ts.isImportSpecifier(decl) && !member) {
    const from = decl.parent.parent.parent.moduleSpecifier
    if (ts.isStringLiteral(from))
      return { from: from.text, name: (decl.propertyName ?? decl.name).text }
  }
  if (member && (ts.isNamespaceImport(decl) || ts.isImportClause(decl))) {
    const from = (ts.isNamespaceImport(decl) ? decl.parent : decl).parent.moduleSpecifier
    if (ts.isStringLiteral(from)) return { from: from.text, name: member.name.text }
  }
  return undefined
}

/** A function of a component that returns views, as `renderItem` does. */
export type Renderer = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression

/** The tables of one call of a hook, by the table of the component each one stands in for. */
export type Tables = Map<Map<ts.Symbol, unknown>, Map<ts.Symbol, unknown>>

export class ReactBindings implements Bindings {
  readonly captured = new WeakSet<ir.Expression>()
  readonly held = new Map<ts.Symbol, Held>()
  readonly setters = new Map<ts.Symbol, ir.StateReference>()
  readonly refs = new Map<ts.Symbol, ir.StateReference>()
  readonly functions = new Map<ts.Symbol, Signature>()
  readonly events = new Map<ts.Symbol, ir.Event>()
  readonly props = new Map<string, Held>()
  readonly callbacks = new Map<string, ir.Event>()
  /** The slots that the props for views are, by the name of each prop: `children` is the default one. */
  readonly slotProps = new Map<string, string>()
  /** The same slots, by what the component calls each prop that it takes apart. */
  readonly slots = new Map<ts.Symbol, string>()
  /** The props that hold a style for the root of the component, by their names. */
  readonly boxProps = new Set<string>()
  /** The same props, by what the component calls each one that it takes apart. */
  readonly boxes = new Map<ts.Symbol, string>()
  readonly pure: { value: ir.Expression; span: ir.Span }[] = []
  /** What `const cart = useCart()` reads, by what the component calls it. */
  readonly provided = new Map<ts.Symbol, Provided>()
  propsObject?: ts.Symbol
  /** The routes that `<RouterProvider>` shows, beside the component that shows it. */
  routes?: Routes
  /** What `const navigate = useNavigate()` calls `navigate`. */
  readonly navigates = new Set<ts.Symbol>()
  /** The navigation of React Navigation, as a screen is given it or `useNavigation()` gives it. */
  readonly navigators = new Set<ts.Symbol>()
  /** The route of React Navigation, whose `route.params.id` reads the prop `id`. */
  readonly routeObjects = new Set<ts.Symbol>()
  /** What `const { params } = useRoute()` calls the params of the route. */
  readonly paramObjects = new Set<ts.Symbol>()
  /** Whether the component is part of a React Native app. */
  isNative = false
  /** The route a tab is drawn for, while what its options show is read: its name is known then. */
  route: { symbol: ts.Symbol; name: string } | undefined
  /** The functions that return views, which are laid out where they are called. */
  readonly renderers = new Map<ts.Symbol, Renderer>()
  /** The numbers that `Animated` moves, by what the component calls each Animated.Value. */
  readonly moved = new Map<ts.Symbol, Moved>()
  /** What is worked out from those numbers, as an `interpolate` is, by the name it is given. */
  readonly mapped = new Map<ts.Symbol, Named>()
  /** The animations that are given a name before they are started. */
  readonly composed = new Map<ts.Symbol, Named>()
  private readonly pending = new Map<ts.Symbol, ir.StateReference>()
  /** What one call of a hook declared, by the table it belongs to, while that call is read. */
  private call: Tables | undefined

  constructor(readonly checker: ts.TypeChecker) {}

  /** `navigate('/profile/7')`, `navigate(path, { replace: true })` and `navigate(-1)`. */
  updates(node: ts.Expression, context: Context): ir.Statement[] | undefined {
    const animated = this.isNative ? animatedUpdates(node, this, context) : undefined
    if (animated) return animated
    const navigation =
      ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        ? this.symbol(node.expression.expression)
        : undefined
    if (navigation && this.navigators.has(navigation))
      return navigated(
        node as ts.CallExpression,
        ((node as ts.CallExpression).expression as ts.PropertyAccessExpression).name.text,
        context,
      )
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined
    const symbol = this.checker.getSymbolAtLocation(node.expression)
    if (!symbol || !this.navigates.has(symbol)) return undefined
    const [to, options] = node.arguments
    const isBack =
      to !== undefined &&
      ts.isPrefixUnaryExpression(to) &&
      to.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(to.operand) &&
      to.operand.text === '1'
    const replaces =
      options !== undefined &&
      ts.isObjectLiteralExpression(options) &&
      options.properties.some(
        (property) =>
          ts.isPropertyAssignment(property) &&
          property.name.getText() === 'replace' &&
          property.initializer.kind === ts.SyntaxKind.TrueKeyword,
      )
    const isPath = to !== undefined && !isBack && (options === undefined || replaces)
    if (!isBack && !isPath)
      throw refuse(
        context,
        node,
        'unsupported-router',
        "navigate takes a path, as navigate('/profile/7') or navigate(path, { replace: true }), or -1 to go back",
      )
    const span = context.span(node)
    const signature = context.shared?.router(isBack ? 'back' : replaces ? 'replace' : 'push', span)
    if (!signature) return undefined
    const text: ir.Type = { kind: 'string' }
    return [
      {
        kind: 'call',
        function: signature.name,
        shared: true,
        arguments: isBack ? [] : [conform(lowerExpression(to!, context, text), text, to!, context)],
        span,
      },
    ]
  }

  /** `const pulse = Animated.loop(…)` in a function, which is read where it is started or stopped. */
  declares(node: ts.VariableDeclaration, context: Context): ir.Statement[] | undefined {
    const names = this.isNative && ts.isIdentifier(node.name) && node.initializer
    return names && isAnimation(node.initializer!, context) ? [] : undefined
  }

  /** The number that an expression names, where it names an Animated.Value of the component. */
  movedValue(node: ts.Node): Moved | undefined {
    if (this.moved.size === 0) return undefined
    const isCurrent = ts.isPropertyAccessExpression(node) && node.name.text === 'current'
    const named = isCurrent ? node.expression : node
    const moved = ts.isIdentifier(named) ? this.lookup(this.moved, named) : undefined
    return moved && moved.ref === isCurrent ? moved : undefined
  }

  /** Whether a name is the same for as long as its component is shown, as an Animated.Value is. */
  isSteady(node: ts.Expression, context: Context): boolean {
    if (!this.isNative) return false
    if (isMapping(node, this, context)) return true
    return ts.isIdentifier(node) && this.lookup(this.composed, node) !== undefined
  }

  renderer(node: ts.Node): Renderer | undefined {
    const symbol = ts.isIdentifier(node) ? this.symbol(node) : undefined
    return symbol && this.renderers.get(symbol)
  }

  symbol(node: ts.Node): ts.Symbol | undefined {
    if (ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent))
      return this.checker.getShorthandAssignmentValueSymbol(node.parent)
    return this.checker.getSymbolAtLocation(node)
  }
  lookup<T>(table: Map<ts.Symbol, T>, node: ts.Node): T | undefined {
    const symbol = this.symbol(node)
    if (!symbol) return undefined
    const own = this.call?.get(table) as Map<ts.Symbol, T> | undefined
    return own?.get(symbol) ?? table.get(symbol)
  }
  /** Reads what one call of a hook declared under the names that call gave it. */
  within<T>(tables: Tables, run: () => T): T {
    const before = this.call
    this.call = tables
    try {
      return run()
    } finally {
      this.call = before
    }
  }
  /** A member of a context that the component read whole, as in `cart.items`. */
  private member(node: ts.Node): Member | undefined {
    if (!ts.isPropertyAccessExpression(node)) return undefined
    return this.lookup(this.provided, node.expression)?.get(node.name.text)
  }
  /** Whether an expression is the params of the route, as `route.params` and `useRoute().params` are. */
  isParams(node: ts.Node): boolean {
    const symbol = ts.isIdentifier(node) ? this.symbol(node) : undefined
    if (symbol) return this.paramObjects.has(symbol)
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'params') return false
    const route = this.symbol(node.expression)
    return (route !== undefined && this.routeObjects.has(route)) || this.isRoute(node.expression)
  }

  /** Whether an expression is a call of `useRoute`. */
  isRoute(node: ts.Node): boolean {
    const hook = ts.isCallExpression(node) ? imported(node.expression, this.checker) : undefined
    return hook?.from === '@react-navigation/native' && hook.name === 'useRoute'
  }

  read(node: ts.Node): Held | undefined {
    const moved = this.movedValue(node)
    if (moved && isShown(node)) return { ...moved.state }
    if (ts.isPropertyAccessExpression(node) && this.isParams(node.expression)) {
      const prop = this.props.get(node.name.text)
      return prop && { ...prop }
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'current') {
      const ref = this.lookup(this.refs, node.expression)
      if (ref) return { ...ref }
    }
    const member = this.member(node)
    if (member?.kind === 'held') {
      const reference = { ...member.held }
      this.captured.add(reference)
      return reference
    }
    const pending = this.lookup(this.pending, node)
    if (pending) return { ...pending }
    const read = this.isProp(node) ? this.props.get(node.name.text) : this.lookup(this.held, node)
    if (!read) return undefined
    const reference = { ...read }
    this.captured.add(reference)
    return reference
  }
  isProp(node: ts.Node): node is ts.PropertyAccessExpression {
    return (
      ts.isPropertyAccessExpression(node) &&
      !!this.propsObject &&
      this.symbol(node.expression) === this.propsObject
    )
  }
  /** The slot that a prop for views is, where an expression reads that prop and nothing else. */
  slot(node: ts.Node): string | undefined {
    if (this.isProp(node)) return this.slotProps.get(node.name.text)
    return ts.isIdentifier(node) ? this.lookup(this.slots, node) : undefined
  }
  /** The prop that holds a style for the root, where an expression reads that prop and nothing else. */
  box(node: ts.Node): string | undefined {
    if (this.isProp(node)) return this.boxProps.has(node.name.text) ? node.name.text : undefined
    return ts.isIdentifier(node) ? this.lookup(this.boxes, node) : undefined
  }
  function(node: ts.Node) {
    const member = this.member(node)
    if (member?.kind === 'function') return member.signature
    return this.lookup(this.functions, node)
  }
  event(node: ts.Node) {
    return this.isProp(node) ? this.callbacks.get(node.name.text) : this.lookup(this.events, node)
  }
  emission(node: ts.CallExpression) {
    const event = this.event(node.expression)
    return event && { event, values: node.arguments }
  }

  setter(node: ts.Expression) {
    const member = this.member(node)
    if (member?.kind === 'setter') return member.held
    return this.lookup(this.setters, node)
  }

  update(node: ts.CallExpression, context: Context): ir.Assignment | undefined {
    const target = this.setter(node.expression)
    if (!target) return undefined
    const [arg] = node.arguments
    if (!arg || node.arguments.length !== 1)
      throw refuse(context, node, 'unsupported-state', 'A state setter takes one value or updater')
    let value: ir.Expression
    if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
      const fn = inlineFunction(arg)
      const result = fn && soleResult(fn)
      const [param] = arg.parameters
      if (
        !result ||
        arg.parameters.length > 1 ||
        (param && (!ts.isIdentifier(param.name) || param.initializer || param.dotDotDotToken))
      ) {
        throw refuse(
          context,
          arg,
          'unsupported-state',
          'An updater takes the pending value and returns one expression',
        )
      }
      const symbol = param && this.symbol(param.name)
      if (symbol) this.pending.set(symbol, target)
      try {
        value = lowerExpression(result, context, target.type)
      } finally {
        if (symbol) this.pending.delete(symbol)
      }
      this.pure.push({ value, span: context.span(arg) })
    } else value = lowerExpression(arg, context, target.type)
    return {
      kind: 'assign',
      operator: '=',
      target: { ...target },
      value: conform(value, target.type, arg, context),
      span: context.span(node),
    }
  }

  /** What a constant of a React Native app comes to, as a color of its theme, where it is read. */
  private settled(
    node: ts.Expression,
    context: Context,
    expected?: ir.Type,
  ): ir.Expression | undefined {
    if (!(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return undefined
    const value = evaluate(node, this.checker)
    if (typeof value === 'string') return ir.text(value)
    if (typeof value === 'number' || typeof value === 'boolean')
      return {
        kind: 'literal',
        value,
        type: { kind: typeof value === 'number' ? 'double' : 'boolean' },
      }
    const initial = ts.isIdentifier(node) ? initializerOf(node, this.checker) : undefined
    return initial && Array.isArray(value) && initial.getSourceFile() === node.getSourceFile()
      ? lowerExpression(initial, context, expected)
      : undefined
  }

  /** The name of the route a tab is drawn for, where an expression reads it as `route.name`. */
  private routeName(node: ts.Expression): string | undefined {
    const read = unwrapped(node)
    return this.route &&
      ts.isPropertyAccessExpression(read) &&
      read.name.text === 'name' &&
      this.checker.getSymbolAtLocation(read.expression) === this.route.symbol
      ? this.route.name
      : undefined
  }

  holds(node: ts.Expression): boolean | undefined {
    const settled = this.isNative ? settledCondition(node, this.checker) : undefined
    const read = unwrapped(node)
    if (settled !== undefined || !this.route || !ts.isBinaryExpression(read)) return settled
    const { kind } = read.operatorToken
    const equal =
      kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken
    const unequal =
      kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      kind === ts.SyntaxKind.ExclamationEqualsToken
    if (!equal && !unequal) return undefined
    const sides = [unwrapped(read.left), unwrapped(read.right)]
    const name = sides.map((side) => this.routeName(side)).find((each) => each !== undefined)
    const text = sides.find(ts.isStringLiteralLike)
    return name === undefined || !text ? undefined : (text.text === name) === equal
  }

  expression(node: ts.Expression, context: Context): ir.Expression | undefined {
    const route = this.routeName(node)
    if (route !== undefined) return ir.text(route)
    const routed =
      this.route && (ts.isBinaryExpression(node) || ts.isParenthesizedExpression(node))
        ? this.holds(node)
        : undefined
    if (routed !== undefined) return { kind: 'literal', value: routed, type: { kind: 'boolean' } }
    if (this.isNative) refuseUnmade(node, context)
    const moved = this.isNative ? movedReading(node, this, context) : undefined
    if (moved && !isShown(node)) throw refuse(context, node, 'unsupported-animation', SHOWN)
    if (moved?.angle)
      throw refuse(context, node, 'unsupported-animation', 'An angle is what rotate takes')
    if (moved) return moved.value
    const known = this.isNative ? settledExpression(node, context) : undefined
    if (known) return known
    const settled = this.isNative ? this.settled(node, context) : undefined
    if (settled) return settled
    if (ts.isCallExpression(node)) {
      const callee = imported(node.expression, this.checker)
      if (callee?.from === UI && callee.name === 'range' && node.arguments.length === 1) {
        const count = lowerExpression(node.arguments[0]!, context)
        return { kind: 'sequence', count, type: { kind: 'array', element: { kind: 'double' } } }
      }
    }
    if (!ts.isObjectLiteralExpression(node) || !node.properties.some(ts.isSpreadAssignment))
      return undefined
    const written = context.checker.getTypeAtLocation(node)
    const isRecord =
      context.checker.getIndexInfosOfType(written).length > 0 &&
      context.checker.getPropertiesOfType(written).length === 0
    if (isRecord) return undefined
    const [spread, ...overrides] = node.properties
    if (
      !spread ||
      !ts.isSpreadAssignment(spread) ||
      !(ts.isIdentifier(spread.expression) || ts.isPropertyAccessExpression(spread.expression))
    ) {
      throw refuse(
        context,
        node,
        'unsupported-expression',
        'Copy one model first, then write the fields to replace',
      )
    }
    const original = lowerExpression(spread.expression, context)
    const model = original.type.kind === 'object' && context.models.named(original.type.name)
    if (!model || original.type.kind !== 'object')
      throw refuse(context, spread, 'unsupported-type', 'An object spread needs a declared model')
    const fields = new Map<string, ir.Expression>()
    for (const prop of overrides) {
      if (
        !(ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) ||
        !ts.isIdentifier(prop.name)
      )
        throw refuse(
          context,
          prop,
          'unsupported-expression',
          'A copied model takes named field overrides',
        )
      const fieldName = prop.name.text
      const field = model.fields.find((f) => f.name === fieldName)
      if (!field || fields.has(field.name))
        throw refuse(
          context,
          prop,
          'unsupported-type',
          'A model override must name one of its fields once',
        )
      const expression = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name
      const value = conform(lowerExpression(expression, context), field.type, expression, context)
      this.pure.push({ value, span: context.span(expression) })
      fields.set(field.name, value)
    }
    return {
      kind: 'object',
      type: original.type,
      fields: model.fields.map(({ name, type }) => ({
        name,
        value: fields.get(name) ?? { kind: 'member', name, type, of: original },
      })),
    }
  }
}
