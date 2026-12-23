import * as ir from '@getcortexlabs/mavis-compiler-ir'

const INTEGER = { kind: 'integer' } as const

/**
 * JavaScript has one number type. Whatever holds a number, be it a state, a computed value, a
 * prop, a field, a parameter or a function's result, holds an integer when every value it is
 * given is one, and a double otherwise. A prop is given its values by the components that show
 * its own, an event by the one that raises it, and a field of a model of the module by all of
 * them, so a module is narrowed as a whole.
 */
export function narrowIntegers({ stores = [], ...parts }: ir.Parts): ir.Parts {
  const kept = stores.map(ir.storeComponent)
  const narrowed = narrowParts({ ...parts, components: [...parts.components, ...kept] })
  const count = parts.components.length
  return {
    ...narrowed,
    components: narrowed.components.slice(0, count),
    ...(stores.length > 0 && {
      stores: narrowed.components
        .slice(count)
        .map(({ name, state, computed, functions, span }, index) => ({
          ...stores[index]!,
          ...(functions.length && { functions }),
          name,
          state,
          computed,
          span,
        })),
    }),
  }
}

function narrowParts({ models, components }: ir.Parts): ir.Parts {
  const integers = new Set<Holder>([
    ...components.flatMap(holders),
    ...models.flatMap(fields).map((field) => within(MODULE, field)),
  ])
  // Network responses are external inputs. A seed of 0 or [] says nothing about their precision.
  for (const component of components) {
    // ApplicationSettings.setNumber writes a Double even when a counter starts at zero.
    for (const state of component.state) {
      if (state.setting && !state.setting.json && state.type.kind === 'double')
        integers.delete(within(component.name, state.name))
    }
    const external = (type: ir.Type) => {
      for (const model of ir.modelsForType(type, [...models, ...component.models])) {
        const scope = component.models.includes(model) ? component.name : MODULE
        for (const field of fields(model)) integers.delete(within(scope, field))
      }
    }
    ir.visit(component, {
      statement(n) {
        if (n.kind === 'http' && n.result) external(n.result)
        if (n.kind === 'animate') integers.delete(within(component.name, n.target.name))
      },
      expression(n) {
        if (n.kind === 'fetch' || n.kind === 'jsonEntries') external(n.type)
        if (
          n.kind === 'member' &&
          n.optional &&
          n.of.type.kind === 'optional' &&
          n.of.type.of.kind === 'object'
        ) {
          const model = n.of.type.of.name
          const scope = component.models.some((m) => m.name === model) ? component.name : MODULE
          integers.delete(within(scope, fieldOf(model, n.name)))
        }
      },
      view(node) {
        if (node.kind !== 'screen') return
        for (const r of node.requests ?? []) {
          if (!r.response) continue
          const read = ir.controlRead(r.response)
          if (read.kind === 'state') integers.delete(within(component.name, read.name))
          if (read.kind === 'member' && read.of.type.kind === 'object') {
            const model = read.of.type.name
            const scope = component.models.some((m) => m.name === model) ? component.name : MODULE
            integers.delete(within(scope, owner(read)))
          }
          external(read.type)
        }
      },
    })
  }
  const declared = new Map(components.map((component) => [component.name, component]))
  const against = components.map((component): Whole => {
    const hidden = new Set(component.models.map(({ name }) => name))
    const reached = models.filter(({ name }) => !hidden.has(name))
    return { components: declared, fields: new Set(reached.flatMap(fields)) }
  })
  for (;;) {
    const refuted = new Set<Holder>()
    const narrowed = components.map((component, position) =>
      new Narrowing(component, against[position]!, integers, refuted).component(),
    )
    if (refuted.size > 0) {
      for (const name of refuted) integers.delete(name)
      continue
    }
    const holds = (field: string) => integers.has(within(MODULE, field))
    return { models: models.map((model) => typed(model, holds)), components: narrowed }
  }
}

/** A holder by its name in its component, and a variable by the statement that declares it. */
type Holder = string | ir.Let

/** What a component is narrowed against. */
interface Whole {
  components: ReadonlyMap<string, ir.Component>
  /** The fields of the module's models, but for a model that the component hides with its own. */
  fields: ReadonlySet<string>
}

/** Where a holder is when it is no component's own. */
const MODULE = ''

const fieldOf = (model: string, field: string) => `${model}.${field}`
const parameterOf = (declaration: string, parameter: string) => `${declaration}(${parameter})`
const resultOf = (declaration: string) => `${declaration}()`
const valueOf = (event: string, parameter: string) => `@${event}(${parameter})`
const within = (component: string, name: string) => `${component} ${name}`

function numbers<T extends { type: ir.Type }>(typed: T[]): T[] {
  return typed.filter(({ type }) => leaf(type).kind === 'double')
}

function fields(model: ir.Model): string[] {
  return numbers(model.fields).map((field) => fieldOf(model.name, field.name))
}

function typed(model: ir.Model, holds: (field: string) => boolean): ir.Model {
  return {
    ...model,
    fields: model.fields.map((field) => ({
      ...field,
      type: holds(fieldOf(model.name, field.name))
        ? withNumbers(field.type, 'integer')
        : field.type,
    })),
  }
}

/** Whatever could hold integers. A component's own names share one scope. */
function holders(component: ir.Component): Holder[] {
  const { props, events, models, state, computed, functions } = component
  const variables: ir.Let[] = []
  ir.visit(component, {
    statement(node) {
      if (node.kind === 'let' && node.mutable) variables.push(node)
    },
  })
  const names = [
    ...numbers([...props, ...state, ...computed]).map(({ name }) => name),
    ...events.flatMap((event) =>
      numbers(event.parameters).map(({ name }) => valueOf(event.name, name)),
    ),
    ...models.flatMap(fields),
    ...functions.flatMap((declaration) => [
      ...numbers(declaration.parameters).map(({ name }) => parameterOf(declaration.name, name)),
      ...(declaration.result && leaf(declaration.result).kind === 'double'
        ? [resultOf(declaration.name)]
        : []),
    ]),
  ]
  return [...numbers(variables), ...names.map((name) => within(component.name, name))]
}

function leaf(type: ir.Type): ir.Type {
  return type.kind === 'array' ? leaf(type.element) : type
}

