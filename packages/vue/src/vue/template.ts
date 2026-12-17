import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import {
  conform,
  declareLocal,
  describeType,
  lowerBody,
  lowerClasses,
  lowerCondition,
  lowerExpression,
  lowerPlace,
  routeLocation,
  recover,
  Refusal,
  refuse,
  type Context,
  type Range,
  type Signature,
  namedFunction,
} from '@rafaelaugusto/mavis-compiler-typescript'
import ts from 'typescript'
import { shape } from './route-adapters.js'
import { eventParameters, SENDING } from '@rafaelaugusto/mavis-compiler-ui'
import type {
  Attribute,
  Each,
  Element,
  Event,
  Given,
  Instance,
  Model,
  Node,
  Slot,
} from '@rafaelaugusto/mavis-compiler-ui'
import type { Loop, TemplateScope } from './scope.js'
import type { ComponentBindings } from './bindings.js'
import type { Source } from './source.js'
import { routerNavigation } from '@rafaelaugusto/mavis-compiler-frontend'
import type {
  TemplateBranch,
  TemplateContent,
  TemplateElement,
  TemplateLoop,
  TemplateNode,
  TemplateSlot,
  WrittenProp,
} from './template-tree.js'
import { camelize, componentNamed } from './virtual.js'

/** What a component has to say for another to show it. */
export type Shown = Pick<ir.Component, 'name' | 'props' | 'events' | 'slots'>

/** The components a script imports, by the name it gives each. None for one that was refused. */
export type Imported = ReadonlyMap<string, Shown | undefined>

