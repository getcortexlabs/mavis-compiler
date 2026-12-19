import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { eventName, name, reject, type, type Context } from './kotlin.js'
import type { Parent } from './view.js'

const SCOPES = { box: 'BoxScope', column: 'ColumnScope', row: 'RowScope' }

/** The parameter a slot is given in: `content` for the default one, as Compose's layouts take it. */
export function slotParameter(slot: string): string {
  if (slot === ir.DEFAULT_SLOT) return 'content'
  return name(slot.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()))
}

/** The layout that what a slot of a component is given is emitted into. */
export function slotParent(
  components: ReadonlyMap<string, ir.Component>,
  component: string,
  slot: string,
  ctx: Context,
): Parent {
  const parents = ir.slotHolders(components, component, slot).map(parentOf)
  const [first] = parents
  if (parents.some((parent) => parent !== first))
    reject(
      ctx,
      'unsupported-slot',
      `The ${slot} slot of ${component} is in places that lay out what it is given in different ways`,
    )
  return first
}

function parentOf(view: ir.View): Parent {
  if (view.kind === 'stack') return view.axis === 'vertical' ? 'column' : 'row'
  if (view.kind === 'layers') return 'box'
  return view.kind === 'pressable' ? 'column' : undefined
}

/**
 * The parameters of a composable for its slots, as Compose's slot APIs take them: a composable
 * lambda each, the default one last so that it can be trailing. A slot with a fallback is null
 * when it is not given, and one that some place leaves out does nothing by default. A lambda
 * runs in the scope of the layout that holds the slot when what it is given needs that scope.
 */
export function slotSignature(
  c: ir.Component,
  components: ReadonlyMap<string, ir.Component>,
  ctx: Context,
  scoped: (views: ir.View[], parent: Parent) => boolean,
): string[] {
  const declared = c.slots ?? []
  if (declared.length > 0 && ['screen', 'navigation', 'tabs'].includes(c.view.kind))
    reject(
      ctx,
      'unsupported-slot',
      `${c.name} has slots and a Screen, a Navigation or Tabs for root`,
    )
  const ordered = [
    ...declared.filter(({ name }) => name !== ir.DEFAULT_SLOT),
    ...declared.filter(({ name }) => name === ir.DEFAULT_SLOT),
  ]
  const taken = new Set([
    ...c.props.map(({ name }) => name),
    ...c.events.map((e) => eventName(e.name)),
  ])
  ir.visitViews([c.view], {
    view(node) {
      if (node.kind === 'each')
        for (const local of [node.item, node.index]) if (local) taken.add(local)
      if (node.kind === 'instance')
        for (const handler of node.handlers)
          for (const local of handler.parameters) taken.add(local)
    },
  })
  return ordered.map((slot) => {
    const parameter = slotParameter(slot.name)
    if (taken.has(parameter) || parameter.startsWith('__mv'))
      reject(
        { ...ctx, span: slot.span },
        'reserved-name',
        `The ${slot.name} slot is ${parameter} in the composable, which is already the name of something else`,
      )
    taken.add(parameter)
    const parent = slotParent(components, c.name, slot.name, ctx)
    const scope =
      parent &&
      ir.slotAnswers(components, c.name, slot.name, (views) => scoped(views, parent)).has(true)
    const values = slot.parameters ?? []
    const handed = values.map((value) => type(value.type, ctx)).join(', ')
    const lambda = `@Composable ${scope ? `${SCOPES[parent]}.` : ''}(${handed}) -> Unit`
    if (slot.fallback) return `${parameter}: (${lambda})? = null`
    const nothing = values.length ? `{ ${values.map(() => '_').join(', ')} -> }` : '{}'
    return `${parameter}: ${lambda}${isLeftOut(components, c.name, slot.name) ? ` = ${nothing}` : ''}`
  })
}

/** Whether some place that shows a component gives one of its slots nothing, or nothing shows it. */
function isLeftOut(
  components: ReadonlyMap<string, ir.Component>,
  component: string,
  slot: string,
): boolean {
  let isShown = false
  let isLeft = false
  for (const shower of components.values())
    ir.visitViews([shower.view], {
      view(node) {
        if (node.kind !== 'instance' || node.component !== component) return
        isShown = true
        if (!node.slots?.some((content) => content.slot === slot)) isLeft = true
      },
    })
  return isLeft || !isShown
}

/** What a scoped slot hands, in the order its declaration takes them. */
export function slotArguments(
  slot: ir.Slot,
  declared: ir.SlotDeclaration | undefined,
  written: (value: ir.Expression) => string,
): string {
  const values = (declared?.parameters ?? []).map(({ name }) => {
    const argument = slot.arguments?.find((each) => each.name === name)
    return argument ? written(argument.value) : ''
  })
  return `(${values.join(', ')})`
}

/** ` item, _ ->`, the names that what is given to a scoped slot reads its values by. */
export function slotLocals(
  declared: ir.SlotDeclaration | undefined,
  content: ir.SlotContent,
): string {
  const values = declared?.parameters ?? []
  if (!values.length) return ''
  const names = values.map(({ name: value }) => {
    const taken = content.values?.find((each) => each.name === value)
    return taken ? name(taken.local) : '_'
  })
  return ` ${names.join(', ')} ->`
}