function withNumbers(type: ir.Type, kind: 'integer' | 'double'): ir.Type {
  if (type.kind === 'array') return arrayOf(type, kind)
  return ir.isNumeric(type) ? { kind } : type
}

function arrayOf(type: ir.ArrayType, kind: 'integer' | 'double'): ir.ArrayType {
  return { kind: 'array', element: withNumbers(type.element, kind) }
}

type Bound = [name: string | undefined, whole: boolean, declared: ir.Let | undefined]

function bind(name: string | undefined, whole: boolean, declared?: ir.Let): Bound {
  return [name, whole, declared]
}

/** A field belongs to its model, whichever object it is on. */
function owner(member: ir.Member): string {
  return fieldOf(member.of.type.kind === 'object' ? member.of.type.name : '', member.name)
}

interface Scope {
  /** Whether each local in reach holds integers. */
  locals: ReadonlyMap<string, boolean>
  /** The statement behind each variable in reach that is given other values. */
  variables: ReadonlyMap<string, ir.Let>
  /** What a `return` here gives its value to. */
  result: string | undefined
  /** The locals in reach that are never below zero. */
  nonNegative?: ReadonlySet<string>
}

/** Rewrites a component for one guess of which names hold integers, noting the names it refutes. */
class Narrowing {
  constructor(
    private readonly whole: ir.Component,
    private readonly module: Whole,
    private readonly integers: ReadonlySet<Holder>,
    private readonly refuted: Set<Holder>,
    private readonly scope: Scope = { locals: new Map(), variables: new Map(), result: undefined },
  ) {}

  component(): ir.Component {
    const node = this.whole
    const render = this.within(
      (node.captures ?? []).map((c) => bind(c.name, this.isIntegral(c.value))),
    )
    return {
      ...node,
      ...(node.captures && {
        captures: node.captures.map((c) => ({ ...c, value: this.retype(c.value) })),
      }),
      props: node.props.map((prop) => ({
        ...prop,
        type: this.held(prop.name, prop.type),
        ...(prop.default && { default: this.given(prop.name, prop.default) }),
      })),
      events: node.events.map((event) => ({
        ...event,
        parameters: event.parameters.map((parameter) => ({
          ...parameter,
          type: this.held(valueOf(event.name, parameter.name), parameter.type),
        })),
      })),
      models: node.models.map((model) => typed(model, (field) => this.holds(field))),
      state: node.state.map((state) => ({
        ...state,
        type: this.held(state.name, state.type),
        initial: this.given(state.name, state.initial),
      })),
      computed: node.computed.map((computed) => ({
        ...computed,
        type: this.held(computed.name, computed.type),
        value: this.given(computed.name, computed.value),
        ...(computed.dependencies && {
          dependencies: computed.dependencies.map((key) => this.retype(key)),
        }),
      })),
      functions: node.functions.map((declaration) => this.declaration(declaration)),
      watchers: node.watchers.map((watcher) => render.watcher(watcher)),
      effects: node.effects.map((effect) => ({ ...effect, body: this.statements(effect.body) })),
      view: render.view(node.view),
    }
  }

  private declaration(node: ir.FunctionDeclaration): ir.FunctionDeclaration {
    const key = (parameter: ir.Parameter) => parameterOf(node.name, parameter.name)
    const inside = this.within(
      node.parameters.map((parameter) => bind(parameter.name, this.holds(key(parameter)))),
      resultOf(node.name),
    )
    return {
      ...node,
      parameters: node.parameters.map((parameter) => ({
        ...parameter,
        type: this.held(key(parameter), parameter.type),
      })),
      result: node.result && this.held(resultOf(node.name), node.result),
      body: inside.statements(node.body),
    }
  }

  private watcher(node: ir.Watcher): ir.Watcher {
    const inside = this.within(
      node.sources.flatMap(({ source, value, previous }) => {
        const whole = this.isIntegral(source)
        return [bind(value, whole), bind(previous, whole)]
      }),
    )
    return {
      ...node,
      sources: node.sources.map((watched) => ({
        ...watched,
        source: this.retype(watched.source),
      })),
      body: inside.statements(node.body),
    }
  }

  private within(bound: Bound[], result = this.scope.result): Narrowing {
    const locals = new Map(this.scope.locals)
    const variables = new Map(this.scope.variables)
    const nonNegative = new Set(this.scope.nonNegative)
    for (const [name, whole, declared] of bound) {
      if (name === undefined) continue
      locals.set(name, whole)
      nonNegative.delete(name)
      if (declared) variables.set(name, declared)
      else variables.delete(name)
    }
    const scope = { locals, variables, result, nonNegative }
    return new Narrowing(this.whole, this.module, this.integers, this.refuted, scope)
  }

  /** The same scope, knowing that a local in it is never below zero. */
  private knowing(name: string): Narrowing {
    const nonNegative = new Set(this.scope.nonNegative).add(name)
    const scope = { ...this.scope, nonNegative }
    return new Narrowing(this.whole, this.module, this.integers, this.refuted, scope)
  }

  private traversing(node: ir.Traversal): Narrowing {
    return this.within([bind(node.item, this.isIntegral(node.of)), bind(node.index, true)])
  }

  /** A fold comes to a whole number when it starts from one and every step gives one. */
  private folding(node: ir.Fold): { inside: Narrowing; whole: boolean } {
    const item = bind(node.item, this.isIntegral(node.of))
    const whole =
      this.isIntegral(node.initial) &&
      this.within([bind(node.total, true), item]).isIntegral(node.body)
    return { inside: this.within([bind(node.total, whole), item]), whole }
  }

  /** A variable holds what its first value is, unless other values are to follow. */
  private declaring(node: ir.Let): Narrowing {
    const whole = node.mutable ? this.holds(node) : this.isIntegral(node.value)
    return this.within([bind(node.name, whole, node.mutable ? node : undefined)])
  }

  /**
   * A holder as the module knows it. Without a component, the name is one of this one's own; a
   * state of a store is named with its store already.
   */
  private named(key: Holder, component = this.whole.name): Holder {
    if (typeof key !== 'string' || key.includes(' ')) return key
    return within(this.module.fields.has(key) ? MODULE : component, key)
  }

  private holds(key: Holder, component?: string): boolean {
    return this.integers.has(this.named(key, component))
  }

