import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { acceptsTextChildren } from '@getcortexlabs/mavis-compiler-ui'
import type { AuthoredFile, Range } from '@getcortexlabs/mavis-compiler-typescript'
import {
  NodeTypes,
  type DirectiveNode,
  type ElementNode,
  type ExpressionNode,
  type RootNode,
  type SourceLocation,
  type TemplateChildNode,
} from '@vue/compiler-dom'

export type TemplateNode = TemplateElement | TemplateCondition | TemplateLoop | TemplateSlot

export interface TemplateElement {
  kind: 'element'
  tag: string
  props: TemplateProp[]
  caption?: (string | Range)[]
  children: TemplateNode[]
  /** What its `<template #name>` children give the slots of the component it is. */
  slots?: TemplateContent[]
  /** Where `v-slot="{ item }"` on its tag takes the values its default slot hands. */
  scope?: Range
  span: ir.Span
}

/** A `<template #name>` inside the tag of a component: what it gives the slot of that name. */
export interface TemplateContent {
  slot: string
  /** Where `#row="{ item }"` takes the values that a scoped slot hands. */
  scope?: Range
  body: TemplateNode[]
  span: ir.Span
}

/** A `<slot>`, with what it shows when it is given nothing. */
export interface TemplateSlot {
  kind: 'slot'
  name: string
  /** What `:item="item"` hands to what the slot is given. */
  values?: SlotValue[]
  fallback: TemplateNode[]
  span: ir.Span
}

/** `:item="item"` on a `<slot>`, by the name the value is handed as. */
export interface SlotValue {
  name: string
  written: Range
  span: ir.Span
}

/** A `v-if` with the `v-else-if` and the `v-else` that follow it. */
export interface TemplateCondition {
  kind: 'condition'
  branches: TemplateBranch[]
  /** Whether it is a `v-show`, which keeps its element and only hides it. */
  isShow?: true
  span: ir.Span
}

export interface TemplateBranch {
  /** Where the condition is written. A `v-else` has none. */
  condition: Range | undefined
  body: TemplateNode[]
  span: ir.Span
}

/** A `v-for`, with where each of its parts is written. */
export interface TemplateLoop {
  kind: 'loop'
  source: Range
  item: Range
  index: Range | undefined
  key: Range | undefined
  body: TemplateNode[]
  span: ir.Span
}

export type TemplateProp = StaticProp | WrittenProp

export interface StaticProp {
  kind: 'static'
  name: string
  value: string
  span: ir.Span
}

/**
 * `:name="…"`, `@name="…"` or `v-model="…"`, with where its expression is written in the file. A
 * `v-model` is named after the prop it binds on a component: `modelValue`, or its argument.
 */
export interface WrittenProp {
  kind: 'bound' | 'event' | 'model'
  name: string
  written: Range
  span: ir.Span
}

type Prop = ElementNode['props'][number]

const CONDITIONS = ['if', 'else-if', 'else']
const NAME = /^[A-Za-z_$][\w$]*$/
const SLOT_NAME = /^[A-Za-z][\w-]*$/

/** `row-index` as a script reads it, `rowIndex`. */
function camelizeName(name: string): string {
  return name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
}