export function lowerTemplate(
  { template, module, outline, router, nativeScript, setup }: Source,
  scope: TemplateScope,
  context: Context,
  imported: Imported,
): Node | undefined {
  /** The names that the `v-for`s around what is being lowered give their items and positions. */
  const repeated: string[] = []

  const unreadable = (span: ir.Span) =>
    new Refusal({
      code: 'unsupported-expression',
      message: 'This expression could not be read on its own',
      span,
    })

  const embedded = (written: Range, span: ir.Span): Range => {
    const range = module.embedded.get(written)
    if (!range) throw unreadable(span)
    return range
  }

  const expression = (written: Range, span: ir.Span): ts.Expression => {
    const node = scope.expression(embedded(written, span))
    if (!node) throw unreadable(span)
    return node
  }

  const handler = (prop: WrittenProp): ir.Statement[] => {
    const block = scope.handler(embedded(prop.written, prop.span))
    if (!block) throw unreadable(prop.span)
    const [only] = block.statements
    if (only && block.statements.length === 1 && ts.isExpressionStatement(only)) {
      const written = only.expression
      const isName =
        ts.isIdentifier(written) ||
        (ts.isPropertyAccessExpression(written) && context.stores?.member(written) !== undefined)
      const named = isName && namedFunction(written, context)
      if (named) return [byName(named, only)]
      if (ts.isArrowFunction(written) || ts.isFunctionExpression(written)) return inline(written)
    }
    return lowerBody(block, context)
  }

  /** A handler written as a function is called with the event, which it cannot take yet. */
  const inline = (written: ts.ArrowFunction | ts.FunctionExpression): ir.Statement[] => {
    const [event] = written.parameters
    const isAsync = written.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    if (event || isAsync) {
      throw refuse(
        context,
        event ?? written,
        'unsupported-handler',
        'A handler written as a function cannot take the event or be async yet',
      )
    }
    return lowerBody(written.body, context)
  }

  /** A handler given by name is called with the event, which no parameter can take yet. */
  const byName = (called: Signature & { shared?: true }, node: ts.Node): ir.Statement => {
    if (called.parameters.length > 0) {
      throw refuse(
        context,
        node,
        'unsupported-handler',
        `${called.name} takes parameters: call it with them, as in ${called.name}(…)`,
      )
    }
    return {
      kind: 'call',
      function: called.name,
      ...(called.shared && { shared: true as const }),
      arguments: [],
      span: context.span(node),
    }
  }

  /** `$event` is the first value of the event, under the name its component gives that value. */
  const answered = (prop: WrittenProp, event: ir.Event, shown: Pick<Shown, 'name'>): ir.Handler => {
    const listener = scope.listener(embedded(prop.written, prop.span))
    if (!listener) throw unreadable(prop.span)
    const answer = (parameters: string[], body: ir.Statement[]): ir.Handler => ({
      event: event.name,
      parameters,
      body,
    })
    if (listener.kind === 'statements') {
      const [first] = event.parameters
      const symbol = context.checker.getSymbolAtLocation(listener.event)
      if (!first || !symbol || !mentions(listener.body, symbol, context.checker)) {
        return answer([], lowerBody(listener.body, context))
      }
      const name = [first.name, 'event'].find((candidate) => !repeated.includes(candidate))
      if (name === undefined) {
        throw new Refusal({
          code: 'unsupported-handler',
          message: `$event is ${first.name} in ${shown.name}, or else event, and a v-for already uses both names here: write the handler as a function that names the value`,
          span: prop.span,
        })
      }
      context.locals.set(symbol, { kind: 'local', name, type: first.type })
      return answer([name], lowerBody(listener.body, context))
    }
    const { written } = listener
    const named = namedFunction(written, context)
    if (named) {
      const given = named.parameters.map(({ name, type }, position): ir.Expression => {
        const handed = event.parameters[position]
        if (!handed) throw unreadable(prop.span)
        return conform({ kind: 'local', name, type: handed.type }, type, written, context)
      })
      const span = context.span(written)
      return answer(
        named.parameters.map(({ name }) => name),
        [
          {
            kind: 'call',
            function: named.name,
            ...(named.shared && { shared: true as const }),
            arguments: given,
            span,
          },
        ],
      )
    }
    if (!ts.isArrowFunction(written) && !ts.isFunctionExpression(written)) {
      throw refuse(
        context,
        written,
        'unsupported-handler',
        'An event is answered with statements, a function written here or a function of the script, for now',
      )
    }
    if (written.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)) {
      throw refuse(context, written, 'unsupported-handler', 'A handler cannot be async yet')
    }
    const names = written.parameters.map((parameter, position) => {
      const handed = event.parameters[position]
      const isPlain = !parameter.initializer && !parameter.dotDotDotToken
      if (!handed || !isPlain || !ts.isIdentifier(parameter.name)) {
        throw refuse(
          context,
          parameter,
          'unsupported-handler',
          `A handler names the values of ${event.name} one by one, for now`,
        )
      }
      return declareLocal(context, parameter.name, handed.type).name
    })
    return answer(names, lowerBody(written.body, context))
  }

  /** `v-model` gives a model of the component a place, which it reads and assigns. */
  const bind = (prop: WrittenProp, shown: Shown): ir.BoundArgument => {
    const name = camelize(prop.name)
    const declared = shown.props.find((candidate) => candidate.name === name)
    if (!declared?.bound) {
      throw new Refusal({
        code: declared ? 'unsupported-model' : 'unknown-prop',
        message: declared
          ? `${name} is a prop of ${shown.name} that it does not assign, so it is given as :${name}`
          : `${shown.name} has no model for ${modelDirective(name)}`,
        span: prop.span,
      })
    }
    const written = expression(prop.written, prop.span)
    const place = lowerPlace(written, context)
    conform(place, declared.type, written, context)
    return { name, place }
  }

  const instance = (node: TemplateElement, shown: Shown): Instance => {
    const props: ir.Argument[] = []
    let identity: ir.Expression | undefined
    const bound: ir.BoundArgument[] = []
    const handlers: ir.Handler[] = []
    const attributes: Attribute[] = []
    const refusal = (code: string, message: string, span: ir.Span) =>
      new Refusal({ code, message, span })
    const given = (name: string) =>
      props.some((prop) => prop.name === name) || bound.some((prop) => prop.name === name)
    for (const prop of node.props) {
      const { span } = prop
      recover(context.diagnostics, () => {
        const name = camelize(prop.name)
        if (nativeScript && name === 'key' && prop.kind === 'bound') {
          identity = lowerExpression(expression(prop.written, span), context)
          if (identity.type.kind !== 'string' && !ir.isNumeric(identity.type))
            throw refusal('unsupported-value', 'A key is text or a number', span)
          return
        }
        if (prop.kind === 'model') {
          if (given(name)) throw refusal('duplicate-prop', `${prop.name} is given twice`, span)
          const input = shown.props.find((p) => p.name === name && !p.bound)
          const update = shown.events.find((e) => e.name === 'update:' + name)
          if (
            input &&
            update &&
            update.parameters.length === 1 &&
            ir.sameType(input.type, update.parameters[0]!.type)
          ) {
            const written = expression(prop.written, span)
            const target = lowerPlace(written, context)
            props.push({
              name,
              value: conform(lowerExpression(written, context), input.type, written, context),
            })
            const local = 'mvUpdated'
            handlers.push({
              event: update.name,
              parameters: [local],
              body: [
                {
                  kind: 'assign',
                  target,
                  operator: '=',
                  value: { kind: 'local', name: local, type: input.type },
                  span,
                },
              ],
            })
            return
          }
          bound.push(bind(prop, shown))
          return
        }
        if (prop.kind === 'event') {
          const event = shown.events.find((event) => camelize(event.name) === name)
          const model = shown.props.find(
            (candidate) => candidate.bound && name === camelize(`update:${candidate.name}`),
          )
          if (model) {
            throw refusal(
              'unsupported-model',
              `${prop.name} is how ${shown.name} assigns its ${model.name} model, which is given with ${modelDirective(model.name)}`,
              span,
            )
          }
          if (!event) {
            throw refusal('unknown-event', `${shown.name} has no ${prop.name} event`, span)
          }
          handlers.push(answered(prop, event, shown))
          return
        }
        const declared = shown.props.find((candidate) => candidate.name === name)
        if (!declared && prop.kind === 'static') {
          attributes.push({ name: prop.name, value: ir.text(prop.value), span })
          return
        }
        if (!declared) {
          throw refusal('unknown-prop', `${prop.name} is not a prop of ${shown.name}`, span)
        }
        if (given(name)) {
          throw refusal('duplicate-prop', `${prop.name} is given twice`, span)
        }
        if (declared.bound) {
          throw refusal(
            'unsupported-model',
            `${prop.name} is a model of ${shown.name}, which is given with ${modelDirective(name)}`,
            span,
          )
        }
        if (prop.kind !== 'static') {
          const written = expression(prop.written, span)
          const source = lowerExpression(written, context)
          const target = declared.type
          if (
            source.kind === 'local' &&
            target.kind === 'object' &&
            source.type.kind === 'object' &&
            source.type.name !== target.name
          ) {
            const from = context.models.named(source.type.name)
            const into = context.models.named(target.name)
            if (
              from &&
              into &&
              from.fields.length > into.fields.length &&
              into.fields.every((f) =>
                from.fields.some((g) => g.name === f.name && ir.sameType(f.type, g.type)),
              )
            ) {
              props.push({
                name,
                value: {
                  kind: 'object',
                  type: target,
                  fields: into.fields.map(({ name, type }) => ({
                    name,
                    value: { kind: 'member', of: source, name, type },
                  })),
                },
              })
              return
            }
          }
          const value = conform(source, target, written, context)
          props.push({ name, value })
        } else if (nativeScript && declared.type.kind === 'boolean' && prop.value === '') {
          props.push({ name, value: { kind: 'literal', value: true, type: { kind: 'boolean' } } })
        } else if (declared.type.kind === 'string') {
          props.push({ name, value: ir.text(prop.value) })
        } else {
          throw refusal(
            'unsupported-value',
            `${prop.name} is ${describeType(declared.type)} in ${shown.name}, so it is given as :${prop.name}`,
            span,
          )
        }
      })
    }
    const written = new Set(node.props.map((prop) => camelize(prop.name)))
    for (const prop of shown.props)
      if (nativeScript && prop.routeEntry) {
        written.add(prop.name)
        props.push({ name: prop.name, value: { kind: 'prop', name: prop.name, type: prop.type } })
      }
    const missing = shown.props
      .filter((prop) => !written.has(prop.name) && !prop.default && !prop.optional)
      .map(({ name, bound }) => (bound ? modelDirective(name) : name))
    if (missing.length > 0) {
      context.diagnostics.push({
        code: 'missing-prop',
        message: `${shown.name} needs ${missing.join(', ')}`,
        span: node.span,
      })
    }
    if (node.caption) {
      context.diagnostics.push({
        code: 'unexpected-children',
        message: `${shown.name} cannot be given text between its tags yet`,
        span: node.span,
      })
    }
    const slots = filled(node, shown)
    return {
      kind: 'instance',
      shown: {
        kind: 'instance',
        component: shown.name,
        ...(identity && { identity }),
        props,
        ...(bound.length > 0 && { bound }),
        handlers,
        span: node.span,
      },
      attributes,
      ...(slots.length ? { slots } : {}),
      span: node.span,
    }
  }

  /**
   * What the tag of a component gives its slots: the default one what is between the tags, and
   * each other one what a `<template #name>` holds. A slot given nothing shows its fallback.
   */
  const filled = (node: TemplateElement, shown: Shown): Given[] => {
    const [first] = node.children
    const last = node.children.at(-1)
    const between: TemplateContent[] =
      first && last
        ? [
            {
              slot: ir.DEFAULT_SLOT,
              ...(node.scope && { scope: node.scope }),
              body: node.children,
              span: { ...first.span, end: last.span.end },
            },
          ]
        : []
    return [...between, ...(node.slots ?? [])].flatMap(({ slot, scope: taken, body, span }) => {
      const declared = shown.slots?.find(({ name }) => name === slot)
      if (!declared) {
        context.diagnostics.push({
          code: 'unknown-slot',
          message:
            slot === ir.DEFAULT_SLOT
              ? `${shown.name} has no slot for what is written between its tags`
              : `${shown.name} has no ${slot} slot`,
          span,
        })
        return []
      }
      if (body.length === 0) return []
      if (declared.fallback && !body.some(alwaysShows)) {
        context.diagnostics.push({
          code: 'unsupported-slot',
          message: `The ${slot} slot of ${shown.name} shows its fallback when what it is given shows nothing, and this can show nothing, which is not supported yet`,
          span,
        })
        return []
      }
      const values = taken ? slotValues(taken, span, declared, shown) : undefined
      if (values === null) return []
      const locals = (values ?? []).map(({ local }) => local)
      repeated.push(...locals)
      const children = nodes(body)
      repeated.length -= locals.length
      if (children.length === 0) return []
      return [{ slot, ...(values && { values }), children, span }]
    })
  }

  /**
   * The locals that `#row="{ item, index: position }"` gives the values a scoped slot hands, typed
   * as the slot hands them. Null when they cannot be taken.
   */
  const slotValues = (
    taken: Range,
    span: ir.Span,
    declared: ir.SlotDeclaration,
    shown: Shown,
  ): ir.SlotValue[] | null => {
    const pattern = scope.slotValues(embedded(taken, span))
    const handed = declared.parameters ?? []
    if (!pattern || !ts.isObjectBindingPattern(pattern)) {
      context.diagnostics.push({
        code: 'unsupported-slot',
        message: `Take the values of a slot by their names, as in #${declared.name}="{ ${handed[0]?.name ?? 'item'} }"`,
        span,
      })
      return null
    }
    const values: ir.SlotValue[] = []
    for (const element of pattern.elements) {
      const named = element.propertyName ?? element.name
      if (
        element.dotDotDotToken ||
        element.initializer ||
        !ts.isIdentifier(element.name) ||
        !ts.isIdentifier(named)
      ) {
        context.diagnostics.push({
          code: 'unsupported-slot',
          message: 'A value of a slot is taken by its name, or renamed as in { item: task }',
          span: context.span(element),
        })
        return null
      }
      const parameter = handed.find(({ name }) => name === named.text)
      if (!parameter) {
        context.diagnostics.push({
          code: 'unknown-slot',
          message: `The ${declared.name} slot of ${shown.name} hands no ${named.text}`,
          span: context.span(element),
        })
        return null
      }
      const local = declareLocal(context, element.name, parameter.type)
      values.push({ name: parameter.name, local: local.name })
    }
    return values
  }

  /** A `<slot>` of this component, which shows what it is given or else its fallback. */
  const outlet = (node: TemplateSlot): Slot => {
    const handed = (node.values ?? []).map(({ name, written, span }) => ({
      name,
      value: lowerExpression(expression(written, span), context),
    }))
    return {
      kind: 'slot',
      name: node.name,
      ...(handed.length > 0 && { arguments: handed }),
      fallback: nodes(node.fallback),
      span: node.span,
    }
  }

  /**
   * `<RouterView>`: a Navigation bound to the path of vue-router, which starts with the screen of
   * `/` and shows, for each path pushed, the screen of the route it matches, given its params.
   */
  const routed = (node: TemplateElement): Node[] => {
    const { span } = node
    const read = router?.read
    if (!read || 'problem' in read) {
      context.diagnostics.push({
        code: 'unsupported-router',
        message:
          read && 'problem' in read ? read.problem : 'RouterView shows the routes of vue-router',
        span,
      })
      return []
    }
    if (read.native && context.stores) {
      const issue = (message: string): Node[] => {
        context.diagnostics.push({ code: 'unsupported-router', message, span })
        return []
      }
      const props = new Map(node.props.map((p) => [camelize(p.name), p]))
      const name = props.get('name'),
        initial = props.get('initial'),
        reset = props.get('backToRootOnReselect')
      if (
        node.children.length ||
        node.slots?.length ||
        node.props.some(
          (p) =>
            p.kind !== 'static' ||
            !['name', 'initial', 'backToRootOnReselect'].includes(camelize(p.name)),
        )
      )
        return issue('RouterView takes a literal name, initial path and backToRootOnReselect')
      const frame = name?.kind === 'static' ? name.value : 'default'
      const start = initial?.kind === 'static' ? initial.value : '/'
      const importedRef = (registration: { file: string; ref: string }) => {
        const file = context.program?.getSourceFile(registration.file)
        return file?.statements
          .flatMap((statement) => {
            const imports =
              ts.isImportDeclaration(statement) &&
              !statement.importClause?.isTypeOnly &&
              statement.importClause?.namedBindings
            return imports && ts.isNamedImports(imports)
              ? imports.elements.filter((s) => !s.isTypeOnly)
              : []
          })
          .find((s) => s.name.text === registration.ref)
      }
      if (read.after && !context.stores.afterNavigation) {
        const writes = []
        for (const write of read.after) {
          const ref = importedRef(write)
          const target = ref && context.stores.of(ref.name)
          if (target?.kind !== 'state' || target.type.kind !== 'string')
            return issue('router.afterEach needs a writable imported string ref')
          writes.push({ target, from: write.from, full: write.full })
        }
        context.stores.afterNavigation = writes
        context.natives!.ensure(ir.ROUTE_PATH, span)
      }
      if (read.guard && read.routes.some((r) => r.protected) && !context.stores.routerGuard) {
        const guard = read.guard
        const ref = importedRef(guard)
        const allowed = ref && context.stores.of(ref.name)
        if (!allowed || allowed.type.kind !== 'boolean')
          return issue('router.beforeEach needs an imported boolean ref or computed value')
        context.stores.routerGuard = { allowed, redirect: guard.redirect, query: guard.query }
      }
      if (read.restore && !context.stores.routeRestore)
        context.stores.routeRestore = {
          target: context.stores.setting(read.restore.key, { kind: 'string' }, span),
          maxAge: read.restore.maxAge,
        }
      if (read.links) {
        context.stores.routeLinks = read.links
        context.natives!.ensure(ir.ROUTE_LINK, span)
        if (read.links.fallback) context.natives!.ensure(ir.ROUTE_FRAME, span)
      }
      const frames = context.stores.routerViews
      if (!frame.trim() || frames.has(frame))
        return issue('Each RouterView needs a unique nonempty name')
      if (reset && (reset.kind !== 'static' || !['', 'true', 'false'].includes(reset.value)))
        return issue('Use backToRootOnReselect as a boolean')
      const path = context.stores.routing(
        span,
        frames.size ? 'path' + (frames.size + 1) : 'path',
        start,
      )
      frames.set(frame, {
        name: frame,
        path,
        initial: start,
        reset: reset?.kind === 'static' && reset.value !== 'false',
      })
      if (read.routes.some((route) => !imported.get(route.component))) return []
      return routerNavigation(read.routes, (name) => imported.get(name), context, span, {
        path,
        initial: start,
      })
    }
    return routerNavigation(read.routes, (name) => imported.get(name), context, span)
  }

  /**
   * `<Frame>` of a NativeScript app: a Navigation that starts with its first page and shows, for
   * each screen that `$navigateTo` opened, that component with the props it was given.
   */
  const framed = (node: TemplateElement): Node[] => {
    const { span } = node
    const [first, ...others] = node.children
    if (!first || others.length > 0 || node.props.length > 0) {
      context.diagnostics.push({
        code: 'unsupported-page',
        message: 'A Frame holds the page it starts with, and nothing else for now',
        span,
      })
      return []
    }
    const root = nodes([first])
    if (root.length === 0) return []
    const stores = context.stores
    const screens = [...(stores?.frameScreens.values() ?? [])]
    const navigation = (model: Element['model'], more: Node[]): Node[] => [
      {
        kind: 'element',
        tag: 'Navigation',
        attributes: [],
        events: [],
        model,
        children: [...root, ...more],
        span,
      },
    ]
    const last = screens.at(-1)
    if (!stores || !last) return navigation(undefined, [])
    const path = stores.frame(span)
    const route: ir.Expression = {
      kind: 'local',
      name: 'route',
      type: (path.type as ir.ArrayType).element,
    }
    const show = ({ shown, fields }: (typeof screens)[number]): Node[] => {
      const props = shown.props.map((prop): ir.Argument => {
        const type: ir.Type =
          prop.type.kind === 'optional' ? prop.type : { kind: 'optional', of: prop.type }
        const read: ir.Expression = {
          kind: 'member',
          of: route,
          name: fields.get(prop.name)!,
          type,
        }
        const value: ir.Expression =
          prop.type.kind === 'optional'
            ? read
            : prop.default
              ? { kind: 'coalesce', value: read, fallback: prop.default, type: prop.type }
              : { kind: 'unwrap', value: read, type: prop.type }
        return { name: prop.name, value }
      })
      const shows: ir.Instance = {
        kind: 'instance',
        component: shown.name,
        props,
        handlers: [],
        span,
      }
      return [{ kind: 'instance', shown: shows, attributes: [], span }]
    }
    const screen: ir.Expression = {
      kind: 'member',
      of: route,
      name: 'screen',
      type: { kind: 'string' },
    }
    const destination = screens.slice(0, -1).reduceRight<Node[]>(
      (otherwise, each) => [
        {
          kind: 'when',
          condition: {
            kind: 'comparison',
            operator: '==',
            left: screen,
            right: ir.text(each.shown.name),
            type: { kind: 'boolean' },
          },
          then: show(each),
          else: otherwise,
          span,
        },
      ],
      show(last),
    )
    const each: Node = {
      kind: 'each',
      items: path,
      item: 'route',
      index: undefined,
      key: undefined,
      children: destination,
      span,
    }
    return navigation({ place: path, span }, [each])
  }

  /**
   * `<ListView :items="expenses">` of NativeScript: a List with a row for each item, kept by its id,
   * which its template draws from `{ item, index }`, and which `@itemTap` answers when tapped.
   */
  const listed = (node: TemplateElement): Node[] => {
    const { span } = node
    const fail = (message: string, at = span) =>
      new Refusal({ code: 'unsupported-nativescript', message, span: at })
    const written = node.props.flatMap((prop) => (prop.kind === 'static' ? [] : [prop]))
    const items = written.find((prop) => prop.kind === 'bound' && prop.name === 'items')
    const tap = written.find((prop) => prop.kind === 'event' && camelize(prop.name) === 'itemTap')
    if (!items) throw fail('A ListView shows its :items, as <ListView :items="expenses">')
    if (node.slots?.some(({ slot }) => slot !== ir.DEFAULT_SLOT))
      throw fail('A ListView takes one template for every row, for now')
    const content = node.slots?.find(({ slot }) => slot === ir.DEFAULT_SLOT)
    const body = content ? content.body : node.children
    const rows = scope.rows(embedded(items.written, items.span))
    if (!rows) throw unreadable(items.span)
    const source = lowerExpression(rows.source, context)
    if (source.type.kind !== 'array')
      throw fail('The items of a ListView are an array, for now', items.span)
    const row = source.type.element
    const named = new Map<string, ir.LocalReference>()
    if (rows.pattern && !ts.isObjectBindingPattern(rows.pattern))
      throw fail('A row takes { item, index }, as #default="{ item }"', content?.span ?? span)
    for (const field of rows.pattern?.elements ?? []) {
      const key = field.propertyName ?? field.name
      const name = ts.isIdentifier(key) ? key.text : undefined
      if (!ts.isIdentifier(field.name) || field.initializer || field.dotDotDotToken || !name)
        throw fail('A row takes { item, index }, as #default="{ item }"', content?.span ?? span)
      if (name !== 'item' && name !== 'index')
        throw fail(`A row is given item and index, and no ${name}`, content?.span ?? span)
      named.set(name, declareLocal(context, field.name, name === 'item' ? row : INTEGER))
    }
    const free = (wanted: string) =>
      [wanted, `${wanted}Row`, `listView${wanted[0]!.toUpperCase()}${wanted.slice(1)}`].find(
        (candidate) =>
          !repeated.includes(candidate) &&
          ![...named.values()].some((local) => local.name === candidate),
      )!
    const item = named.get('item') ?? { kind: 'local', name: free('item'), type: row }
    const index =
      named.get('index') ??
      (tap ? { kind: 'local', name: free('index'), type: INTEGER } : undefined)
    const key = rowKey(item, context)
    if (!key)
      throw fail(
        'A ListView keeps each row by its item, a string or a number, or by an id field of it',
        items.span,
      )
    const names = index ? [item.name, index.name] : [item.name]
    repeated.push(...names)
    const drawn = nodes(body)
    const children: Node[] = tap
      ? [
          {
            kind: 'element',
            tag: 'Pressable',
            attributes: [],
            events: [{ name: 'click', action: rowTapped(tap, item, index!), span: tap.span }],
            model: undefined,
            children: drawn,
            span,
          },
        ]
      : drawn
    repeated.length -= names.length
    const each: Each = {
      kind: 'each',
      items: source,
      item: item.name,
      index: index?.name,
      key,
      children,
      span,
    }
    const list = element({
      ...node,
      props: node.props.filter((prop) => prop !== items && prop !== tap),
      children: [],
      slots: undefined,
      scope: undefined,
    })
    return [{ ...list, children: [each] }]
  }

  /** What answers `@itemTap`, which sees the row in `$event.item` and `$event.index`. */
  const rowTapped = (
    prop: WrittenProp,
    item: ir.LocalReference,
    index: ir.LocalReference,
  ): ir.Statement[] => {
    const listener = scope.listener(embedded(prop.written, prop.span))
    if (!listener) throw unreadable(prop.span)
    if (listener.kind === 'statements') {
      const event = context.checker.getSymbolAtLocation(listener.event)
      if (event)
        (context.bindings as ComponentBindings).row(
          event,
          new Map([
            ['item', item],
            ['index', index],
          ]),
        )
      return lowerBody(listener.body, context)
    }
    const named = namedFunction(listener.written, context)
    if (named && named.parameters.length === 0)
      return [
        {
          kind: 'call',
          function: named.name,
          ...(named.shared && { shared: true as const }),
          arguments: [],
          span: prop.span,
        },
      ]
    throw refuse(
      context,
      listener.written,
      'unsupported-handler',
      'itemTap gives $event.item and $event.index: call the function with them, as @itemTap="open($event.item)"',
    )
  }

  /**
   * `<RouterLink to="/about">About</RouterLink>`: a button that opens the place it goes to, or
   * puts it in the place of the screen on top with `replace`.
   */
  const linked = (node: TemplateElement): Node[] => {
    const { span } = node
    const to = node.props.find((prop) => prop.name === 'to')
    const replaces = node.props.find((prop) => prop.name === 'replace')
    const frame = nativeScript ? node.props.find((p) => p.name === 'frame') : undefined
    const flags = nativeScript
      ? node.props.filter((p) => ['withParents', 'clearHistory'].includes(camelize(p.name)))
      : []
    const zoom = nativeScript
      ? node.props.find(
          (p) => p.kind === 'static' && p.name === 'zoom' && ['', 'true'].includes(p.value),
        )
      : undefined
    const menu = setup?.menu && node.props.find((p) => p.name === 'menu')
    const preview = menu && node.props.find((p) => p.name === 'previewValue')
    const kept = node.props.filter(
      (prop) =>
        prop !== zoom &&
        prop !== menu &&
        prop !== preview &&
        prop !== to &&
        prop !== replaces &&
        prop !== frame &&
        !flags.includes(prop),
    )
    const fail = (message: string) =>
      context.diagnostics.push({ code: 'unsupported-route', message, span })
    if (!to || (to.kind !== 'static' && to.kind !== 'bound')) {
      fail(
        'A RouterLink goes to a place, as to="/about" or :to="{ name: \'profile\', params: { id } }"',
      )
      return []
    }
    if (replaces && !(replaces.kind === 'static' && replaces.value === '')) {
      fail('A RouterLink that replaces the screen on top is written <RouterLink replace>')
      return []
    }
    const place = recover(context.diagnostics, () => {
      if (to.kind === 'static') return ir.text(to.value)
      const written = expression(to.written, to.span)
      if (ts.isObjectLiteralExpression(written)) return routeLocation(written, context)
      const value = lowerExpression(written, context)
      if (value.type.kind !== 'string')
        throw new Refusal({
          code: 'unsupported-route',
          message: 'A RouterLink goes to a path, a string, or to a place of a route',
          span,
        })
      return value
    })
    if (frame && frame.kind !== 'static') {
      fail('RouterLink takes a literal frame name')
      return []
    }
    if (flags.some((p) => p.kind !== 'static' || (p.value !== '' && p.value !== 'true'))) {
      fail('RouterLink takes withParents and clearHistory as boolean attributes')
      return []
    }
    const opens = context.shared?.router(replaces ? 'replace' : 'push', span, frame?.value, {
      withParents: flags.some((p) => camelize(p.name) === 'withParents'),
      clearHistory: flags.some((p) => camelize(p.name) === 'clearHistory'),
    })
    if (!place || !opens) return []
    if (nativeScript && node.children.length) {
      const [child] = node.children
      if (
        kept.length ||
        node.children.length !== 1 ||
        child?.kind !== 'element' ||
        child.props.some((p) => p.kind === 'event' && p.name === 'tap')
      ) {
        fail('A NativeScript RouterLink wraps one element without another tap handler')
        return []
      }
      const view = element(child)
      if (zoom) {
        const sources: Element[] = []
        const visit = (v: Node) => {
          if (v.kind !== 'element') return
          if (v.tag === 'Image' && v.attributes.some((a) => a.name === 'sharedTransitionTag'))
            sources.push(v)
          for (const nested of v.children) visit(nested)
        }
        visit(view)
        if (sources.length !== 1)
          fail('A zoom link needs exactly one Image with a sharedTransitionTag')
        else sources[0]!.zoomRoute = place
      }
      if (menu?.kind === 'bound' && preview?.kind === 'bound' && setup?.menu) {
        const { width, height, prop, open } = setup.menu
        const shown = imported.get(setup.menu.preview)
        const declared = shown?.props.find((p) => p.name === prop)
        if (
          !shown ||
          !declared ||
          shown.props.some((p) => p !== declared && !p.optional && !p.default) ||
          shown.events.length
        )
          fail('The menu preview takes a single prop and no events')
        else {
          const written = expression(preview.written, span)
          const value = conform(lowerExpression(written, context), declared.type, written, context)
          const title = lowerExpression(expression(menu.written, span), context)
          view.menu = {
            title,
            open,
            width,
            height,
            preview: {
              kind: 'instance',
              component: shown.name,
              handlers: [],
              props: [{ name: prop, value }],
              span,
            },
            action: [{ kind: 'call', function: 'mvDispatch', arguments: [], span }],
          }
        }
      }
      const touch = view.events.find((e) => e.name === 'touch')
      if (
        touch &&
        setup?.preparation &&
        touch.action[0]?.kind === 'call' &&
        touch.action[0].function === setup.preparation.handler
      ) {
        const { threshold, delay } = setup.preparation
        view.preparation = { route: place, start: touch.action, threshold, delay }
        view.events = view.events.filter((e) => e !== touch)
      }
      view.events.push({
        name: 'tap',
        action: [{ kind: 'call', function: opens.name, shared: true, arguments: [place], span }],
        span,
      })
      return [view]
    }
    const button = element({ ...node, tag: 'Button', props: kept })
    button.events.push({
      name: 'click',
      action: [{ kind: 'call', function: opens.name, shared: true, arguments: [place], span }],
      span,
    })
    return [button]
  }

  /** A tag that the script imported a component under is that component, and no element. */
  const tagged = (node: TemplateElement): Node[] => {
    if (node.tag === 'RouterView' || node.tag === 'router-view') return routed(node)
    if (nativeScript && (node.tag === 'RouterTabs' || node.tag === 'router-tabs')) {
      if (!router?.read || 'problem' in router.read) return routed(node)
      // A page that failed lowering already has its own diagnostics. A partial
      // tab tree would report one misleading missing child for every frame.
      if (router.read.routes.some((route) => !imported.get(route.component))) return []
      if (!router.read.native) {
        context.diagnostics.push({
          code: 'unsupported-router',
          message: 'RouterTabs needs createRouter from vue-router-ns',
          span: node.span,
        })
        return []
      }
      if (node.props.some((p) => p.kind === 'model' && p.name !== 'selected')) {
        context.diagnostics.push({
          code: 'unsupported-router',
          message: 'Use v-model:selected with RouterTabs',
          span: node.span,
        })
        return []
      }
      return [element({ ...node, tag: 'RouterTabs' })]
    }
    if (nativeScript && (node.tag === 'RouterTab' || node.tag === 'router-tab')) {
      const child = node.children[0]
      if (
        node.children.length !== 1 ||
        child?.kind !== 'element' ||
        !['RouterView', 'router-view'].includes(child.tag)
      ) {
        context.diagnostics.push({
          code: 'unsupported-router',
          message: 'Each RouterTab holds one RouterView',
          span: node.span,
        })
        return []
      }
      return [element({ ...node, tag: 'RouterTab' })]
    }
    if (nativeScript && node.tag === 'Frame') return framed(node)
    if (nativeScript && node.tag === 'ListView') return listed(node)
    if (node.tag === 'RouterLink' || node.tag === 'router-link') return linked(node)
    const name = componentNamed(node.tag, outline)
    if (name === undefined || !imported.has(name)) return [element(node)]
    const shown = imported.get(name)
    return shown ? [instance(node, shown)] : []
  }

  const pageScrolls = (context.bindings as ComponentBindings).pageScrolls
  const historyBinding = (node: TemplateElement) => {
    const bindings = context.bindings as ComponentBindings
    if (!nativeScript || node.tag !== 'Button' || !bindings.historyActions.size) return
    const hooks = node.props.filter(
      (p): p is WrittenProp =>
        p.kind === 'event' && ['tap', 'longPress'].includes(camelize(p.name)),
    )
    const handler = (name: string) => {
      const prop = hooks.find((p) => camelize(p.name) === name)
      if (!prop) return
      const block = scope.handler(embedded(prop.written, prop.span))
      const first = block?.statements[0]
      return first && block!.statements.length === 1 && ts.isExpressionStatement(first)
        ? first.expression
        : undefined
    }
    const tap = handler('tap'),
      long = handler('longPress')
    const action = long ?? tap
    if (
      !tap ||
      !action ||
      !ts.isIdentifier(action) ||
      repeated.includes(action.text) ||
      hooks.length !== (long ? 2 : 1)
    )
      return
    const menu = bindings.historyActions.get(action.text)
    const config = menu && bindings.historyMenus.get(menu)
    if (!config || !menu || repeated.includes(menu)) return
    if (long) {
      if (
        !shape(tap, '!$menu.active.value && $router.back()', new Map([['$menu', menu]])) ||
        !ts.isBinaryExpression(tap) ||
        !ts.isCallExpression(tap.right) ||
        !ts.isPropertyAccessExpression(tap.right.expression) ||
        !context.stores?.isRouter(tap.right.expression.expression)
      )
        return
    }
    return { hooks, history: { ...config, hold: !!long } }
  }
  const scrollBinding = (node: TemplateElement) => {
    if (!pageScrolls.size || node.tag !== 'ScrollView') return
    const hooks = node.props.filter(
      (prop): prop is WrittenProp =>
        prop.kind === 'event' &&
        ['loaded', 'layoutChanged', 'scroll'].includes(camelize(prop.name)),
    )
    if (hooks.length !== 3 || new Set(hooks.map((p) => camelize(p.name))).size !== 3) return
    for (const [name, saved] of pageScrolls) {
      if (saved.bound || repeated.includes(name)) continue
      const matches = hooks.every((prop) => {
        const block = scope.handler(embedded(prop.written, prop.span))
        const statement = block?.statements[0]
        if (!statement || block!.statements.length !== 1 || !ts.isExpressionStatement(statement))
          return false
        const ref = statement.expression
        return (
          ts.isPropertyAccessExpression(ref) &&
          ts.isIdentifier(ref.expression) &&
          ref.expression.text === name &&
          ref.name.text === (prop.name === 'scroll' ? saved.scroll : saved.layout)
        )
      })
      if (matches) {
        saved.bound = true
        return { key: saved.key, hooks }
      }
    }
  }
  const element = (node: TemplateElement): Element => {
    const attributes: Attribute[] = []
    const events: Event[] = []
    for (const { span } of node.slots ?? []) {
      context.diagnostics.push({
        code: 'unsupported-slot',
        message: `A <template #name> fills a slot of the component that holds it, and <${node.tag}> is no component`,
        span,
      })
    }
    if (node.scope) {
      context.diagnostics.push({
        code: 'unsupported-slot',
        message: `v-slot takes what a slot of a component hands, and <${node.tag}> is no component`,
        span: node.span,
      })
    }
    if (node.caption) {
      const caption = node.caption
      recover(context.diagnostics, () => {
        const parts = caption.map((part) =>
          typeof part === 'string'
            ? ir.text(part)
            : lowerExpression(expression(part, node.span), context),
        )
        attributes.push({ name: 'text', value: ir.interpolate(parts), span: node.span })
      })
    }
    const savedScroll = scrollBinding(node)
    const history = historyBinding(node)
    let model: Model | undefined
    for (const prop of node.props) {
      if (
        prop.kind === 'event' &&
        (savedScroll?.hooks.includes(prop) || history?.hooks.includes(prop))
      )
        continue
      const { span } = prop
      const name = camelize(prop.name)
      recover(context.diagnostics, () => {
        if (prop.kind === 'static') {
          attributes.push({ name, value: ir.text(prop.value), span })
        } else if (prop.kind === 'bound') {
          const written = expression(prop.written, span)
          if (name === 'class') {
            attributes.push({ name, value: lowerClasses(written, context), span })
          } else if (name === 'style' && ts.isObjectLiteralExpression(written)) {
            for (const entry of written.properties) {
              if (
                !ts.isPropertyAssignment(entry) ||
                !(ts.isIdentifier(entry.name) || ts.isStringLiteralLike(entry.name))
              ) {
                throw refuse(
                  context,
                  entry,
                  'unsupported-style',
                  'Name each style of the object, as in { color: done ? "gray" : "black" }',
                )
              }
              const value = lowerExpression(entry.initializer, context)
              attributes.push({ name: camelize(entry.name.text), value, span })
            }
          } else {
            const value = lowerExpression(written, context)
            attributes.push({ name, value, span })
            // A catalog record may already name the subject of its photo. Keep
            // explicit labels (including decorative images) authoritative.
            if (
              nativeScript &&
              node.tag === 'Image' &&
              name === 'src' &&
              ts.isPropertyAccessExpression(written) &&
              value.kind === 'member' &&
              value.name === 'image' &&
              value.of.type.kind === 'object' &&
              !node.props.some((p) =>
                ['alt', 'accessibilityLabel', 'accessibilityHidden', 'accessible'].includes(
                  camelize(p.name),
                ),
              )
            ) {
              const type = context.checker.getNonNullableType(
                context.checker.getTypeAtLocation(written.expression),
              )
              const field = type.getProperty('title')
              if (
                field &&
                context.checker.getTypeOfSymbolAtLocation(field, written).flags &
                  ts.TypeFlags.StringLike
              )
                attributes.push({
                  name: 'alt',
                  value: { kind: 'member', of: value.of, name: 'title', type: { kind: 'string' } },
                  span,
                })
            }
          }
        } else if (prop.kind === 'model') {
          model = { place: undefined, span }
          if (
            prop.name !== 'modelValue' &&
            !(node.tag === 'TabView' && name === 'selectedIndex') &&
            !(node.tag === 'RouterTabs' && name === 'selected')
          ) {
            throw new Refusal({
              code: 'unsupported-directive',
              message: `v-model:${prop.name} is for a component, and ${node.tag} takes v-model`,
              span,
            })
          }
          model.place = lowerPlace(expression(prop.written, span), context)
        } else {
          if (SENDING.has(node.tag)) {
            const parameters = eventParameters(node.tag, name).map((name) => ({
              name,
              type: { kind: 'string' } as const,
            }))
            const callback = answered(prop, { name, parameters, span }, { name: node.tag })
            events.push({ name, parameters: callback.parameters, action: callback.body, span })
          } else events.push({ name, action: handler(prop), span })
        }
      })
    }
    if (nativeScript && node.tag === 'Image' && !attributes.some((a) => a.name === 'assets')) {
      const src = attributes.find((a) => a.name === 'src')
      const paths = src && context.stores?.catalogImages(src.value)
      if (paths && src)
        attributes.push({
          name: 'assets',
          span: src.span,
          value: {
            kind: 'array',
            elements: paths.map(ir.text),
            type: { kind: 'array', element: { kind: 'string' } },
          },
        })
    }
    return {
      kind: 'element',
      tag: node.tag,
      ...(history && { history: history.history }),
      ...(savedScroll && { pageScroll: savedScroll.key }),
      attributes,
      events,
      model,
      children: nodes(node.children),
      span: node.span,
    }
  }

  const when = ([branch, ...rest]: TemplateBranch[]): Node[] => {
    if (!branch) return []
    const then = nodes(branch.body)
    if (!branch.condition) return then
    const otherwise = recover(context.diagnostics, () => when(rest)) ?? []
    const condition = lowerCondition(expression(branch.condition, branch.span), context)
    return [{ kind: 'when', condition, then, else: otherwise, span: branch.span }]
  }

  /** `v-for="n in count"` goes over the whole numbers from 1 to the count. */
  const over = (source: ir.Expression, node: ts.Node): [ir.Expression, ir.Type] => {
    const { type } = source
    if (type.kind === 'array') return [source, type.element]
    if (!ir.isNumeric(type)) {
      throw refuse(context, node, 'unsupported-loop', 'v-for needs an array or a number for now')
    }
    return [{ kind: 'sequence', count: source, type: { kind: 'array', element: type } }, type]
  }

  /**
   * `v-for="(value, key) in record"` goes over the keys, in order, and the value of each is a
   * read of the record at its key.
   */
  const entries = (node: TemplateLoop, loop: Loop, source: ir.Expression): Each => {
    if (source.type.kind !== 'map') throw unreadable(node.span)
    if (!isRead(source)) {
      throw refuse(
        context,
        loop.source,
        'unsupported-loop',
        'v-for over a record reads a state, a computed value or a prop, for now',
      )
    }
    const keyName = loop.index?.text ?? `${loop.item.text}Key`
    const key: ir.LocalReference = { kind: 'local', name: keyName, type: { kind: 'string' } }
    if (loop.index) declareLocal(context, loop.index, key.type)
    const value: ir.Unwrap = {
      kind: 'unwrap',
      value: {
        kind: 'lookup',
        of: source,
        key,
        type: { kind: 'optional', of: source.type.value },
      },
      type: source.type.value,
    }
    const symbol = context.checker.getSymbolAtLocation(loop.item)
    if (symbol) (context.aliases ??= new Map()).set(symbol, value)
    const names = [keyName, loop.item.text]
    repeated.push(...names)
    const children = nodes(node.body)
    repeated.length -= names.length
    return {
      kind: 'each',
      items: {
        kind: 'recordPart',
        part: 'keys',
        of: source,
        type: { kind: 'array', element: { kind: 'string' } },
      },
      item: keyName,
      index: undefined,
      key: node.key && lowerExpression(expression(node.key, node.span), context),
      children,
      span: node.span,
    }
  }

  const each = (node: TemplateLoop): Each => {
    const loop = scope.loop(embedded(node.source, node.span))
    if (!loop) throw unreadable(node.span)
    const source = lowerExpression(loop.source, context)
    if (source.type.kind === 'map') return entries(node, loop, source)
    const [items, element] = over(source, loop.source)
    const item = declareLocal(context, loop.item, element)
    const index = loop.index && declareLocal(context, loop.index, { kind: 'integer' })
    const names = index ? [item.name, index.name] : [item.name]
    repeated.push(...names)
    const children = nodes(node.body)
    repeated.length -= names.length
    return {
      kind: 'each',
      items,
      item: item.name,
      index: index?.name,
      key: node.key && lowerExpression(expression(node.key, node.span), context),
      children,
      span: node.span,
    }
  }

  const nodes = (templates: TemplateNode[]): Node[] =>
    templates.flatMap(
      (node) =>
        recover(context.diagnostics, () => {
          if (node.kind === 'element') return tagged(node)
          if (node.kind === 'slot') return [outlet(node)]
          return node.kind === 'condition' ? when(node.branches) : [each(node)]
        }) ?? [],
    )

  const root = nodes([template])[0]
  for (const saved of pageScrolls.values())
    if (!saved.bound)
      context.diagnostics.push({
        code: 'unsupported-route',
        message:
          'Connect loaded, layoutChanged and scroll from one page scroll helper to a vertical ScrollView',
        span: saved.span,
      })
  return root
}