  /** What a place gives its values to. */
  private holder(place: ir.Place): Holder | undefined {
    if (place.kind === 'state' && place.store) return within(place.store, place.name)
    if (place.kind === 'state' || place.kind === 'prop') return place.name
    return place.kind === 'local' ? this.scope.variables.get(place.name) : owner(place)
  }

  private held(key: Holder, type: ir.Type): ir.Type {
    return this.holds(key) ? withNumbers(type, 'integer') : type
  }

  /** A value on its way into whatever the key names, in this component or in another. */
  private given(key: Holder | undefined, value: ir.Expression, component?: string): ir.Expression {
    if (key === undefined) return this.retype(value)
    if (!this.holds(key, component)) return this.widen(value)
    if (this.isIntegral(value)) return this.asInteger(value)
    this.refuted.add(this.named(key, component))
    return value
  }

  /** A native takes a number as a double, as its declaration says. */
  private arguments(name: string, values: ir.Expression[], native?: true): ir.Expression[] {
    if (native) return values.map((value) => this.widen(value))
    const declared = this.whole.functions.find((declaration) => declaration.name === name)
    return values.map((value, position) => {
      const parameter = declared?.parameters[position]
      return parameter ? this.given(parameterOf(name, parameter.name), value) : this.retype(value)
    })
  }

  private raised(name: string, values: ir.Expression[]): ir.Expression[] {
    const declared = this.whole.events.find((event) => event.name === name)
    return values.map((value, position) => {
      const parameter = declared?.parameters[position]
      return parameter ? this.given(valueOf(name, parameter.name), value) : this.retype(value)
    })
  }

  /**
   * A prop is a holder of the component shown, and so are the values its events hand over. A
   * bound prop and its place give each other their values.
   */
  private instance(node: ir.Instance): ir.Instance {
    const shown = this.module.components.get(node.component)
    const handed = (event: string, position: number) => {
      const parameter = shown?.events.find(({ name }) => name === event)?.parameters[position]
      return parameter !== undefined && this.holds(valueOf(event, parameter.name), shown?.name)
    }
    const bound = (name: string, place: ir.Place): ir.Place => {
      if (!shown) return this.place(place)
      this.given(name, place, shown.name)
      const holder = this.holder(place)
      if (holder !== undefined && this.holds(holder) && !this.holds(name, shown.name)) {
        this.refuted.add(this.named(holder))
      }
      return this.place(place)
    }
    return {
      ...node,
      props: node.props.map((prop) => ({
        ...prop,
        value: shown ? this.given(prop.name, prop.value, shown.name) : this.widen(prop.value),
      })),
      ...(node.bound && {
        bound: node.bound.map((argument) => ({
          ...argument,
          place: bound(argument.name, argument.place),
        })),
      }),
      handlers: node.handlers.map((handler) => ({
        ...handler,
        body: this.within(
          handler.parameters.map((name, position) => bind(name, handed(handler.event, position))),
        ).statements(handler.body),
      })),
      ...(node.slots && {
        slots: node.slots.map((content) => {
          const declared = shown?.slots?.find(({ name }) => name === content.slot)
          const whole = (name: string) => {
            const type = declared?.parameters?.find((parameter) => parameter.name === name)?.type
            return type !== undefined && leaf(type).kind === 'integer'
          }
          const inside = this.within(
            (content.values ?? []).map(({ name, local }) => bind(local, whole(name))),
          )
          return { ...content, children: inside.views(content.children) }
        }),
      }),
    }
  }

  private place(node: ir.Place): ir.Place {
    if (node.kind === 'state' || node.kind === 'prop') {
      return { ...node, type: this.held(this.holder(node)!, node.type) }
    }
    if (node.kind === 'member') {
      return { ...node, of: this.retype(node.of), type: this.held(owner(node), node.type) }
    }
    const whole = this.scope.locals.get(node.name) === true
    return { ...node, type: whole ? withNumbers(node.type, 'integer') : node.type }
  }

  private navigation(node: ir.Navigation): ir.Navigation {
    const root = this.screenView(node.root)
    if (!node.destination) return { ...node, root }
    const { path, item, screen } = node.destination
    const inside = this.within([bind(item, this.isIntegral(ir.controlRead(path)))])
    return {
      ...node,
      root,
      destination: { path: this.control(path), item, screen: inside.destination(screen) },
    }
  }

  private screenView(node: ir.ScreenView): ir.ScreenView {
    return node.kind === 'screen' ? this.screen(node) : this.instance(node)
  }

  private destination(node: ir.Destination): ir.Destination {
    if (node.kind !== 'when') return this.screenView(node)
    return {
      ...node,
      condition: this.retype(node.condition),
      then: [this.destination(node.then[0])],
      else: [this.destination(node.else[0])],
    }
  }

  private screen(node: ir.Screen): ir.Screen {
    return {
      ...node,
      ...(node.requests && {
        requests: node.requests.map((r) => ({
          ...r,
          url: this.retype(r.url),
          query: r.query && this.retype(r.query),
          trigger: r.trigger && this.retype(r.trigger),
          body: r.body && this.retype(r.body),
          response: r.response && this.control(r.response, true),
          handlers: r.handlers.map((h) => ({
            ...h,
            body: this.within(h.parameters.map((p) => bind(p, false))).statements(h.body),
          })),
        })),
      }),
      ...(node.sockets && {
        sockets: node.sockets.map((s) => ({
          ...s,
          url: this.retype(s.url),
          headers: s.headers && this.retype(s.headers),
          send: s.send && this.retype(s.send),
          trigger: s.trigger && this.retype(s.trigger),
          handlers: s.handlers.map((h) => ({
            ...h,
            body: this.within(h.parameters.map((p) => bind(p, false))).statements(h.body),
          })),
        })),
      }),
      ...(node.search && {
        search: { text: this.control(node.search.text), hint: this.retype(node.search.hint) },
      }),
      bar: node.bar && this.bar(node.bar),
      content: this.view(node.content),
      ...(node.presentations && {
        presentations: node.presentations.map((p): ir.Presentation =>
          p.kind === 'sheet'
            ? { ...p, open: this.control(p.open), content: this.screenView(p.content) }
            : {
                ...p,
                open: this.control(p.open),
                title: this.retype(p.title),
                message: this.retype(p.message),
                confirmText: this.retype(p.confirmText),
                cancelText: this.retype(p.cancelText),
                confirm: this.statements(p.confirm),
              },
        ),
      }),
    }
  }

