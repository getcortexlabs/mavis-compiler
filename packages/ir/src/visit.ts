import type { Expression, MakeDate, Place } from './expression.js'
import { BACKGROUND, type Component, type Field, type Module, type Store } from './module.js'
import type { Span } from './span.js'
import type { CountedLoop, Statement } from './statement.js'
import type { Type } from './type.js'
import { drawnValues } from './drawing.js'
import { pinnedLengths, posed } from './style.js'
import { controlRead } from './view.js'
import type {
  Access,
  BarEntry,
  BarItem,
  BarWhen,
  ControlValue,
  Destination,
  Screen,
  View,
} from './view.js'

/** The update is outside the body in the source, even when the body shadows an outer name. */
/** Whether a `continue` in the body goes on to the next run of this loop, and not of one inside it. */
export function continues(body: Statement[]): boolean {
  return body.some(
    (node) =>
      (node.kind === 'jump' && node.to === 'continue') ||
      (node.kind === 'if' && (continues(node.then) || continues(node.else))) ||
      (node.kind === 'try' &&
        (continues(node.body) ||
          continues(node.recover?.body ?? []) ||
          continues(node.always ?? []))),
  )
}

/**
 * Whether statements can fail and leave the failure to whoever awaited them: a `throw`, a
 * request or an awaited async function, which no `catch` around it takes.
 */
export function mayFail(body: Statement[]): boolean {
  return body.some((node) => {
    const reads = (...values: (Expression | undefined)[]) =>
      values.some((value) => {
        let found = false
        if (value)
          visitExpression(value, node.span, {
            expression(e) {
              if (
                (e.kind === 'json' && e.operation === 'parse') ||
                e.kind === 'fetch' ||
                (e.kind === 'invoke' && e.awaited && !e.native)
              )
                found = true
            },
          })
        return found
      })
    switch (node.kind) {
      case 'throw':
      case 'send':
        return true
      case 'log':
        return reads(node.message)
      case 'call':
        return Boolean(node.throws || (node.awaited && !node.native)) || reads(...node.arguments)
      case 'emit':
        return reads(...node.arguments)
      case 'try':
        return (
          (!node.recover && mayFail(node.body)) ||
          mayFail(node.recover?.body ?? []) ||
          mayFail(node.always ?? [])
        )
      case 'if':
        return reads(node.condition) || mayFail(node.then) || mayFail(node.else)
      case 'while':
        return reads(node.condition) || mayFail(node.body)
      case 'iterate':
        return reads(node.of) || mayFail(node.body)
      case 'loop':
        return reads(node.condition) || mayFail([node.variable, node.step, ...node.body])
      case 'let':
        return reads(node.value)
      case 'assign':
      case 'append':
        return reads(node.target, node.value)
      case 'remove':
        return reads(node.target, node.start, node.count)
      case 'put':
        return reads(node.target, node.key, node.value)
      case 'delete':
        return reads(node.target, node.key)
      case 'together':
        return true
      case 'sort':
        return reads(node.target)
      case 'return':
        return reads(node.value)
      case 'http':
        return reads(node.url, node.query, node.body)
      case 'jump':
      case 'startTimer':
        return false
      case 'stopTimer':
        return reads(node.id)
      case 'sleep':
        return reads(node.delay)
      case 'motion':
      case 'still':
        return false
      case 'animate':
      case 'atOnce':
        return true
    }
  })
}

/** The functions of a component that are awaited somewhere, by name. */
export function awaitedFunctions(component: Component): Set<string> {
  const awaited = new Set<string>(component.background ? [BACKGROUND] : [])
  visit(component, {
    expression(node) {
      if (node.kind === 'invoke' && node.awaited && !node.native) awaited.add(node.function)
    },
    statement(node) {
      if (node.kind === 'call' && node.awaited && !node.native) awaited.add(node.function)
    },
  })
  return awaited
}

