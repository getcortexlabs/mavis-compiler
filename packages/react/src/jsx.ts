import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Imported, Shown } from '@getcortexlabs/mavis-compiler-frontend'
import {
  conform,
  declareLocal,
  inlineFunction,
  lowerBody,
  lowerClasses,
  lowerCondition,
  lowerExpression,
  refuse,
  soleResult,
  type Context,
  namedFunction,
} from '@getcortexlabs/mavis-compiler-typescript'
import {
  acceptsTextChildren,
  eventParameters,
  type Attribute,
  type Element,
  type Given,
  type Node,
} from '@getcortexlabs/mavis-compiler-ui'
import { decodeHTML } from 'entities'
import ts from 'typescript'
import { routerNavigation } from '@getcortexlabs/mavis-compiler-frontend'
import { ROUTER_MODULES } from './router.js'
import { NAVIGATION_MODULES, stackOf, stackRoutes } from './navigation.js'
import { isProvider } from './context.js'
import { UI, imported, type ReactBindings } from './bindings.js'
import {
  covers,
  nativeElement,
  returned,
  rootWithModals,
  type JsxReader,
} from './native/elements.js'
import { animatedTag } from './native/animated.js'
import { iconElement, isIcon } from './native/icons.js'
import { svgElement, svgTag } from './native/svg.js'
import { NATIVE_MODULES } from './native/project.js'
import { selected, unwrapped } from './native/static.js'
import { readStyle } from './native/styles.js'
import { tabsElement, tabsOf } from './native/tabs.js'

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement
const propName = (p: ts.JsxAttribute) => p.name.getText()
function attribute(name: string, value: ir.Expression, span: ir.Span): Attribute {
  if (
    value.kind === 'literal' &&
    ((name === 'textWrap' && typeof value.value === 'boolean') ||
      (['col', 'row', 'colSpan', 'rowSpan', 'radius', 'spacing'].includes(name) &&
        typeof value.value === 'number'))
  )
    value = ir.text(String(value.value))
  return { name: name === 'className' ? 'class' : name, value, span }
}
const jsxText = (s: string) =>
  decodeHTML(
    s
      .split(/\r\n|\n|\r/)
      .map((line, i, lines) => {
        let value = line.replace(/\t/g, ' ')
        if (i) value = value.trimStart()
        if (i !== lines.length - 1) value = value.trimEnd()
        return value
      })
      .filter((s) => s.length)
      .join(' '),
  )

/** What the style that a component is given says of where it stands and how large it is. */
const AROUND =
  /^((pinM|m)argin(Top|Right|Bottom|Left)|pinned|pin(Top|Right|Bottom|Left)|zIndex|grows|whole|width|height|minWidth|minHeight|alignSelf|opacity)$/