  private bar(bar: ir.Bar): ir.Bar {
    return {
      ...bar,
      title: this.retype(bar.title),
      items: this.entries(bar.items),
    }
  }

  private entries(entries: ir.BarEntry[]): ir.BarEntry[] {
    return entries.map((entry) =>
      entry.kind === 'item'
        ? {
            ...entry,
            ...(entry.disabled && { disabled: this.retype(entry.disabled) }),
            label: entry.label && this.retype(entry.label),
            action: this.statements(entry.action),
          }
        : {
            ...entry,
            condition: this.retype(entry.condition),
            then: this.entries(entry.then),
            else: this.entries(entry.else),
          },
    )
  }

  private views(nodes: ir.View[]): ir.View[] {
    return nodes.map((node) => this.view(node))
  }

  private control(value: ir.ControlValue, fromNetwork = false): ir.ControlValue {
    if (value.kind !== 'binding') return this.place(value)
    const externalNumber = fromNetwork && leaf(value.value.type).kind === 'double'
    return {
      ...value,
      value: externalNumber ? this.widen(value.value) : this.retype(value.value),
      body: this.within([
        bind(value.parameter, !externalNumber && this.isIntegral(value.value)),
      ]).statements(value.body),
    }
  }

  private view(node: ir.View): ir.View {
    const viewed = this.shown(node)
    if (!('style' in viewed)) return viewed
    const { access } = viewed
    const when = viewed.style.when?.map((c) => ({ ...c, condition: this.retype(c.condition) }))
    const measured =
      viewed.style.measured &&
      Object.fromEntries(Object.entries(viewed.style.measured).map(([k, v]) => [k, this.widen(v)]))
    const pin = viewed.style.pin && ir.repinned(viewed.style.pin, (length) => this.widen(length))
    const pose = viewed.style.pose && ir.reposed(viewed.style.pose, (value) => this.widen(value))
    if (!when && !access && !measured && !pin && !pose) return viewed
    const retyped = (value: ir.Expression | undefined) => value && this.retype(value)
    return {
      ...viewed,
      ...((when || measured || pin || pose) && {
        style: {
          ...viewed.style,
          ...(when && { when }),
          ...(measured && { measured }),
          ...(pin && { pin }),
          ...(pose && { pose }),
        },
      }),
      ...(access && {
        access: {
          ...access,
          ...(access.label && { label: retyped(access.label) }),
          ...(access.hint && { hint: retyped(access.hint) }),
          ...(access.hidden && { hidden: retyped(access.hidden) }),
          ...(access.selected && { selected: retyped(access.selected) }),
        },
      }),
    } as ir.View
  }

  private shown(node: ir.View): ir.View {
    switch (node.kind) {
      case 'progress':
        return { ...node, label: this.retype(node.label) }
      case 'section':
        return { ...node, title: this.retype(node.title), children: this.views(node.children) }
      case 'stack':
        return {
          ...node,
          children: this.views(node.children),
          ...(node.under && { under: this.views(node.under) }),
          ...(node.over && { over: this.views(node.over) }),
        }
      case 'form':
      case 'layers':
        return { ...node, children: this.views(node.children) }
      case 'scroll':
        return {
          ...node,
          content: this.view(node.content),
          ...(node.statusBoundary && { statusBoundary: this.widen(node.statusBoundary) }),
        }
      case 'tabs':
        return {
          ...node,
          ...(node.selection && { selection: this.control(node.selection) }),
          items: node.items.map((t) => ({
            ...t,
            title: this.retype(t.title),
            content:
              t.content.kind === 'navigation'
                ? this.navigation(t.content)
                : this.screenView(t.content),
          })),
        }
      case 'navigation':
        return this.navigation(node)
      case 'deck':
        return {
          ...node,
          shown: this.retype(node.shown),
          items: node.items.map((item) => ({ ...item, content: this.view(item.content) })),
        }
      case 'cover':
        return {
          ...node,
          open: this.retype(node.open),
          dismiss: this.statements(node.dismiss),
          children: this.views(node.children),
        }
      case 'datePicker':
        return { ...node, value: this.control(node.value), label: this.retype(node.label) }
      case 'slider':
        return {
          ...node,
          value: this.control(node.value),
          min: this.retype(node.min),
          max: this.retype(node.max),
          ...(node.step && { step: this.retype(node.step) }),
        }
      case 'menu':
        return {
          ...node,
          label: this.retype(node.label),
          actions: {
            ...node.actions,
            names: this.retype(node.actions.names),
            body: this.statements(node.actions.body),
          },
        }
      case 'web':
      case 'video':
        return { ...node, source: this.retype(node.source) }
      case 'map':
        return {
          ...node,
          latitude: this.retype(node.latitude),
          longitude: this.retype(node.longitude),
          ...(node.zoom && { zoom: this.retype(node.zoom) }),
          ...(node.title && { title: this.retype(node.title) }),
        }
      case 'picture':
        return {
          ...node,
          alt: this.retype(node.alt),
          ...(node.transitionTag && { transitionTag: this.retype(node.transitionTag) }),
          ...(node.zoomRoute && { zoomRoute: this.retype(node.zoomRoute) }),
          source:
            node.source.kind !== 'asset'
              ? { ...node.source, value: this.retype(node.source.value) }
              : node.source,
        }
      case 'screen':
        return this.screen(node)
      case 'image':
        return node
      case 'text':
        return { ...node, content: this.retype(node.content) }
      case 'pressable':
        return {
          ...node,
          ...(node.menu && {
            menu: {
              ...node.menu,
              preview: this.instance(node.menu.preview),
              title: this.retype(node.menu.title),
              action: this.statements(node.menu.action),
            },
          }),
          ...(node.preparation && {
            preparation: {
              ...node.preparation,
              route: this.retype(node.preparation.route),
              start: this.statements(node.preparation.start),
            },
          }),
          children: this.views(node.children),
          ...(node.disabled && { disabled: this.retype(node.disabled) }),
          action: this.statements(node.action),
        }
      case 'button':
        return {
          ...node,
          label: this.retype(node.label),
          ...(node.disabled && { disabled: this.retype(node.disabled) }),
          action: this.statements(node.action),
        }
      case 'input':
        return {
          ...node,
          text: this.control(node.text),
          ...(node.focused && { focused: this.retype(node.focused) }),
          ...(node.focus && { focus: this.statements(node.focus) }),
          ...(node.blur && { blur: this.statements(node.blur) }),
          hint: this.retype(node.hint),
          ...(node.error && { error: this.retype(node.error) }),
          ...(node.submit && { submit: this.statements(node.submit) }),
        }
      case 'toggle':
        return { ...node, on: this.control(node.on) }
      case 'instance':
        return this.instance(node)
      case 'slot': {
        const declared = this.whole.slots?.find(({ name }) => name === node.name)
        const handed = (name: string) =>
          declared?.parameters?.find((parameter) => parameter.name === name)?.type
        return {
          ...node,
          ...(node.arguments && {
            arguments: node.arguments.map((argument) => {
              const type = handed(argument.name)
              const value =
                type && leaf(type).kind === 'double'
                  ? this.widen(argument.value)
                  : this.retype(argument.value)
              return { ...argument, value }
            }),
          }),
          fallback: this.views(node.fallback),
        }
      }
      case 'when':
        return {
          ...node,
          condition: this.retype(node.condition),
          then: this.views(node.then),
          else: this.views(node.else),
        }
      case 'each':
        return this.each(node)
      case 'vector':
        return ir.redrawn<Narrowing>(node, this, {
          change: (value, scope) => scope.retype(value),
          inside: (each, scope) =>
            scope.within([bind(each.item, scope.isIntegral(each.items)), bind(each.index, true)]),
        })
      case 'list':
        return {
          ...node,
          rows: this.each(node.rows),
          ...(node.scrollTo && { scrollTo: this.retype(node.scrollTo) }),
          ...(node.scrollTrigger && { scrollTrigger: this.retype(node.scrollTrigger) }),
          ...(node.reorder && { reorder: this.place(node.reorder) }),
          ...(node.endReached && { endReached: this.statements(node.endReached) }),
        }
      case 'listItem':
        return {
          ...node,
          content: this.view(node.content),
          ...(node.delete && { delete: this.statements(node.delete) }),
          ...(node.actions && {
            actions: {
              ...node.actions,
              names: this.retype(node.actions.names),
              body: this.statements(node.actions.body),
            },
          }),
        }
      case 'picker':
        return {
          ...node,
          selection: this.control(node.selection),
          label: this.retype(node.label),
          options: this.retype(node.options),
        }
    }
  }