export function loopBodyShadowsStep(loop: CountedLoop): boolean {
  const declared = new Set(loop.body.flatMap((s) => (s.kind === 'let' ? [s.name] : [])))
  let shadowed = false
  visitStatements([loop.step], {
    expression(e) {
      if (
        (e.kind === 'local' || e.kind === 'state' || e.kind === 'computed' || e.kind === 'prop') &&
        declared.has(e.name)
      )
        shadowed = true
      if (e.kind === 'invoke' && declared.has(e.function)) shadowed = true
    },
  })
  return shadowed
}

/** Screen components which can be pushed, including through conditional destinations. */
export function destinationComponents(module: Module): Set<string> {
  const components = new Set<string>()
  function collect(node: Destination): void {
    if (node.kind === 'instance') components.add(node.component)
    else if (node.kind === 'when') {
      collect(node.then[0])
      collect(node.else[0])
    }
  }
  for (const c of module.components)
    visitViews([c.view], {
      view(node) {
        if (node.kind === 'navigation' && node.destination) collect(node.destination.screen)
      },
    })
  return components
}

/** The expressions written directly inside an expression. */
export function operands(node: Expression): Expression[] {
  switch (node.kind) {
    case 'literal':
    case 'clockPart':
    case 'freshIdentity':
    case 'state':
    case 'computed':
    case 'prop':
    case 'local':
      return []
    case 'arithmetic':
    case 'comparison':
    case 'logical':
      return [node.left, node.right]
    case 'negation':
    case 'not':
      return [node.operand]
    case 'conditional':
      return [node.condition, node.then, node.else]
    case 'array':
      return node.elements
    case 'concat':
      return node.parts
    case 'sequence':
      return [node.count]
    case 'traverse':
      return [node.of, node.body]
    case 'fold':
      return [node.of, node.initial, node.body]
    case 'search':
      return [node.of, node.value]
    case 'object':
      return node.fields.map((field) => field.value)
    case 'jsonEntries':
      return [node.of, ...node.locals.map((v) => v.value), node.predicate]
    case 'json':
    case 'member':
    case 'length':
      return [node.of]
    case 'nothing':
      return []
    case 'join':
      return [node.of, node.separator]
    case 'textEdit':
      return [node.of, ...node.arguments]
    case 'formatted':
      return [node.value]
    case 'coalesce':
      return [node.value, node.fallback]
    case 'unwrap':
    case 'present':
      return [node.value]
    case 'subscript':
      return [node.of, node.index, ...(node.fallback ? [node.fallback] : [])]
    case 'invoke':
      return node.arguments
    case 'fetch':
      return [
        node.url,
        ...(node.query ? [node.query] : []),
        ...(node.body ? [node.body] : []),
        ...(node.headers ? [node.headers] : []),
        ...(node.files ? [node.files] : []),
      ]
    case 'interpolation':
      return node.parts
    case 'convert':
    case 'fixed':
      return [node.value]
    case 'rewrite':
      return [node.of]
    case 'match':
      return [node.of, node.value]
    case 'parse':
      return [node.text]
    case 'isNaN':
    case 'round':
    case 'abs':
      return [node.operand]
    case 'find':
      return [node.of, node.body, ...(node.fallback ? [node.fallback] : [])]
    case 'slice':
      return [node.of, node.start, ...(node.end ? [node.end] : [])]
    case 'split':
      return [node.of]
    case 'extremum':
      return node.operands
    case 'sorted':
      return [node.of, ...(node.compare ? [node.compare.body] : [])]
    case 'record':
      return node.entries.flatMap((entry) =>
        'spread' in entry ? [entry.spread] : [entry.key, entry.value],
      )
    case 'lookup':
    case 'hasKey':
      return [node.of, node.key]
    case 'recordPart':
      return [node.of]
    case 'at':
      return [node.of, node.index]
    case 'makeDate':
      return madeFrom(node)
    case 'datePart':
    case 'dateText':
      return [node.of]
    case 'translate':
      return [...node.values.map(({ value }) => value), ...(node.count ? [node.count] : [])]
    case 'dateWith':
      return [node.of, node.value]
  }
}