export function render(
  expression: ts.Expression,
  imports: Imported,
  bindings: ReactBindings,
  c: Context,
  slots: ir.SlotDeclaration[] = [],
  declare?: (state: ir.State) => void,
): Node {
  const fail = (node: ts.Node, message: string, code = 'unsupported-jsx'): never => {
    throw refuse(c, node, code, message)
  }
  const attrValue = (p: ts.JsxAttribute): ts.Expression | undefined => {
    if (!p.initializer) return undefined
    if (ts.isStringLiteral(p.initializer)) return p.initializer
    if (ts.isJsxExpression(p.initializer) && p.initializer.expression)
      return p.initializer.expression
    return fail(p, 'Give this prop a literal or an expression in braces')
  }
  function value(p: ts.JsxAttribute): ir.Expression {
    const v = attrValue(p)
    if (!v) return { kind: 'literal', value: true, type: { kind: 'boolean' } }
    if (ts.isStringLiteral(p.initializer!)) return ir.text(decodeHTML(p.initializer!.text))
    if (propName(p) === 'className') return lowerClasses(v, c)
    return lowerExpression(v, c)
  }
  function action(
    node: ts.Expression,
    params: ir.Parameter[],
  ): Pick<ir.Handler, 'parameters' | 'body'> {
    const span = c.span(node),
      fn = inlineFunction(node)
    if (fn) {
      const parameters = fn.parameters.map((p, i) => {
        const arg = params[i]
        if (
          !arg ||
          !ts.isIdentifier(p.name) ||
          p.dotDotDotToken ||
          p.initializer ||
          p.questionToken
        )
          return fail(p, 'A callback names each native event value once', 'unsupported-handler')
        return declareLocal(c, p.name, arg.type).name
      })
      return { parameters, body: lowerBody(fn.body, c) }
    }
    const setter = bindings.lookup(bindings.setters, node)
    const helper = bindings.function(node) ?? namedFunction(node, c),
      emit = bindings.event(node)
    const signature = helper ?? emit
    if (!setter && !signature)
      return fail(
        node,
        'Use an inline handler, a state setter or a component callback',
        'unsupported-handler',
      )
    const expected = setter ? [{ name: 'newValue', type: setter.type }] : signature!.parameters
    const args = expected.map((p, i): ir.Expression => {
      const given = params[i]
      if (!given)
        return fail(
          node,
          'The handler expects more values than this event provides',
          'unsupported-handler',
        )
      return conform({ kind: 'local', name: p.name, type: given.type }, p.type, node, c)
    })
    const result: ir.Statement = setter
      ? { kind: 'assign', target: { ...setter }, operator: '=', value: args[0]!, span }
      : helper
        ? {
            kind: 'call',
            function: helper.name,
            ...('shared' in helper && helper.shared === true ? { shared: true as const } : {}),
            arguments: args,
            span,
          }
        : { kind: 'emit', event: emit!.name, arguments: args, span }
    return { parameters: expected.map((p) => p.name), body: [result] }
  }
  function children(list: readonly ts.JsxChild[]): Node[] {
    return list.flatMap((child) => {
      if (ts.isJsxText(child))
        return jsxText(child.text).trim() ? fail(child, 'Put text inside Text or Button') : []
      if (ts.isJsxExpression(child)) return child.expression ? nodes(child.expression) : []
      return nodes(child)
    })
  }
  function captions(list: readonly ts.JsxChild[]): ir.Expression[] {
    return list.flatMap((child) => {
      if (ts.isJsxText(child)) return [ir.text(jsxText(child.text))]
      if (!ts.isJsxExpression(child))
        return fail(child, 'Text and Button take text children or interpolated values')
      const e = child.expression
      if (!e || e.kind === ts.SyntaxKind.NullKeyword) return []
      const read = lowerExpression(e, c)
      if (read.type.kind === 'boolean') return []
      if (read.type.kind === 'object' || read.type.kind === 'array')
        return fail(e, 'A text child must be a string or a number')
      return [read]
    })
  }
  function instance(
    tag: Tag,
    props: ts.JsxAttribute[],
    kids: readonly ts.JsxChild[],
    shown: Shown,
  ): Node {
    const span = c.span(tag),
      args: ir.Argument[] = [],
      handlers: ir.Handler[] = [],
      attributes: Attribute[] = []
    const slots: Given[] = []
    const around: ts.Expression[] = []
    const declared = new Set((shown.slots ?? []).map((slot) => slot.name))
    const between = children(kids)
    const told = (prop: string) => {
      if (shown.props.some((each) => each.name === `${prop}Given` && each.type.kind === 'boolean'))
        args.push({
          name: `${prop}Given`,
          value: { kind: 'literal', value: true, type: { kind: 'boolean' } },
        })
    }
    if (between.length) {
      if (!declared.has(ir.DEFAULT_SLOT))
        return fail(
          tag,
          `${shown.name} takes no children: a component shows what is put between its tags where it reads its children prop`,
          'unexpected-children',
        )
      slots.push({ slot: ir.DEFAULT_SLOT, children: between, span })
      told('children')
    }
    for (const p of props) {
      const name = propName(p),
        decl = shown.props.find((x) => x.name === name)
      if (shown.boxes?.includes(name)) {
        const v = attrValue(p)
        if (!v) return fail(p, `${name} takes a style, as ${name}={styles.card}`)
        around.push(v)
        continue
      }
      if (name !== ir.DEFAULT_SLOT && declared.has(name)) {
        const v = attrValue(p)
        if (!v) return fail(p, `${name} takes views, as ${name}={<Text>…</Text>}`)
        slots.push({ slot: name, children: nodes(v), span: c.span(p) })
        told(name)
        continue
      }
      const event = shown.events.find(
        (x) => 'on' + x.name[0]!.toUpperCase() + x.name.slice(1) === name,
      )
      if (decl) {
        args.push({ name, value: conform(value(p), decl.type, p, c) })
        continue
      }
      if (event) {
        const v = attrValue(p)
        if (!v) return fail(p, 'An event needs a callback')
        handlers.push({ event: event.name, ...action(v, event.parameters) })
        continue
      }
      attributes.push({ name, value: value(p), span: c.span(p) })
    }
    const held: Node = {
      kind: 'instance',
      shown: { kind: 'instance', component: shown.name, props: args, handlers, span },
      attributes,
      ...(slots.length > 0 && { slots }),
      span,
    }
    if (around.length === 0) return held
    const box = readStyle(around, c, tag)
    for (const { name, written, span: at } of box) {
      if (!AROUND.test(name))
        c.diagnostics.push({
          code: 'unsupported-style',
          message: `${written ?? name} is set in ${shown.name} for now: the style that a component is given moves it and sizes it, with margins, a width and a height, flex, alignSelf, position and opacity`,
          span: at,
        })
    }
    return {
      kind: 'element',
      flexes: true,
      tag: 'box',
      written: shown.name,
      attributes: box.filter(({ name }) => AROUND.test(name)),
      events: [],
      model: undefined,
      children: [held],
      span,
    }
  }
  /** What a control shows and what it does with each edit, as a setter or a callback says. */
  function model(v: ts.JsxAttribute, change: ts.JsxAttribute): Element['model'] {
    const handler = attrValue(change)
    if (!handler) return fail(change, `${propName(change)} needs a function`)
    const read = value(v)
    const setter = bindings.lookup(bindings.setters, handler)
    if (setter && read.kind === 'state' && setter.name === read.name)
      return { place: read, span: c.span(v) }
    const changed = action(handler, [{ name: 'newValue', type: read.type }])
    return {
      place: {
        kind: 'binding',
        value: read,
        parameter: changed.parameters[0] ?? '_unused',
        body: changed.body,
      },
      span: c.span(change),
    }
  }
  /** What an element of a library of React Native reads the rest of its JSX with. */
  const reader = (): JsxReader => ({
    context: c,
    bindings,
    fail,
    given: attrValue,
    value,
    action,
    model,
    children,
    captions,
    nodes,
  })
  function tag(
    node: Tag,
    kids: readonly ts.JsxChild[],
    takeKey?: (key: ir.Expression) => void,
  ): Node[] {
    const props: ts.JsxAttribute[] = []
    const drawn = bindings.isNative ? svgTag(node.tagName, c.checker) : undefined
    const isShape = drawn !== undefined && drawn !== 'Svg'
    for (const p of node.attributes.properties) {
      if (isShape) continue
      if (!ts.isJsxAttribute(p)) return fail(p, 'Write JSX props individually')
      if (propName(p) === 'key') {
        if (!takeKey) return fail(p, 'A key is supported on the outer element returned by a list')
        const key = value(p)
        if (key.type.kind !== 'string' && !ir.isNumeric(key.type))
          return fail(p, 'A list key needs to be a string or number')
        takeKey(key)
      } else props.push(p)
    }
    if (drawn) return svgElement(drawn, node, props, kids, reader())
    const origin = imported(node.tagName, c.checker)
    if (origin?.from === 'react' && origin.name === 'Fragment') {
      if (props.length) return fail(props[0]!, 'Fragment only takes a list key')
      return children(kids)
    }
    if (isProvider(node.tagName, c.checker)) {
      if (props.length) return fail(props[0]!, 'A provider takes only what it shows')
      return children(kids)
    }
    if (origin && NAVIGATION_MODULES.has(origin.from) && origin.name === 'NavigationContainer') {
      if (props.length) return fail(props[0]!, 'A NavigationContainer takes only what it shows')
      return children(kids)
    }
    const stack =
      ts.isPropertyAccessExpression(node.tagName) && node.tagName.name.text === 'Navigator'
        ? stackOf(node.tagName.expression, c.checker)
        : undefined
    const tabbed =
      bindings.isNative &&
      ts.isPropertyAccessExpression(node.tagName) &&
      node.tagName.name.text === 'Navigator'
        ? tabsOf(node.tagName.expression, c.checker)
        : undefined
    if (tabbed) {
      const element = ts.isJsxOpeningElement(node) ? node.parent : undefined
      if (!element || !declare)
        return fail(
          node.tagName,
          'The Navigator of tabs holds its Screens',
          'unsupported-navigation',
        )
      return tabsElement(element, tabbed, {
        context: c,
        nodes,
        shown(component) {
          const shown = imports.get(component.text)
          if (!shown)
            return fail(
              component,
              `${component.text} is a component of the app`,
              'unsupported-navigation',
            )
          const at = c.span(component)
          return {
            kind: 'instance',
            shown: { kind: 'instance', component: shown.name, props: [], handlers: [], span: at },
            attributes: [],
            span: at,
          }
        },
        state(name, initial, at) {
          const type = { kind: 'string' as const }
          declare({ name, type, initial: ir.text(initial), span: at })
          return { kind: 'state', name, type }
        },
      })
    }
    if (stack) {
      const element = ts.isJsxOpeningElement(node) ? node.parent : undefined
      if (!element)
        return fail(node.tagName, 'A Navigator holds its Screens', 'unsupported-navigation')
      const routes = stackRoutes(element, stack, c, bindings.isNative)
      return routerNavigation(routes, (name) => imports.get(name), c, c.span(node))
    }
    if (origin && ROUTER_MODULES.has(origin.from) && origin.name === 'RouterProvider') {
      const read = bindings.routes
      if (!read || 'problem' in read)
        return fail(
          node.tagName,
          read && 'problem' in read
            ? read.problem
            : 'RouterProvider shows the routes of React Router',
          'unsupported-router',
        )
      return routerNavigation(read.routes, (name) => imports.get(name), c, c.span(node))
    }
    if (bindings.isNative && isIcon(node.tagName, c.checker))
      return iconElement(node, props, reader())
    const moved = bindings.isNative ? animatedTag(node.tagName, c.checker) : undefined
    if (moved) return nativeElement(moved, node, props, kids, reader())
    const local = node.tagName.getText()
    if (imports.has(local)) {
      const shown = imports.get(local)
      return shown ? [instance(node, props, kids, shown)] : []
    }
    if (origin && NATIVE_MODULES.has(origin.from))
      return nativeElement(origin.name, node, props, kids, reader())
    if (origin?.from !== UI)
      return fail(
        node.tagName,
        `Import ${local} from ${UI} or from a local .tsx component`,
        'unknown-element',
      )
    const name = origin.name
    const span = c.span(node),
      attributes: Attribute[] = [],
      events: Element['events'] = []
    const controlsPath =
      name === 'Navigation' && props.some((p) => ['path', 'onChange'].includes(propName(p)))
    const control = controlsPath
      ? 'path'
      : name === 'Alert' || name === 'Sheet'
        ? 'open'
        : ['Input', 'Picker', 'TextArea', 'Search', 'DatePicker', 'TimePicker', 'Slider'].includes(
              name,
            ) ||
            (['Tabs', 'Request'].includes(name) &&
              props.some((p) => ['value', 'onChange'].includes(propName(p))))
          ? 'value'
          : name === 'Toggle'
            ? 'checked'
            : undefined
    let controlled: Element['model']
    if (control) {
      const v = props.find((p) => propName(p) === control),
        change = props.find((p) => propName(p) === 'onChange')
      if (!v || !change || !attrValue(change))
        return fail(node, `${name} needs ${control} and onChange`, 'missing-model')
      controlled = model(v, change)
    }
    for (const p of props) {
      const key = propName(p)
      if (control && (key === control || key === 'onChange')) continue
      if (
        [
          'onClick',
          'onFocus',
          'onBlur',
          'onConfirm',
          'onSubmit',
          'onStart',
          'onSuccess',
          'onError',
          'onFieldError',
          'onOpen',
          'onMessage',
          'onClose',
          'onEndReached',
          'onDelete',
          'onAction',
        ].includes(key)
      ) {
        const v = attrValue(p)
        if (!v) return fail(p, key + ' needs a function')
        const event = key[2]!.toLowerCase() + key.slice(3)
        const params = eventParameters(name, event).map((name) => ({
          name,
          type: { kind: 'string' } as const,
        }))
        const callback = action(v, params)
        events.push({
          name: event,
          parameters: callback.parameters,
          action: callback.body,
          span: c.span(p),
        })
        continue
      }
      if (key === 'style') {
        const v = attrValue(p)
        if (!v || !ts.isObjectLiteralExpression(v))
          return fail(p, 'Write native style as an object literal or import a stylesheet')
        for (const entry of v.properties) {
          if (!ts.isPropertyAssignment(entry) || !ts.isIdentifier(entry.name))
            return fail(entry, 'Write each style property by name')
          attributes.push(
            attribute(entry.name.text, lowerExpression(entry.initializer, c), c.span(entry)),
          )
        }
        continue
      }
      attributes.push(attribute(key, value(p), c.span(p)))
    }
    const caption = acceptsTextChildren(name)
    if (caption && kids.length) {
      const parts = captions(kids)
      if (parts.length && attributes.some((a) => a.name === 'text'))
        return fail(node, 'Give the caption as children or as the text prop once')
      if (parts.length) attributes.push({ name: 'text', value: ir.interpolate(parts), span })
    }
    return [
      {
        kind: 'element',
        tag: name,
        attributes,
        events,
        model: controlled,
        children: caption ? [] : children(kids),
        span,
      },
    ]
  }
  function nodes(e: ts.Expression, key?: (value: ir.Expression) => void): Node[] {
    if (ts.isParenthesizedExpression(e)) return nodes(e.expression, key)
    if (ts.isJsxElement(e)) return tag(e.openingElement, e.children, key)
    if (ts.isJsxSelfClosingElement(e)) return tag(e, [], key)
    if (ts.isJsxFragment(e)) return children(e.children)
    if (
      e.kind === ts.SyntaxKind.NullKeyword ||
      e.kind === ts.SyntaxKind.FalseKeyword ||
      e.kind === ts.SyntaxKind.TrueKeyword
    )
      return []
    const span = c.span(e)
    const slot = bindings.slot(e)
    if (slot) return [{ kind: 'slot', name: slot, fallback: [], span }]
    const shown =
      ts.isBinaryExpression(e) &&
      (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        e.operatorToken.kind === ts.SyntaxKind.BarBarToken)
        ? bindings.slot(unwrapped(e.left))
        : undefined
    if (shown && ts.isBinaryExpression(e)) {
      const declared = slots.find(({ name }) => name === shown)
      if (declared) declared.fallback = true
      return [{ kind: 'slot', name: shown, fallback: nodes(e.right), span }]
    }
    const chosen = bindings.isNative ? selected(e) : undefined
    if (chosen) return nodes(chosen)
    if (ts.isConditionalExpression(e)) {
      const settled = bindings.holds(e.condition)
      if (settled !== undefined) return nodes(settled ? e.whenTrue : e.whenFalse)
      const condition = lowerCondition(e.condition, c)
      return [{ kind: 'when', condition, then: nodes(e.whenTrue), else: nodes(e.whenFalse), span }]
    }
    if (
      ts.isBinaryExpression(e) &&
      e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const settled = bindings.holds(e.left)
      if (settled !== undefined) return settled ? nodes(e.right) : []
      const condition = lowerCondition(e.left, c)
      return [{ kind: 'when', condition, then: nodes(e.right), else: [], span }]
    }
    if (
      ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression) &&
      e.expression.name.text === 'map' &&
      !e.questionDotToken &&
      !e.expression.questionDotToken
    ) {
      const record = recordEntries(e.expression.expression)
      if (record) {
        const fn = inlineFunction(e.arguments[0]),
          result = fn && soleResult(fn)
        const [pair, ...others] = fn?.parameters ?? []
        const names =
          pair && ts.isArrayBindingPattern(pair.name)
            ? pair.name.elements.map((part) =>
                ts.isBindingElement(part) &&
                ts.isIdentifier(part.name) &&
                !part.initializer &&
                !part.dotDotDotToken
                  ? part.name
                  : undefined,
              )
            : []
        const [keyName, valueName] = names
        const source = lowerExpression(record, c)
        if (
          source.type.kind !== 'map' ||
          !result ||
          others.length ||
          e.arguments.length !== 1 ||
          names.length !== 2 ||
          !keyName ||
          !valueName
        )
          return fail(
            e,
            'Render a record with Object.entries(record).map(([key, value]) => <View />)',
            'unsupported-loop',
          )
        const key = declareLocal(c, keyName, { kind: 'string' })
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
        const symbol = c.checker.getSymbolAtLocation(valueName)
        if (symbol) (c.aliases ??= new Map()).set(symbol, value)
        let id: ir.Expression | undefined
        const children = nodes(result, (written) => {
          id = written
        })
        const items: ir.RecordPart = {
          kind: 'recordPart',
          part: 'keys',
          of: source,
          type: { kind: 'array', element: { kind: 'string' } },
        }
        return [{ kind: 'each', items, item: key.name, index: undefined, key: id, children, span }]
      }
      const items = lowerExpression(e.expression.expression, c)
      const fn = inlineFunction(e.arguments[0]),
        result = fn && soleResult(fn)
      if (
        items.type.kind !== 'array' ||
        !fn ||
        !result ||
        e.arguments.length !== 1 ||
        fn.parameters.length < 1 ||
        fn.parameters.length > 2
      )
        return fail(
          e,
          'Render an array with items.map((item, index) => <View />)',
          'unsupported-loop',
        )
      const element = items.type.element
      const params = fn.parameters.map((p, i) => {
        if (!ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken)
          return fail(p, 'Name the item and optional index', 'unsupported-loop')
        return declareLocal(c, p.name, i ? { kind: 'integer' } : element).name
      })
      let id: ir.Expression | undefined
      const children = nodes(result, (value) => {
        id = value
      })
      return [{ kind: 'each', items, item: params[0]!, index: params[1], key: id, children, span }]
    }
    const renderer = ts.isCallExpression(e) ? bindings.renderer(e.expression) : undefined
    if (renderer) {
      const result = returned(renderer)
      if (!result || renderer.parameters.length > 0)
        return fail(
          e,
          'A function that returns views does nothing else and takes no parameters for now: make it a component',
        )
      return nodes(result, key)
    }
    return fail(e, 'Render a Mavis Compiler component, a conditional, or a mapped list')
  }
  const recordEntries = (node: ts.Expression): ts.Expression | undefined => {
    if (!ts.isCallExpression(node) || node.arguments.length !== 1) return undefined
    const callee = node.expression
    const isEntries =
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === 'entries' &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === 'Object'
    return isEntries ? node.arguments[0] : undefined
  }
  const roots = nodes(expression)
  if (roots.length === 1) return roots[0]!
  const held = rootWithModals(roots)
  if (held) return held
  return fail(
    expression,
    roots.some(covers)
      ? 'A component returns one root view: a Modal can be written beside it when it is a View'
      : 'A component must return one root view',
  )
}