  private each(node: ir.Each): ir.Each {
    const inside = this.within([
      bind(node.item, this.isIntegral(node.items)),
      bind(node.index, true),
    ])
    return {
      ...node,
      items: this.retype(node.items),
      key: node.key && inside.retype(node.key),
      children: inside.views(node.children),
    }
  }

  private statements(body: ir.Statement[]): ir.Statement[] {
    let inside: Narrowing = this
    return body.map((node) => {
      const narrowed = inside.statement(node)
      if (node.kind === 'let') {
        const isNonNegative = !node.mutable && inside.isNonNegative(node.value)
        inside = inside.declaring(node)
        if (isNonNegative) inside = inside.knowing(node.name)
      }
      return narrowed
    })
  }

  private statement(node: ir.Statement): ir.Statement {
    switch (node.kind) {
      case 'let': {
        if (node.mutable) {
          return { ...node, type: this.held(node, node.type), value: this.given(node, node.value) }
        }
        const whole = this.isIntegral(node.value)
        return {
          ...node,
          type: whole ? withNumbers(node.type, 'integer') : node.type,
          value: this.retype(node.value),
        }
      }
      case 'assign': {
        const key = this.holder(node.target)
        if (node.operator === '/=' && key && this.holds(key)) this.refuted.add(this.named(key))
        return { ...node, target: this.place(node.target), value: this.given(key, node.value) }
      }
      case 'append':
        return {
          ...node,
          target: this.place(node.target),
          value: this.given(this.holder(node.target), node.value),
        }
      case 'remove':
        return {
          ...node,
          target: this.place(node.target),
          start: this.retype(node.start),
          count: this.retype(node.count),
        }
      case 'sort':
        return {
          ...node,
          target: this.place(node.target),
          compare: node.compare && this.compared(node.target, node.compare),
        }
      case 'iterate': {
        const inside = this.within([
          bind(node.item, this.isIntegral(node.of)),
          bind(node.index, true),
        ])
        return { ...node, of: this.retype(node.of), body: inside.statements(node.body) }
      }
      case 'http':
        return {
          ...node,
          url: this.retype(node.url),
          ...(node.query && { query: this.retype(node.query) }),
          ...(node.body && { body: this.retype(node.body) }),
          ...(node.headers && { headers: this.retype(node.headers) }),
          handlers: node.handlers.map((h) => ({
            ...h,
            body: this.within(h.parameters.map((name) => bind(name, false))).statements(h.body),
          })),
        }
      case 'call':
        return { ...node, arguments: this.arguments(node.function, node.arguments, node.native) }
      case 'emit':
        return { ...node, arguments: this.raised(node.event, node.arguments) }
      case 'while':
        return { ...node, condition: this.retype(node.condition), body: this.statements(node.body) }
      case 'jump':
        return node
      case 'try': {
        const recover = node.recover
        const caught = recover?.error ? this.within([bind(recover.error, false)]) : this
        return {
          ...node,
          body: this.statements(node.body),
          ...(recover && { recover: { ...recover, body: caught.statements(recover.body) } }),
          ...(node.always && { always: this.statements(node.always) }),
        }
      }
      case 'throw':
        return { ...node, message: this.retype(node.message) }
      case 'log':
        return { ...node, message: this.retype(node.message) }
      case 'startTimer':
        return {
          ...node,
          delay: this.retype(node.delay),
          body: this.statements(node.body),
          ...(node.id && { id: this.place(node.id) }),
        }
      case 'stopTimer':
        return { ...node, id: this.retype(node.id) }
      case 'sleep':
        return { ...node, delay: this.retype(node.delay) }
      case 'motion': {
        const ended = node.ended
        const after = ended?.finished ? this.within([bind(ended.finished, false)]) : this
        return {
          ...node,
          body: this.statements(node.body),
          ...(ended && { ended: { ...ended, body: after.statements(ended.body) } }),
        }
      }
      case 'animate':
        return {
          ...node,
          to: this.widen(node.to),
          curve:
            node.curve.kind === 'tween'
              ? { ...node.curve, duration: this.retype(node.curve.duration) }
              : node.curve,
        }
      case 'atOnce':
        return { ...node, bodies: node.bodies.map((body) => this.statements(body)) }
      case 'still':
        return node
      case 'put':
        return {
          ...node,
          target: this.place(node.target),
          key: this.retype(node.key),
          value: this.widen(node.value),
        }
      case 'delete':
        return { ...node, target: this.place(node.target), key: this.retype(node.key) }
      case 'together':
        return { ...node, tasks: this.statements(node.tasks) as ir.Together['tasks'] }
      case 'send':
        return {
          ...node,
          url: this.retype(node.url),
          ...(node.query && { query: this.retype(node.query) }),
          ...(node.body && { body: this.retype(node.body) }),
          ...(node.headers && { headers: this.retype(node.headers) }),
          ...(node.files && { files: this.retype(node.files) }),
        }
      case 'loop': {
        const counted = this.isNonNegative(node.variable.value) && counts(node)
        const declared = this.declaring(node.variable)
        const inside = counted ? declared.knowing(node.variable.name) : declared
        return {
          ...node,
          variable: this.statement(node.variable) as ir.Let,
          condition: inside.retype(node.condition),
          body: inside.statements(node.body),
          step: inside.statement(node.step) as ir.Assignment,
        }
      }
      case 'if':
        return {
          ...node,
          condition: this.retype(node.condition),
          then: this.statements(node.then),
          else: this.statements(node.else),
        }
      case 'return': {
        const { result } = this.scope
        if (!node.value) return node
        return { ...node, value: result ? this.given(result, node.value) : this.retype(node.value) }
      }
    }
  }