function madeFrom({ from }: MakeDate): Expression[] {
  if (from.kind === 'time') return [from.time]
  if (from.kind === 'text') return [from.text]
  return from.kind === 'parts' ? from.parts : []
}

export interface Visitor {
  write?(target: Place): void
  statement?(node: Statement): void
  view?(node: View): void
  /** Called for every expression, however deep, with the span of what it is written in. */
  expression?(node: Expression, span: Span): void
}

export function visit(component: Component, visitor: Visitor): void {
  for (const prop of component.props)
    if (prop.default) visitExpression(prop.default, prop.span, visitor)
  for (const capture of component.captures ?? [])
    visitExpression(capture.value, component.span, visitor)
  for (const state of component.state) visitExpression(state.initial, state.span, visitor)
  for (const computed of component.computed) {
    visitExpression(computed.value, computed.span, visitor)
    for (const key of computed.dependencies ?? []) visitExpression(key, computed.span, visitor)
  }
  for (const declaration of component.functions) visitStatements(declaration.body, visitor)
  for (const watcher of component.watchers) {
    for (const { source } of watcher.sources) visitExpression(source, watcher.span, visitor)
    visitStatements(watcher.body, visitor)
  }
  for (const effect of component.effects) visitStatements(effect.body, visitor)
  visitViews([component.view], visitor)
}

/** Fields written anywhere in the app, including direct two-way bindings and child handlers. */
export function writtenModelFields(module: Module): Set<Field> {
  const written = new Set<Field>()
  for (const component of module.components) {
    const models = new Map([...module.models, ...component.models].map((m) => [m.name, m]))
    visit(component, {
      write(target) {
        if (target.kind !== 'member' || target.of.type.kind !== 'object') return
        const model = models.get(target.of.type.name)
        const field = model?.fields.find((f) => f.name === target.name)
        if (field) written.add(field)
      },
    })
  }
  return written
}

/** The type of everything that a component declares and of every expression in it. */
export function types(component: Component): Type[] {
  const { props, events, models, state, computed, functions } = component
  const found = [
    ...[...props, ...state, ...computed].map(({ type }) => type),
    ...[...events, ...functions].flatMap(({ parameters }) => parameters.map(({ type }) => type)),
    ...models.flatMap(({ fields }) => fields.map(({ type }) => type)),
    ...functions.flatMap(({ result }) => result ?? []),
  ]
  visit(component, {
    statement(node) {
      if (node.kind === 'let') found.push(node.type)
      if (node.kind === 'http' && node.result) found.push(node.result)
    },
    expression(node) {
      found.push(node.type)
    },
  })
  return found
}

/** The names of the states of a component that a motion moves, frame after frame. */
export function movedStates(component: Component): Set<string> {
  const moved = new Set<string>()
  visit(component, {
    statement(node) {
      if (node.kind === 'animate' && !node.target.store) moved.add(node.target.name)
    },
  })
  return moved
}

/** Every list of statements that runs on its own: of a function, a watcher, an effect, a view. */
export function bodies(component: Component): Statement[][] {
  const found = [...component.functions, ...component.watchers, ...component.effects].map(
    ({ body }) => body,
  )
  function record(value: ControlValue | undefined) {
    if (value?.kind === 'binding') found.push(value.body)
  }
  visitViews([component.view], {
    view(node) {
      if (node.kind === 'button' || node.kind === 'pressable') found.push(node.action)
      if (node.kind === 'cover') found.push(node.dismiss)
      if (node.kind === 'list' && node.endReached) found.push(node.endReached)
      if (node.kind === 'menu') found.push(node.actions.body)
      if (node.kind === 'listItem') {
        if (node.delete) found.push(node.delete)
        if (node.actions) found.push(node.actions.body)
      }
      switch (node.kind) {
        case 'tabs':
        case 'picker':
          record(node.selection)
          break
        case 'input':
          if (node.focus) found.push(node.focus)
          if (node.blur) found.push(node.blur)
          if (node.submit) found.push(node.submit)
          record(node.text)
          break
        case 'toggle':
          record(node.on)
          break
        case 'navigation':
          record(node.destination?.path)
          break
        case 'datePicker':
        case 'slider':
          record(node.value)
          break
        case 'screen':
          for (const request of node.requests ?? []) {
            record(request.response)
            found.push(...request.handlers.map((h) => h.body))
          }
          for (const socket of node.sockets ?? []) found.push(...socket.handlers.map((h) => h.body))
          record(node.search?.text)
          break
      }
      if (node.kind === 'screen') {
        found.push(...barItems(node).map(({ action }) => action))
        for (const modal of node.presentations ?? []) {
          record(modal.open)
          if (modal.kind === 'alert') found.push(modal.confirm)
        }
      }
      if (node.kind === 'instance') found.push(...node.handlers.map(({ body }) => body))
    },
  })
  return found
}