const INTEGER: ir.Type = { kind: 'integer' }

/** What keeps a row of a ListView: the item, when it is a string or a number, or its id. */
function rowKey(item: ir.LocalReference, context: Context): ir.Expression | undefined {
  const { type } = item
  if (type.kind === 'string' || ir.isNumeric(type)) return item
  const model = type.kind === 'object' ? context.models.named(type.name) : undefined
  const id = model?.fields.find(({ name }) => name === 'id')
  const kept = id && (id.type.kind === 'string' || ir.isNumeric(id.type))
  return kept ? { kind: 'member', of: item, name: 'id', type: id.type } : undefined
}

/** A value that reading again gives again: a state, a computed value, a prop or a field of one. */
function isRead(node: ir.Expression): boolean {
  if (node.kind === 'member') return isRead(node.of)
  return (
    node.kind === 'state' ||
    node.kind === 'computed' ||
    node.kind === 'prop' ||
    node.kind === 'local'
  )
}

/** How a template gives a model: `v-model` for `modelValue`, and `v-model:name` for another. */
function modelDirective(name: string): string {
  return name === 'modelValue' ? 'v-model' : `v-model:${name}`
}

/**
 * Whether a node always shows something, which Vue asks of what a slot is given before it shows
 * that instead of the fallback: an element or a component does, and so does a condition that does
 * in every branch. A repetition may have nothing to repeat, and a slot may be given nothing.
 */