  private isIntegral(node: ir.Expression): boolean {
    if (node.type.kind === 'optional') return false
    switch (node.kind) {
      case 'freshIdentity':
      case 'join':
      case 'textEdit':
      case 'formatted':
      case 'nothing':
      case 'coalesce':
      case 'unwrap':
      case 'present':
      case 'jsonEntries':
      case 'json':
      case 'fetch':
      case 'record':
      case 'lookup':
      case 'hasKey':
      case 'recordPart':
      case 'at':
      case 'makeDate':
      case 'datePart':
      case 'dateText':
      case 'dateWith':
      case 'translate':
        return false
      case 'literal':
        return typeof node.value === 'number' && Number.isSafeInteger(node.value)
      case 'state':
      case 'computed':
        return this.holds(node.store ? within(node.store, node.name) : node.name)
      case 'prop':
        return this.holds(node.name)
      case 'local':
        return this.scope.locals.get(node.name) === true
      case 'subscript':
        return this.isIntegral(node.of) && (!node.fallback || this.isIntegral(node.fallback))
      case 'member':
        return this.holds(owner(node))
      case 'invoke':
        return this.holds(resultOf(node.function))
      case 'arithmetic':
        if (node.operator === '%' && !this.isRemainderWhole(node)) return false
        return node.operator !== '/' && this.isIntegral(node.left) && this.isIntegral(node.right)
      case 'negation':
        return this.isIntegral(node.operand)
      case 'conditional':
        return this.isIntegral(node.then) && this.isIntegral(node.else)
      case 'array':
        return (
          ir.isNumeric(leaf(node.type)) &&
          node.elements.every((element) => this.isIntegral(element))
        )
      case 'concat':
        return ir.isNumeric(leaf(node.type)) && node.parts.every((part) => this.isIntegral(part))
      case 'traverse':
        if (node.method === 'filter') return this.isIntegral(node.of)
        if (node.method === 'map') return this.traversing(node).isIntegral(node.body)
        return node.method === 'findIndex'
      case 'fold':
        return this.folding(node).whole
      case 'search':
        return node.method === 'indexOf'
      case 'clockPart':
      case 'sequence':
      case 'length':
        return true
      case 'round':
      case 'abs':
        return this.isIntegral(node.operand)
      case 'find':
        return (
          node.fallback !== undefined && this.isIntegral(node.of) && this.isIntegral(node.fallback)
        )
      case 'slice':
      case 'sorted':
        return this.isIntegral(node.of)
      case 'extremum':
        return node.operands.every((operand) => this.isIntegral(operand))
      case 'split':
      case 'object':
      case 'comparison':
      case 'logical':
      case 'not':
      case 'interpolation':
      case 'convert':
      case 'rewrite':
      case 'match':
      case 'parse':
      case 'fixed':
      case 'isNaN':
        return false
    }
  }

  /**
   * A remainder of integers is an integer when it can neither be NaN, as it is for a divisor of
   * zero, nor -0, as it is for a dividend below zero that the divisor divides.
   */
  private isRemainderWhole(node: ir.Arithmetic): boolean {
    const { right } = node
    const divisor =
      right.kind === 'negation' && right.operand.kind === 'literal' ? right.operand : right
    return (
      divisor.kind === 'literal' &&
      typeof divisor.value === 'number' &&
      divisor.value !== 0 &&
      this.isNonNegative(node.left)
    )
  }

  /** Whether an integer is never below zero, nor -0. */
  private isNonNegative(node: ir.Expression): boolean {
    switch (node.kind) {
      case 'literal':
        return typeof node.value === 'number' && node.value >= 0 && !Object.is(node.value, -0)
      case 'length':
        return true
      case 'local':
        return this.scope.nonNegative?.has(node.name) === true
      case 'arithmetic':
        if (node.operator === '%') return this.isNonNegative(node.left)
        return (
          (node.operator === '+' || node.operator === '*') &&
          this.isNonNegative(node.left) &&
          this.isNonNegative(node.right)
        )
      case 'conditional':
        return this.isNonNegative(node.then) && this.isNonNegative(node.else)
      default:
        return false
    }
  }