/** Every item the bar of a screen can have, under a condition or not. */
export function barItems(screen: Screen): BarItem[] {
  const all = (entries: BarEntry[]): BarItem[] =>
    entries.flatMap((entry) =>
      entry.kind === 'item' ? [entry] : [...all(entry.then), ...all(entry.else)],
    )
  return all(screen.bar?.items ?? [])
}

/** The conditions that the items of a bar are under. */
export function barConditions(screen: Screen): BarWhen[] {
  const all = (entries: BarEntry[]): BarWhen[] =>
    entries.flatMap((entry) =>
      entry.kind === 'item' ? [] : [entry, ...all(entry.then), ...all(entry.else)],
    )
  return all(screen.bar?.items ?? [])
}

export function visitExpression(node: Expression, span: Span, visitor: Visitor): void {
  visitor.expression?.(node, span)
  for (const operand of operands(node)) visitExpression(operand, span, visitor)
}

export function visitStatements(body: Statement[], visitor: Visitor): void {
  for (const node of body) {
    visitor.statement?.(node)
    const read = (value: Expression) => visitExpression(value, node.span, visitor)
    switch (node.kind) {
      case 'http':
        read(node.url)
        if (node.query) read(node.query)
        if (node.body) read(node.body)
        if (node.headers) read(node.headers)
        for (const h of node.handlers) visitStatements(h.body, visitor)
        break
      case 'loop':
        visitStatements([node.variable], visitor)
        read(node.condition)
        visitStatements(node.body, visitor)
        visitStatements([node.step], visitor)
        break
      case 'iterate':
        read(node.of)
        visitStatements(node.body, visitor)
        break
      case 'while':
        read(node.condition)
        visitStatements(node.body, visitor)
        break
      case 'try':
        visitStatements(node.body, visitor)
        visitStatements(node.recover?.body ?? [], visitor)
        visitStatements(node.always ?? [], visitor)
        break
      case 'throw':
        read(node.message)
        break
      case 'log':
        read(node.message)
        break
      case 'startTimer':
        read(node.delay)
        if (node.id) {
          visitor.write?.(node.id)
          read(node.id)
        }
        visitStatements(node.body, visitor)
        break
      case 'stopTimer':
        read(node.id)
        break
      case 'sleep':
        read(node.delay)
        break
      case 'motion':
        visitStatements(node.body, visitor)
        visitStatements(node.ended?.body ?? [], visitor)
        break
      case 'animate':
        visitor.write?.(node.target)
        read(node.to)
        if (node.curve.kind === 'tween') read(node.curve.duration)
        break
      case 'atOnce':
        for (const body of node.bodies) visitStatements(body, visitor)
        break
      case 'still':
        break
      case 'send':
        read(node.url)
        if (node.query) read(node.query)
        if (node.body) read(node.body)
        if (node.headers) read(node.headers)
        if (node.files) read(node.files)
        break
      case 'sort':
        read(node.target)
        if (node.compare) read(node.compare.body)
        break
      case 'let':
        read(node.value)
        break
      case 'assign':
      case 'append':
        visitor.write?.(node.target)
        read(node.target)
        read(node.value)
        break
      case 'remove':
        visitor.write?.(node.target)
        read(node.target)
        read(node.start)
        read(node.count)
        break
      case 'put':
        visitor.write?.(node.target)
        read(node.target)
        read(node.key)
        read(node.value)
        break
      case 'delete':
        visitor.write?.(node.target)
        read(node.target)
        read(node.key)
        break
      case 'together':
        visitStatements(node.tasks, visitor)
        break
      case 'call':
      case 'emit':
        node.arguments.forEach(read)
        break
      case 'if':
        read(node.condition)
        visitStatements(node.then, visitor)
        visitStatements(node.else, visitor)
        break
      case 'return':
        if (node.value) read(node.value)
        break
    }
  }
}

