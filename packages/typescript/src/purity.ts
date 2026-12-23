import * as ir from '@getcortexlabs/mavis-compiler-ir'

type Doing = 'starts an HTTP request' | 'changes state' | 'raises an event' | 'reads a mutable ref'

/**
 * A computed value, what a view shows and the function given to an array method are read as
 * often as a target sees fit, so nothing they call can change state or raise an event. Vue asks
 * the same of a computed value and of a template. A function that compares elements to sort them
 * is called as often as the sort needs, which differs between targets.
 */
export function changingReads(
  component: ir.Component,
  untracked?: ReadonlySet<string>,
): ir.Diagnostic[] {
  const changing = changingFunctions(component, untracked)
  const found = new Map<string, ir.Diagnostic>()
  const check = (read: ir.Expression, span: ir.Span) =>
    ir.visitExpression(read, span, {
      expression(node) {
        if (node.kind === 'state' && untracked?.has(node.name)) {
          found.set(`${span.start.line}:${span.start.column} ${node.name}`, {
            code: 'unsupported-ref',
            message:
              'Read a mutable ref in an event handler or an effect. Use state to show a changing value.',
            span,
          })
        }
        const doing = node.kind === 'invoke' ? changing.get(node.function) : undefined
        if (node.kind !== 'invoke' || !doing) return
        const { line, column } = span.start
        found.set(`${line}:${column} ${node.function}`, {
          code: doing === 'reads a mutable ref' ? 'unsupported-ref' : 'unsupported-call',
          message: `${node.function} ${doing}, so it cannot be called where a value is only read`,
          span,
        })
      },
    })

  for (const computed of component.computed) {
    check(computed.value, computed.span)
    for (const dependency of computed.dependencies ?? []) check(dependency, computed.span)
  }
  for (const watcher of component.watchers) {
    for (const { source } of watcher.sources) check(source, watcher.span)
  }
  ir.visit(component, {
    view(node) {
      for (const read of shown(node)) check(read, node.span)
    },
    statement(node) {
      if (node.kind === 'sort' && node.compare) check(node.compare.body, node.span)
    },
    expression(node, span) {
      if (node.kind === 'traverse' || node.kind === 'fold' || node.kind === 'find') {
        check(node.body, span)
      }
      if (node.kind === 'sorted' && node.compare) check(node.compare.body, span)
    },
  })
  return [...found.values()]
}

function shown(node: ir.View): ir.Expression[] {
  const styled = 'style' in node ? (node.style.when ?? []).map((c) => c.condition) : []
  const described = 'style' in node ? ir.accessed(node.access) : []
  return [...styled, ...described, ...read(node)]
}