  /** Gives every number in an expression its type. */
  private retype(node: ir.Expression): ir.Expression {
    if (this.isIntegral(node)) return this.asInteger(node)
    switch (node.kind) {
      case 'clockPart':
      case 'freshIdentity':
        return node
      case 'literal':
      case 'state':
      case 'computed':
      case 'prop':
      case 'local':
      case 'length':
        return node
      case 'subscript': {
        const of = this.retype(node.of)
        return {
          ...node,
          of: this.isIntegral(node.of) ? this.widen(node.of) : of,
          index: this.retype(node.index),
          ...(node.fallback && { fallback: this.widen(node.fallback) }),
        }
      }
      case 'jsonEntries': {
        const inside = this.within([
          bind(node.key, false),
          bind(node.item, false),
          ...node.locals.map((v) => bind(v.name, false)),
        ])
        return {
          ...node,
          of: this.retype(node.of),
          locals: node.locals.map((v) => ({ ...v, value: inside.retype(v.value) })),
          predicate: inside.retype(node.predicate),
        }
      }
      case 'json':
      case 'member':
        return { ...node, of: this.retype(node.of) }
      case 'nothing':
        return node
      case 'join':
        return { ...node, of: this.retype(node.of), separator: this.retype(node.separator) }
      case 'textEdit':
        return {
          ...node,
          of: this.retype(node.of),
          arguments: [this.retype(node.arguments[0]), this.retype(node.arguments[1])],
        }
      case 'formatted':
        return { ...node, value: this.retype(node.value) }
      case 'fetch':
        return {
          ...node,
          url: this.retype(node.url),
          ...(node.query && { query: this.retype(node.query) }),
          ...(node.body && { body: this.retype(node.body) }),
          ...(node.headers && { headers: this.retype(node.headers) }),
          ...(node.files && { files: this.retype(node.files) }),
        }
      case 'coalesce':
        return { ...node, value: this.retype(node.value), fallback: this.widen(node.fallback) }
      case 'unwrap':
      case 'present':
        return { ...node, value: this.retype(node.value) }
      case 'invoke':
        return { ...node, arguments: this.arguments(node.function, node.arguments, node.native) }
      case 'object':
        return {
          ...node,
          fields: node.fields.map((field) => ({
            ...field,
            value: this.given(fieldOf(node.type.name, field.name), field.value),
          })),
        }
      case 'arithmetic':
        return { ...node, left: this.widen(node.left), right: this.widen(node.right) }
      case 'negation':
        return { ...node, operand: this.widen(node.operand) }
      case 'comparison': {
        const whole = this.isIntegral(node.left) && this.isIntegral(node.right)
        const side = (operand: ir.Expression) =>
          whole ? this.asInteger(operand) : this.widen(operand)
        return { ...node, left: side(node.left), right: side(node.right) }
      }
      case 'logical':
        return { ...node, left: this.retype(node.left), right: this.retype(node.right) }
      case 'not':
        return { ...node, operand: this.retype(node.operand) }
      case 'conditional':
        return {
          ...node,
          condition: this.retype(node.condition),
          then: this.widen(node.then),
          else: this.widen(node.else),
        }
      case 'array':
        return { ...node, elements: node.elements.map((element) => this.widen(element)) }
      case 'concat':
        return { ...node, parts: node.parts.map((part) => this.widen(part)) }
      case 'traverse':
        return this.traversed(node)
      case 'fold':
        return this.folded(node)
      case 'search':
        return this.searched(node)
      case 'sequence':
        return { ...node, count: this.retype(node.count) }
      case 'interpolation':
        return { ...node, parts: node.parts.map((part) => this.retype(part)) }
      case 'convert':
        return { ...node, value: this.retype(node.value) }
      case 'rewrite':
        return { ...node, of: this.retype(node.of) }
      case 'match':
        return { ...node, of: this.retype(node.of), value: this.retype(node.value) }
      case 'parse':
        return { ...node, text: this.retype(node.text) }
      case 'fixed':
        return { ...node, value: this.widen(node.value) }
      case 'isNaN':
      case 'round':
      case 'abs':
        return { ...node, operand: this.widen(node.operand) }
      case 'find':
        return this.found(node)
      case 'slice':
        return this.sliced(node, node.type)
      case 'split':
        return { ...node, of: this.retype(node.of) }
      case 'extremum':
        return { ...node, operands: node.operands.map((operand) => this.widen(operand)) }
      case 'sorted':
        return {
          ...node,
          of: this.retype(node.of),
          compare: node.compare && this.compared(node.of, node.compare),
        }
      case 'record':
        return {
          ...node,
          entries: node.entries.map((entry) =>
            'spread' in entry
              ? { spread: this.retype(entry.spread) }
              : { key: this.retype(entry.key), value: this.widen(entry.value) },
          ),
        }
      case 'lookup':
      case 'hasKey':
        return { ...node, of: this.retype(node.of), key: this.retype(node.key) }
      case 'recordPart':
        return { ...node, of: this.retype(node.of) }
      case 'makeDate': {
        const { from } = node
        if (from.kind === 'time') return { ...node, from: { ...from, time: this.widen(from.time) } }
        if (from.kind === 'text')
          return { ...node, from: { ...from, text: this.retype(from.text) } }
        if (from.kind === 'parts') {
          return { ...node, from: { ...from, parts: from.parts.map((part) => this.widen(part)) } }
        }
        return node
      }
      case 'datePart':
      case 'dateText':
        return { ...node, of: this.retype(node.of) }
      case 'translate':
        return {
          ...node,
          values: node.values.map(({ name, value }) => ({ name, value: this.retype(value) })),
          ...(node.count && { count: this.retype(node.count) }),
        }
      case 'dateWith':
        return { ...node, of: this.retype(node.of), value: this.widen(node.value) }
      case 'at': {
        const of = this.retype(node.of)
        const type: ir.OptionalType =
          of.type.kind === 'array' ? { kind: 'optional', of: of.type.element } : node.type
        return { ...node, of, index: this.retype(node.index), type }
      }
    }
  }

