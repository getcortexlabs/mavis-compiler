import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Bindings, Emission, Held, Signature } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import type { TemplateScope } from './scope.js'

type Names = ReadonlyMap<ts.Symbol, string>

/**
 * A ref, a computed value or a model is `name.value` in the script and `name` in the template, and
 * a reactive object is `name` in both. A prop is `props.name` wherever the script's name for its
 * props is in reach, `name` where the script destructured it, and `name` in the template.
 */
export class ComponentBindings implements Bindings {
  readonly historyMenus = new Map<string, ir.HistoryMenu>()
  readonly historyActions = new Map<string, string>()
  readonly pageScrolls = new Map<
    string,
    { key: string; layout: string; scroll: string; span: ir.Span; bound: boolean }
  >()
  private readonly held = new Map<string, Held>()
  private readonly functions = new Map<string, Signature>()
  private readonly events = new Map<string, ir.Event>()
  private readonly declared = new Map<ts.Symbol, string>()
  /** The props that the script destructured, by the name of each. */
  private readonly destructured = new Map<ts.Symbol, string>()
  /** The props that the component assigns, which are its models. */
  private readonly models = new Set<string>()
  /** The script's names for reactive objects, which are read without `.value`. */
  private readonly reactive = new Set<string>()
  /** The names of one call of a composable, while what it declares is read. */
  private call: Names | undefined
  /** What the script calls its props, and what it calls to raise an event. */
  private given: string | undefined
  /** The script's name for what `useRoute()` gives, whose params are props the router gives. */
  private route: string | undefined
  private raising: string | undefined
  /** What `$event.item` and `$event.index` are in what answers `@itemTap` of a ListView. */
  private readonly rows = new Map<ts.Symbol, ReadonlyMap<string, ir.Expression>>()

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly scope: TemplateScope,
  ) {}

  /** The row that `$event` is in what answers `@itemTap`, by the names of its fields. */
  row(event: ts.Symbol, fields: ReadonlyMap<string, ir.Expression>): void {
    this.rows.set(event, fields)
  }

  expression(node: ts.Expression): ir.Expression | undefined {
    if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) return undefined
    const symbol = this.checker.getSymbolAtLocation(node.expression)
    return symbol && this.rows.get(symbol)?.get(node.name.text)
  }

  declareState(name: ts.Identifier, type: ir.Type, as = name.text): void {
    this.held.set(as, { kind: 'state', name: as, type })
    this.declare(name, as)
  }

  declareComputed(name: ts.Identifier, type: ir.Type, as = name.text): void {
    this.held.set(as, { kind: 'computed', name: as, type })
    this.declare(name, as)
  }

  /** A name that the script destructures from a composable, for what the composable declared. */
  alias(name: ts.Identifier, as: string): void {
    this.declare(name, as)
  }

  /** Reads what one call of a composable declared under the names that call gave it. */
  within<T>(scope: Names, run: () => T): T {
    const before = this.call
    this.call = scope
    try {
      return run()
    } finally {
      this.call = before
    }
  }

  /** A ref or a computed value of a store, which the script imports and reads as its own. */
  declareStore(name: ts.Identifier, kept: ir.StateReference | ir.ComputedReference): void {
    this.held.set(name.text, kept)
    this.declare(name)
  }

  declareFunction(name: ts.Identifier, signature: Signature): void {
    this.functions.set(signature.name, signature)
    this.declare(name, signature.name)
  }

  declareReactive(name: ts.Identifier, type: ir.Type, as = name.text): void {
    this.declareState(name, type, as)
    this.reactive.add(as)
  }

  declareProps(
    name: ts.Identifier | undefined,
    props: ir.Prop[],
    destructured: readonly ts.Identifier[] = [],
  ): void {
    for (const prop of props) this.held.set(prop.name, reference(prop))
    for (const prop of destructured) {
      const symbol = this.checker.getSymbolAtLocation(prop)
      if (symbol) this.destructured.set(symbol, prop.text)
    }
    this.given = name && this.declare(name)
  }

  /** `const route = useRoute()`, whose `route.params.id` reads the prop `id`. */
  declareRoute(name: ts.Identifier, props: ir.Prop[]): void {
    for (const prop of props) this.held.set(prop.name, reference(prop))
    this.route = this.declare(name)
  }

  declareModel(name: ts.Identifier, prop: ir.Prop): void {
    this.held.set(name.text, reference(prop))
    this.models.add(prop.name)
    this.declare(name)
  }

  declareEvents(name: ts.Identifier | undefined, events: ir.Event[]): void {
    for (const event of events) this.events.set(event.name, event)
    this.raising = name && this.declare(name)
  }

  routeQuery(node: ts.Node): ir.PropReference | undefined {
    if (
      !ts.isPropertyAccessExpression(node) ||
      !ts.isPropertyAccessExpression(node.expression) ||
      node.expression.name.text !== 'query' ||
      this.route === undefined ||
      this.top(node.expression.expression) !== this.route
    )
      return
    const prop = this.held.get('mvRouteQuery_' + node.name.text)
    return prop?.kind === 'prop' ? prop : undefined
  }

  read(node: ts.Node): Held | undefined {
    if (ts.isIdentifier(node)) {
      const declared = this.named(this.declared, node)
      return this.holding(
        this.named(this.scope.props, node) ??
          this.named(this.scope.names, node) ??
          this.named(this.destructured, node) ??
          (declared !== undefined && this.reactive.has(declared) ? declared : undefined),
      )
    }
    if (!ts.isPropertyAccessExpression(node)) return undefined
    if (
      this.route !== undefined &&
      this.top(node.expression) === this.route &&
      ['path', 'fullPath'].includes(node.name.text)
    )
      return this.held.get(node.name.text === 'path' ? 'mvRoutePath' : 'mvRouteFullPath')
    const query = this.routeQuery(node)
    if (query) return query
    const params = node.expression
    if (
      this.route !== undefined &&
      ts.isPropertyAccessExpression(params) &&
      params.name.text === 'params' &&
      this.top(params.expression) === this.route
    ) {
      const prop = this.held.get(node.name.text)
      return prop?.kind === 'prop' ? prop : undefined
    }
    if (this.given !== undefined && this.top(node.expression) === this.given) {
      const prop = this.held.get(node.name.text)
      return prop?.kind === 'prop' ? prop : undefined
    }
    const isRef = node.name.text === 'value' && !this.reactive.has(this.top(node.expression) ?? '')
    return isRef ? this.ref(node.expression) : undefined
  }

  bound(node: ts.Node): ir.PropReference | undefined {
    const held = this.read(node)
    return held?.kind === 'prop' && this.models.has(held.name) ? held : undefined
  }

  /** A ref, a computed value or a model named as itself in the script, the way `watch` takes one. */
  ref(node: ts.Node): Held | undefined {
    const held = this.holding(this.named(this.declared, node))
    return held?.kind === 'prop' && !this.models.has(held.name) ? undefined : held
  }

  function(node: ts.Node): Signature | undefined {
    const name = this.top(node)
    return name === undefined ? undefined : this.functions.get(name)
  }

  emission(node: ts.CallExpression): Emission | undefined {
    const [name, ...values] = node.arguments
    if (this.raising === undefined || this.top(node.expression) !== this.raising) return undefined
    const event = name && ts.isStringLiteralLike(name) ? this.events.get(name.text) : undefined
    return event && { event, values }
  }

  private declare(name: ts.Identifier, as = name.text): string {
    const symbol = this.checker.getSymbolAtLocation(name)
    if (symbol) this.declared.set(symbol, as)
    return as
  }

  private holding(name: string | undefined): Held | undefined {
    return name === undefined ? undefined : this.held.get(name)
  }

  /** What the script declares at its top under the name a node is, in the script or the template. */
  private top(node: ts.Node): string | undefined {
    return this.named(this.declared, node) ?? this.named(this.scope.names, node)
  }

  private named(names: Names, node: ts.Node): string | undefined {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.checker.getSymbolAtLocation(node)
    if (!symbol) return undefined
    return (names === this.declared ? this.call?.get(symbol) : undefined) ?? names.get(symbol)
  }
}

/** What reads a prop. */
function reference({ name, type, span }: ir.Prop): Held {
  const read = { kind: 'prop' as const, name, type, span }
  return read
}