/** The template's structure, read before any of its expressions is typed. */
export function readTemplate(
  root: RootNode,
  file: AuthoredFile,
  diagnostics: ir.Diagnostic[],
): TemplateNode | undefined {
  const span = (loc: SourceLocation) => file.span(loc.start.offset, loc.end.offset)

  const report = (code: string, message: string, loc: SourceLocation) => {
    diagnostics.push({ code, message, span: span(loc) })
  }

  const written = (expression: ExpressionNode | undefined): Range | undefined => {
    if (!expression || expression.loc.source.trim() === '') return undefined
    const { source, start, end } = expression.loc
    if (/\$slots\b/.test(source)) {
      report('unsupported-slot', '$slots is not supported yet', expression.loc)
    }
    return {
      start: start.offset + source.length - source.trimStart().length,
      end: end.offset - (source.length - source.trimEnd().length),
    }
  }

  const prop = (directive: DirectiveNode): WrittenProp | undefined => {
    const { name, arg } = directive
    if (name === 'slot') {
      const message = directive.exp
        ? 'v-slot on the tag of a component takes what its default slot hands, as v-slot="{ item }"'
        : 'A slot is given what a component holds between its tags, or a <template #name> there'
      report('unsupported-slot', message, directive.loc)
      return undefined
    }
    const kind = name === 'bind' ? 'bound' : name === 'on' ? 'event' : undefined
    const isPlain = arg?.type === NodeTypes.SIMPLE_EXPRESSION && arg.isStatic
    const expression = written(directive.exp)
    if (expression && directive.modifiers.length === 0) {
      const at = span(directive.loc)
      if (name === 'model' && (!arg || isPlain)) {
        const bound = arg?.type === NodeTypes.SIMPLE_EXPRESSION ? arg.content : 'modelValue'
        return { kind: 'model', name: bound, written: expression, span: at }
      }
      if (kind && isPlain) return { kind, name: arg.content, written: expression, span: at }
    }
    report('unsupported-directive', `${spelled(directive)} is not supported yet`, directive.loc)
    return undefined
  }

  const element = (node: ElementNode, given: Prop[]): TemplateElement => {
    const [scoped] = directives(given, ['slot'])
    const isScoped =
      scoped?.exp !== undefined &&
      (!scoped.arg ||
        (scoped.arg.type === NodeTypes.SIMPLE_EXPRESSION &&
          scoped.arg.isStatic &&
          scoped.arg.content === ir.DEFAULT_SLOT))
    const scope = isScoped ? written(scoped.exp) : undefined
    const props = scope ? given.filter((candidate) => candidate !== scoped) : given
    const attributes = props.flatMap((candidate): TemplateProp[] => {
      if (candidate.type === NodeTypes.ATTRIBUTE) {
        return [
          {
            kind: 'static',
            name: candidate.name,
            value: candidate.value?.content ?? '',
            span: span(candidate.loc),
          },
        ]
      }
      const directive = prop(candidate)
      return directive ? [directive] : []
    })
    const holdsText =
      (acceptsTextChildren(node.tag) || node.tag === 'RouterLink' || node.tag === 'router-link') &&
      node.children.every(
        (child) =>
          child.type === NodeTypes.TEXT ||
          child.type === NodeTypes.INTERPOLATION ||
          child.type === NodeTypes.COMMENT,
      )
    const caption = holdsText
      ? node.children.flatMap((child): (string | Range)[] => {
          if (child.type === NodeTypes.TEXT) return [child.content]
          if (child.type === NodeTypes.INTERPOLATION) {
            const part = written(child.content)
            return part ? [part] : []
          }
          return []
        })
      : []
    if (caption.length && attributes.some((attribute) => attribute.name === 'text')) {
      report('invalid-template', 'Give the label as children or with text, once', node.loc)
    }
    const filling = node.children.filter(isFilling)
    const loose = node.children.filter((child) => !isFilling(child))
    const slots = filling.flatMap((template) => content(template) ?? [])
    const inside = holdsText ? [] : children(loose)
    const named = new Set<string>()
    for (const { slot, span: at } of slots) {
      const twice = named.has(slot) || (slot === ir.DEFAULT_SLOT && inside.length > 0)
      if (twice) {
        diagnostics.push({
          code: 'duplicate-slot',
          message: `The ${slot} slot is given twice`,
          span: at,
        })
      }
      named.add(slot)
    }
    return {
      kind: 'element',
      tag: node.tag,
      props: attributes,
      ...(caption.length ? { caption } : {}),
      children: inside,
      ...(slots.length ? { slots } : {}),
      ...(scope && { scope }),
      span: span(node.loc),
    }
  }

  /** `<template #footer>` in the tag of a component, which gives the footer slot what it holds. */
  const content = (template: ElementNode): TemplateContent | undefined => {
    const [given] = directives(template.props, ['slot'])
    if (!given) return undefined
    let isRead = true
    for (const other of template.props.filter((candidate) => candidate !== given)) {
      const isStructural =
        other.type === NodeTypes.DIRECTIVE && [...CONDITIONS, 'for'].includes(other.name)
      report(
        'unsupported-slot',
        isStructural
          ? 'A slot cannot be given under v-if or v-for yet'
          : `${spelled(other)} is not supported on a <template> that fills a slot`,
        other.loc,
      )
      isRead = false
    }
    const { arg } = given
    if (arg && (arg.type !== NodeTypes.SIMPLE_EXPRESSION || !arg.isStatic)) {
      report('unsupported-slot', 'A slot is given by its name, as in #footer, for now', given.loc)
      return undefined
    }
    const slot = arg?.content ?? ir.DEFAULT_SLOT
    const scope = written(given.exp)
    const body = children(template.children)
    return isRead ? { slot, ...(scope && { scope }), body, span: span(template.loc) } : undefined
  }

  /** `<slot name="footer">`, with what it holds for when it is given nothing. */
  const outlet = (node: ElementNode, props: Prop[]): TemplateSlot => {
    let name: string = ir.DEFAULT_SLOT
    const values: SlotValue[] = []
    for (const candidate of props) {
      if (candidate.type === NodeTypes.ATTRIBUTE && candidate.name === 'name') {
        name = candidate.value?.content ?? ''
        if (!SLOT_NAME.test(name)) {
          report('unsupported-slot', `${name || 'An empty name'} cannot name a slot`, candidate.loc)
        }
        continue
      }
      const isNamed =
        candidate.type === NodeTypes.DIRECTIVE &&
        candidate.arg?.type === NodeTypes.SIMPLE_EXPRESSION &&
        candidate.arg.content === 'name'
      const handed =
        candidate.type === NodeTypes.DIRECTIVE &&
        candidate.name === 'bind' &&
        candidate.arg?.type === NodeTypes.SIMPLE_EXPRESSION &&
        candidate.arg.isStatic &&
        candidate.modifiers.length === 0 &&
        !isNamed
          ? written(candidate.exp)
          : undefined
      if (handed && candidate.type === NodeTypes.DIRECTIVE) {
        const value = camelizeName((candidate.arg as { content: string }).content)
        if (values.some((each) => each.name === value)) {
          report('unsupported-slot', `The slot hands ${value} twice`, candidate.loc)
        }
        values.push({ name: value, written: handed, span: span(candidate.loc) })
        continue
      }
      const isStatic = candidate.type === NodeTypes.ATTRIBUTE
      report(
        isStatic || isNamed ? 'unsupported-slot' : 'unsupported-directive',
        isNamed
          ? 'A slot is named with a constant, as in name="footer", for now'
          : isStatic
            ? `A slot hands a value written as an expression, as in :${candidate.name}="${candidate.name}"`
            : `${spelled(candidate)} is not supported on a slot`,
        candidate.loc,
      )
    }
    return {
      kind: 'slot',
      name,
      ...(values.length > 0 && { values }),
      fallback: children(node.children),
      span: span(node.loc),
    }
  }

  /** Hidden elements are removed from layout on both native targets. */
  const shown = (node: ElementNode, props: Prop[]): TemplateNode => {
    if (node.tag === 'slot') return outlet(node, props)
    const [show] = directives(props, ['show'])
    if (!show) return element(node, props)
    const inner = element(
      node,
      props.filter((candidate) => candidate !== show),
    )
    const condition = written(show.exp)
    if (!condition || show.arg || show.modifiers.length > 0) {
      report('invalid-template', 'v-show needs a condition and nothing else', show.loc)
      return inner
    }
    const branch = { condition, body: [inner], span: inner.span }
    return { kind: 'condition', branches: [branch], isShow: true, span: inner.span }
  }

  /** What a `v-if` or a `v-for` applies to: its element, or all that its `<template>` wraps. */
  const body = (node: ElementNode, taken: (Prop | undefined)[]): TemplateNode[] => {
    const rest = node.props.filter((candidate) => !taken.includes(candidate))
    if (node.tag !== 'template') return [shown(node, rest)]
    for (const extra of rest) {
      report('unknown-attribute', `${spelled(extra)} is not supported on <template> yet`, extra.loc)
    }
    return children(node.children)
  }

  const branch = (node: ElementNode, directive: DirectiveNode): TemplateBranch => {
    const condition = directive.name === 'else' ? undefined : written(directive.exp)
    if (directive.name !== 'else' && !condition) {
      report('invalid-template', `${spelled(directive)} needs a condition`, directive.loc)
    }
    return { condition, body: body(node, [directive]), span: span(node.loc) }
  }

  const loop = (node: ElementNode, directive: DirectiveNode): TemplateLoop | undefined => {
    const parts = directive.forParseResult
    const source = written(parts?.source)
    const item = written(parts?.value)
    const key = node.props.find(isKey)
    const inside = body(node, [directive, key])
    if (!parts || !source || !item) {
      report('invalid-template', 'v-for is written as "item in items"', directive.loc)
      return undefined
    }
    if (parts.index) {
      report('unsupported-loop', 'v-for over an object is not supported yet', parts.index.loc)
    }
    for (const alias of [parts.value, parts.key]) {
      if (!alias || NAME.test(alias.loc.source)) continue
      report('unsupported-loop', 'v-for can only name the item and its position for now', alias.loc)
    }
    return {
      kind: 'loop',
      source,
      item,
      index: written(parts.key),
      key: written(key?.exp),
      body: inside,
      span: span(node.loc),
    }
  }

  const children = (nodes: TemplateChildNode[]): TemplateNode[] => {
    const found: TemplateNode[] = []
    let chain: TemplateCondition | undefined
    let inText = false

    const structural = (node: ElementNode): TemplateNode | undefined => {
      const [condition, second] = directives(node.props, CONDITIONS)
      const [repeat] = directives(node.props, ['for'])
      const previous = chain
      chain = undefined
      if (condition && repeat) {
        report(
          'unsupported-directive',
          'v-if and v-for on the same element are not supported: move one to a <template>',
          repeat.loc,
        )
        return undefined
      }
      if (second) {
        report('invalid-template', 'An element takes one of v-if, v-else-if and v-else', second.loc)
        return undefined
      }
      if (repeat) return loop(node, repeat)
      if (!condition) return shown(node, node.props)

      const next = branch(node, condition)
      if (condition.name === 'if') {
        chain = { kind: 'condition', branches: [next], span: next.span }
        return chain
      }
      if (previous) {
        previous.branches.push(next)
        if (condition.name === 'else-if') chain = previous
      } else {
        report(
          'invalid-template',
          `${spelled(condition)} needs a v-if or a v-else-if right before it`,
          condition.loc,
        )
      }
      return undefined
    }

    for (const node of nodes) {
      if (node.type === NodeTypes.COMMENT) continue
      if (node.type === NodeTypes.ELEMENT) {
        inText = false
        const read = structural(node)
        if (read) found.push(read)
        continue
      }
      if (node.type === NodeTypes.TEXT && node.content.trim() === '') continue
      chain = undefined
      if (!inText) report('unsupported-text', 'Text between tags is not supported yet', node.loc)
      inText = true
    }
    return found
  }

  const roots = children(root.children)
  const [only] = roots
  if (only && roots.length === 1) return only
  diagnostics.push({
    code: 'unsupported-template',
    message: 'A template needs exactly one root element for now',
    span: roots[1]?.span ?? file.span(0, 0),
  })
  return undefined
}

function directives(props: Prop[], names: string[]): DirectiveNode[] {
  return props.filter(
    (candidate): candidate is DirectiveNode =>
      candidate.type === NodeTypes.DIRECTIVE && names.includes(candidate.name),
  )
}

/** A `<template>` that gives a slot what it holds, as `<template #footer>` does. */
function isFilling(node: TemplateChildNode): node is ElementNode {
  return (
    node.type === NodeTypes.ELEMENT &&
    node.tag === 'template' &&
    directives(node.props, ['slot']).length > 0
  )
}

function isKey(candidate: Prop): candidate is DirectiveNode {
  if (candidate.type !== NodeTypes.DIRECTIVE || candidate.name !== 'bind') return false
  const { arg } = candidate
  return arg?.type === NodeTypes.SIMPLE_EXPRESSION && arg.isStatic && arg.content === 'key'
}

function spelled(candidate: Prop): string {
  if (candidate.type === NodeTypes.ATTRIBUTE) return candidate.name
  return candidate.rawName ?? `v-${candidate.name}`
}