function alwaysShows(node: TemplateNode): boolean {
  switch (node.kind) {
    case 'element':
      return true
    case 'condition':
      return (
        node.isShow === true ||
        (node.branches.at(-1)?.condition === undefined &&
          node.branches.every(({ body }) => body.some(alwaysShows)))
      )
    case 'loop':
    case 'slot':
      return false
  }
}

/** The slots that a template shows, in the order they are first written. */
/**
 * The values each scoped slot hands, typed as its `<slot>`s hand them. Every `<slot>` of a name
 * hands the same values, as what it is given takes them once.
 */
export function slotParameters(
  slots: ir.SlotDeclaration[],
  root: Node,
  diagnostics: ir.Diagnostic[],
): ir.SlotDeclaration[] {
  const handed = new Map<string, ir.Parameter[]>()
  const walk = (node: Node): void => {
    switch (node.kind) {
      case 'slot': {
        const values = (node.arguments ?? []).map(({ name, value }) => ({ name, type: value.type }))
        const first = handed.get(node.name)
        if (!first) handed.set(node.name, values)
        else if (
          first.length !== values.length ||
          first.some(
            ({ name, type }) =>
              !values.some((value) => value.name === name && ir.sameType(value.type, type)),
          )
        ) {
          diagnostics.push({
            code: 'unsupported-slot',
            message: `Every ${node.name === ir.DEFAULT_SLOT ? '<slot>' : `<slot name="${node.name}">`} hands the same values, of the same types`,
            span: node.span,
          })
        }
        node.fallback.forEach(walk)
        break
      }
      case 'element':
        node.children.forEach(walk)
        break
      case 'instance':
        for (const content of node.slots ?? []) content.children.forEach(walk)
        break
      case 'when':
        node.then.forEach(walk)
        node.else.forEach(walk)
        break
      case 'each':
        node.children.forEach(walk)
        break
    }
  }
  walk(root)
  return slots.map((slot) => {
    const parameters = handed.get(slot.name)
    return parameters?.length ? { ...slot, parameters } : slot
  })
}

export function slotsOf(template: TemplateNode): ir.SlotDeclaration[] {
  const found: ir.SlotDeclaration[] = []
  const walk = (node: TemplateNode): void => {
    switch (node.kind) {
      case 'slot': {
        const known = found.find(({ name }) => name === node.name)
        const fallback = node.fallback.length > 0
        if (known) known.fallback ||= fallback
        else found.push({ name: node.name, fallback, span: node.span })
        node.fallback.forEach(walk)
        break
      }
      case 'element':
        node.children.forEach(walk)
        for (const content of node.slots ?? []) content.body.forEach(walk)
        break
      case 'condition':
        for (const branch of node.branches) branch.body.forEach(walk)
        break
      case 'loop':
        node.body.forEach(walk)
        break
    }
  }
  walk(template)
  return found
}

function mentions(node: ts.Node, symbol: ts.Symbol, checker: ts.TypeChecker): boolean {
  if (ts.isIdentifier(node) && checker.getSymbolAtLocation(node) === symbol) return true
  return ts.forEachChild(node, (child) => mentions(child, symbol, checker)) ?? false
}