function read(node: ir.View): ir.Expression[] {
  switch (node.kind) {
    case 'text':
      return [node.content]
    case 'vector':
      return ir.drawnValues(node)
    case 'deck':
      return [node.shown]
    case 'cover':
      return [node.open]
    case 'pressable':
      return node.disabled ? [node.disabled] : []
    case 'button':
      return node.disabled ? [node.label, node.disabled] : [node.label]
    case 'input':
      return [
        node.hint,
        ...(node.focused ? [node.focused] : []),
        ...(node.error ? [node.error] : []),
        ir.controlRead(node.text),
      ]
    case 'picture':
      return node.source.kind !== 'asset' ? [node.alt, node.source.value] : [node.alt]
    case 'datePicker':
      return [node.label, ir.controlRead(node.value)]
    case 'slider':
      return [ir.controlRead(node.value), node.min, node.max, ...(node.step ? [node.step] : [])]
    case 'menu':
      return [node.label, node.actions.names]
    case 'web':
    case 'video':
      return [node.source]
    case 'map':
      return [
        node.latitude,
        node.longitude,
        ...(node.zoom ? [node.zoom] : []),
        ...(node.title ? [node.title] : []),
      ]
    case 'tabs':
      return [
        ...(node.selection ? [ir.controlRead(node.selection)] : []),
        ...node.items.map((tab) => tab.title),
      ]
    case 'picker':
      return [ir.controlRead(node.selection), node.label, node.options]
    case 'progress':
      return [node.label]
    case 'section':
      return [node.title]
    case 'list':
      return [
        ...(node.scrollTo ? [node.scrollTo] : []),
        ...(node.scrollTrigger ? [node.scrollTrigger] : []),
        ...(node.reorder ? [node.reorder] : []),
      ]
    case 'listItem':
      return node.actions ? [node.actions.names] : []
    case 'form':
      return []
    case 'slot':
      return (node.arguments ?? []).map(({ value }) => value)
    case 'instance':
      return [
        ...node.props.map(({ value }) => value),
        ...(node.bound ?? []).map(({ place }) => place),
      ]
    case 'when':
      return [node.condition]
    case 'each':
      return node.key ? [node.items, node.key] : [node.items]
    case 'screen':
      return [
        ...(node.requests ?? []).flatMap((r) => [
          r.url,
          ...(r.query ? [r.query] : []),
          ...(r.trigger ? [r.trigger] : []),
          ...(r.body ? [r.body] : []),
          ...(r.response ? [ir.controlRead(r.response)] : []),
        ]),
        ...(node.sockets ?? []).flatMap((s) => [
          s.url,
          ...(s.headers ? [s.headers] : []),
          ...(s.send ? [s.send] : []),
          ...(s.trigger ? [s.trigger] : []),
        ]),
        ...(node.search ? [node.search.hint, ir.controlRead(node.search.text)] : []),
        ...(node.bar ? [node.bar.title] : []),
        ...(node.presentations ?? []).flatMap((p) => [
          ir.controlRead(p.open),
          ...(p.kind === 'alert' ? [p.title, p.message, p.confirmText, p.cancelText] : []),
        ]),
        ...ir.barConditions(node).map(({ condition }) => condition),
        ...ir
          .barItems(node)
          .flatMap(({ label, disabled }) => [
            ...(label ? [label] : []),
            ...(disabled ? [disabled] : []),
          ]),
      ]
    case 'navigation':
      return node.destination ? [ir.controlRead(node.destination.path)] : []
    case 'stack':
    case 'layers':
    case 'scroll':
    case 'image':
      return []
    case 'toggle':
      return node.on.kind === 'binding' ? [node.on.value] : []
  }
}

/**
 * The functions that do more than work a value out, with what each does: change something other
 * than its own variables, raise an event, or call a function that does either.
 */
function changingFunctions(
  component: ir.Component,
  untracked?: ReadonlySet<string>,
): Map<string, Doing> {
  const changing = new Map<string, Doing>()
  const calls = new Map<string, Set<string>>()
  for (const { name, body } of component.functions) {
    const called = new Set<string>()
    ir.visitStatements(body, {
      statement(node) {
        if (node.kind === 'call') called.add(node.function)
        if (node.kind === 'http') changing.set(name, 'starts an HTTP request')
        if (node.kind === 'emit') changing.set(name, changing.get(name) ?? 'raises an event')
        const changes =
          node.kind === 'assign' ||
          node.kind === 'append' ||
          node.kind === 'remove' ||
          node.kind === 'sort' ||
          node.kind === 'put' ||
          node.kind === 'delete'
        if (changes && node.target.kind !== 'local') changing.set(name, 'changes state')
        if (node.kind === 'motion' || node.kind === 'animate' || node.kind === 'still')
          changing.set(name, 'changes state')
      },
      expression(node) {
        if (node.kind === 'state' && untracked?.has(node.name))
          changing.set(name, 'reads a mutable ref')
        if (node.kind === 'invoke') called.add(node.function)
      },
    })
    calls.set(name, called)
  }
  for (let grew = true; grew;) {
    grew = false
    for (const [name, called] of calls) {
      if (changing.has(name)) continue
      const doing = [...called].flatMap((other) => changing.get(other) ?? [])[0]
      if (!doing) continue
      changing.set(name, doing)
      grew = true
    }
  }
  return changing
}