export function visitViews(nodes: View[], visitor: Visitor): void {
  for (const node of nodes) {
    visitor.view?.(node)
    const read = (value: Expression) => visitExpression(value, node.span, visitor)
    if ('style' in node) for (const size of Object.values(node.style.measured ?? {})) read(size)
    if ('style' in node) for (const length of pinnedLengths(node.style.pin)) read(length)
    if ('style' in node) for (const value of posed(node.style.pose)) read(value)
    if ('style' in node) for (const { condition } of node.style.when ?? []) read(condition)
    if ('style' in node) for (const value of accessed(node.access)) read(value)
    const binding = (value: ControlValue, span = node.span) => {
      if (value.kind !== 'binding') visitor.write?.(value)
      visitExpression(controlRead(value), span, visitor)
      if (value.kind === 'binding') visitStatements(value.body, visitor)
    }
    switch (node.kind) {
      case 'tabs':
        if (node.selection) binding(node.selection)
        for (const tab of node.items) {
          read(tab.title)
          if (tab.badge) read(tab.badge)
          visitViews([tab.content], visitor)
        }
        break
      case 'datePicker':
        binding(node.value)
        read(node.label)
        break
      case 'slider':
        binding(node.value)
        read(node.min)
        read(node.max)
        if (node.step) read(node.step)
        break
      case 'menu':
        read(node.label)
        read(node.actions.names)
        visitStatements(node.actions.body, visitor)
        break
      case 'web':
      case 'video':
        read(node.source)
        break
      case 'map':
        read(node.latitude)
        read(node.longitude)
        if (node.zoom) read(node.zoom)
        if (node.title) read(node.title)
        break
      case 'picture':
        if (node.transitionTag) read(node.transitionTag)
        if (node.zoomRoute) read(node.zoomRoute)
        read(node.alt)
        if (node.source.kind !== 'asset') read(node.source.value)
        break
      case 'progress':
        read(node.label)
        break
      case 'section':
        read(node.title)
        visitViews(node.children, visitor)
        break
      case 'stack':
        visitViews(node.under ?? [], visitor)
        visitViews(node.children, visitor)
        visitViews(node.over ?? [], visitor)
        break
      case 'form':
      case 'layers':
        visitViews(node.children, visitor)
        break
      case 'deck':
        read(node.shown)
        visitViews(
          node.items.map((item) => item.content),
          visitor,
        )
        break
      case 'cover':
        read(node.open)
        visitStatements(node.dismiss, visitor)
        visitViews(node.children, visitor)
        break
      case 'picker':
        binding(node.selection)
        read(node.options)
        read(node.label)
        break
      case 'list':
        if (node.scrollTo) read(node.scrollTo)
        if (node.scrollTrigger) read(node.scrollTrigger)
        if (node.reorder) binding(node.reorder)
        visitViews([node.rows], visitor)
        if (node.endReached) visitStatements(node.endReached, visitor)
        break
      case 'listItem':
        visitViews([node.content], visitor)
        if (node.delete) visitStatements(node.delete, visitor)
        if (node.actions) {
          read(node.actions.names)
          visitStatements(node.actions.body, visitor)
        }
        break
      case 'scroll':
        if (node.statusBoundary) read(node.statusBoundary)
        visitViews([node.content], visitor)
        break
      case 'navigation':
        visitViews([node.root], visitor)
        if (node.destination) {
          const { path, screen } = node.destination
          binding(path)
          visitViews([screen], visitor)
        }
        break
      case 'screen':
        for (const r of node.requests ?? []) {
          read(r.url)
          if (r.query) read(r.query)
          if (r.trigger) read(r.trigger)
          if (r.body) read(r.body)
          if (r.response) binding(r.response)
          for (const h of r.handlers) visitStatements(h.body, visitor)
        }
        for (const s of node.sockets ?? []) {
          read(s.url)
          if (s.headers) read(s.headers)
          if (s.send) read(s.send)
          if (s.trigger) read(s.trigger)
          for (const h of s.handlers) visitStatements(h.body, visitor)
        }
        if (node.search) {
          binding(node.search.text)
          read(node.search.hint)
        }
        for (const modal of node.presentations ?? []) {
          binding(modal.open, modal.span)
          if (modal.kind === 'sheet') visitViews([modal.content], visitor)
          else {
            for (const value of [modal.title, modal.message, modal.confirmText, modal.cancelText])
              visitExpression(value, modal.span, visitor)
            visitStatements(modal.confirm, visitor)
          }
        }
        if (node.bar) read(node.bar.title)
        for (const { condition, span } of barConditions(node)) {
          visitExpression(condition, span, visitor)
        }
        for (const item of barItems(node)) {
          if (item.disabled) visitExpression(item.disabled, item.span, visitor)
          if (item.label) visitExpression(item.label, item.span, visitor)
          visitStatements(item.action, visitor)
        }
        visitViews([node.content], visitor)
        break
      case 'image':
        break
      case 'vector':
        for (const value of drawnValues(node)) read(value)
        break
      case 'text':
        read(node.content)
        break
      case 'button':
      case 'pressable':
        if (node.kind === 'pressable') {
          visitViews(node.children, visitor)
          if (node.menu) {
            read(node.menu.title)
            visitViews([node.menu.preview], visitor)
            visitStatements(node.menu.action, visitor)
          }
          if (node.preparation) {
            read(node.preparation.route)
            visitStatements(node.preparation.start, visitor)
          }
        }
        if (node.disabled) read(node.disabled)
        if (node.kind === 'button') read(node.label)
        visitStatements(node.action, visitor)
        break
      case 'input':
        binding(node.text)
        if (node.focused) read(node.focused)
        if (node.focus) visitStatements(node.focus, visitor)
        if (node.blur) visitStatements(node.blur, visitor)
        if (node.submit) visitStatements(node.submit, visitor)
        if (node.error) read(node.error)
        read(node.hint)
        break
      case 'toggle':
        binding(node.on)
        break
      case 'instance':
        if (node.identity) read(node.identity)
        for (const { value } of node.props) read(value)
        for (const { place } of node.bound ?? []) read(place)
        for (const { body } of node.handlers) visitStatements(body, visitor)
        for (const content of node.slots ?? []) visitViews(content.children, visitor)
        break
      case 'slot':
        for (const { value } of node.arguments ?? []) read(value)
        visitViews(node.fallback, visitor)
        break
      case 'when':
        read(node.condition)
        visitViews(node.then, visitor)
        visitViews(node.else, visitor)
        break
      case 'each':
        read(node.items)
        if (node.key) read(node.key)
        visitViews(node.children, visitor)
        break
    }
  }
}

/** The values that what is read of a view is worked out from. */
export function accessed(access: Access | undefined): Expression[] {
  if (!access) return []
  return [access.label, access.hint, access.hidden, access.selected].filter(
    (value) => value !== undefined,
  )
}

/** A store as a component that shows nothing, for what reads the parts of a component. */
export function storeComponent(store: Store): Component {
  return {
    name: store.name,
    props: [],
    events: [],
    state: store.state,
    computed: store.computed,
    functions: store.functions ?? [],
    effects: [],
    watchers: [],
    models: [],
    view: {
      kind: 'stack',
      axis: 'vertical',
      spacing: 0,
      children: [],
      style: {},
      span: store.span,
    },
    span: store.span,
  }
}