  /** An integral expression, with integers all the way down. */
  private asInteger(node: ir.Expression): ir.Expression {
    const type = withNumbers(node.type, 'integer')
    switch (node.kind) {
      case 'join':
      case 'textEdit':
      case 'formatted':
      case 'nothing':
      case 'coalesce':
      case 'unwrap':
      case 'present':
      case 'clockPart':
      case 'freshIdentity':
      case 'jsonEntries':
      case 'json':
      case 'fetch':
      case 'record':
      case 'lookup':
      case 'hasKey':
      case 'recordPart':
      case 'at':
      case 'makeDate':
      case 'datePart':
      case 'dateText':
      case 'dateWith':
      case 'translate':
        return node
      case 'literal':
      case 'state':
      case 'computed':
      case 'prop':
      case 'local':
        return { ...node, type }
      case 'subscript':
        return {
          ...node,
          of: this.retype(node.of),
          index: this.retype(node.index),
          ...(node.fallback && { fallback: this.asInteger(node.fallback) }),
          type,
        }
      case 'member':
        return { ...node, of: this.retype(node.of), type }
      case 'invoke':
        return {
          ...node,
          arguments: this.arguments(node.function, node.arguments, node.native),
          type,
        }
      case 'arithmetic':
        return {
          ...node,
          left: this.asInteger(node.left),
          right: this.asInteger(node.right),
          type: INTEGER,
        }
      case 'negation':
        return { ...node, operand: this.asInteger(node.operand), type: INTEGER }
      case 'conditional':
        return {
          ...node,
          condition: this.retype(node.condition),
          then: this.asInteger(node.then),
          else: this.asInteger(node.else),
          type,
        }
      case 'array':
        return {
          ...node,
          elements: node.elements.map((element) => this.asInteger(element)),
          type: arrayOf(node.type, 'integer'),
        }
      case 'concat':
        return {
          ...node,
          parts: node.parts.map((part) => this.asInteger(part)),
          type: arrayOf(node.type, 'integer'),
        }
      case 'traverse':
        return this.traversed(node)
      case 'fold':
        return this.folded(node)
      case 'search':
        return this.searched(node)
      case 'sequence':
        return { ...node, count: this.retype(node.count), type: arrayOf(node.type, 'integer') }
      case 'length':
        return { ...node, of: this.retype(node.of) }
      case 'round':
        return this.asInteger(node.operand)
      case 'abs':
        return { ...node, operand: this.asInteger(node.operand), type: INTEGER }
      case 'find':
        return this.found(node)
      case 'slice':
        return this.sliced(node, type)
      case 'extremum':
        return {
          ...node,
          operands: node.operands.map((operand) => this.asInteger(operand)),
          type: INTEGER,
        }
      case 'sorted':
        return {
          ...node,
          of: this.retype(node.of),
          compare: node.compare && this.compared(node.of, node.compare),
          type: arrayOf(node.type, 'integer'),
        }
      case 'split':
      case 'object':
      case 'comparison':
      case 'logical':
      case 'not':
      case 'interpolation':
      case 'convert':
      case 'rewrite':
      case 'match':
      case 'parse':
      case 'fixed':
      case 'isNaN':
        return node
    }
  }

  /** The numbers that a traversal gives follow its array, or else what it makes of each element. */
  private traversed(node: ir.Traversal): ir.Traversal {
    return {
      ...node,
      of: this.retype(node.of),
      body: this.traversing(node).retype(node.body),
      type: this.isIntegral(node) ? withNumbers(node.type, 'integer') : node.type,
    }
  }

  private folded(node: ir.Fold): ir.Fold {
    const { inside, whole } = this.folding(node)
    return {
      ...node,
      of: this.retype(node.of),
      initial: whole ? this.asInteger(node.initial) : this.widen(node.initial),
      body: whole ? inside.asInteger(node.body) : inside.widen(node.body),
      type: whole ? INTEGER : node.type,
    }
  }

  /** A found element is an integer when the array holds integers and the fallback is one. */
  private found(node: ir.Find): ir.Find {
    const whole = this.isIntegral(node)
    const inside = this.within([bind(node.item, whole), bind(node.index, true)])
    return {
      ...node,
      of: whole || !this.isIntegral(node.of) ? this.retype(node.of) : this.widen(node.of),
      body: inside.retype(node.body),
      ...(node.fallback && {
        fallback: whole ? this.asInteger(node.fallback) : this.widen(node.fallback),
      }),
      type: whole ? withNumbers(node.type, 'integer') : node.type,
    }
  }

  private sliced(node: ir.Slice, type: ir.Type): ir.Slice {
    return {
      ...node,
      of: this.retype(node.of),
      start: this.retype(node.start),
      end: node.end && this.retype(node.end),
      type,
    }
  }

  /** Both elements that a comparator is given follow the array. */
  private compared(of: ir.Expression, compare: ir.Comparator): ir.Comparator {
    const whole = this.isIntegral(of)
    const inside = this.within([bind(compare.first, whole), bind(compare.second, whole)])
    return { ...compare, body: inside.retype(compare.body) }
  }

  /** A value is looked for among numbers of its own kind. */
  private searched(node: ir.Search): ir.Search {
    const whole = this.isIntegral(node.of) && this.isIntegral(node.value)
    const side = (operand: ir.Expression) => (whole ? this.asInteger(operand) : this.widen(operand))
    return { ...node, of: side(node.of), value: side(node.value) }
  }

  /** An expression for a place that holds no integer, where an integral number becomes a double. */
  private widen(node: ir.Expression): ir.Expression {
    if (!this.isIntegral(node)) return this.retype(node)
    if (node.kind === 'literal') return { ...node, type: withNumbers(node.type, 'double') }
    if (node.kind === 'array') {
      return {
        ...node,
        elements: node.elements.map((element) => this.widen(element)),
        type: arrayOf(node.type, 'double'),
      }
    }
    if (node.kind === 'concat') {
      return {
        ...node,
        parts: node.parts.map((part) => this.widen(part)),
        type: arrayOf(node.type, 'double'),
      }
    }
    return { kind: 'convert', value: this.asInteger(node), type: withNumbers(node.type, 'double') }
  }
}

/**
 * Whether a counted loop only ever adds to its variable: it steps by adding what is never below
 * zero and its body never gives the variable another value.
 */
function counts(node: ir.CountedLoop): boolean {
  const { name } = node.variable
  const { step } = node
  const isLiteral = (value: ir.Expression) =>
    value.kind === 'literal' && typeof value.value === 'number' && value.value >= 0
  if (
    step.target.kind !== 'local' ||
    step.target.name !== name ||
    step.operator !== '+=' ||
    !isLiteral(step.value)
  )
    return false
  let changed = false
  ir.visitStatements(node.body, {
    write(target) {
      if (target.kind === 'local' && target.name === name) changed = true
    },
    statement(inner) {
      if (inner.kind === 'let' && inner.name === name) changed = true
    },
  })
  return !changed
}
