import type { Component } from './module.js'
import type { Slot, View } from './view.js'
import { visitViews } from './visit.js'

/** Views that a slot can show, with the component that they belong to. */
export interface Filling {
  /** The component whose state they read, and whose slots a `slot` among them is one of. */
  owner: string
  views: View[]
}

/**
 * What a slot of a component can show: what each instance of the component in the module gives
 * it, and the fallback of every `slot` of that name when an instance gives it nothing or when no
 * component shows this one.
 */
export function slotFillings(
  components: ReadonlyMap<string, Component>,
  component: string,
  slot: string,
): Filling[] {
  const fillings: Filling[] = []
  let isLeftOut = false
  let isShown = false
  for (const owner of components.values()) {
    visitViews([owner.view], {
      view(node) {
        if (node.kind !== 'instance' || node.component !== component) return
        isShown = true
        const given = node.slots?.find((content) => content.slot === slot)
        if (given) fillings.push({ owner: owner.name, views: given.children })
        else isLeftOut = true
      },
    })
  }
  const shown = components.get(component)
  if (shown && (isLeftOut || !isShown)) {
    for (const outlet of slotsNamed(shown, slot)) {
      fillings.push({ owner: component, views: outlet.fallback })
    }
  }
  return fillings
}

/** Every `slot` of a name in the view of a component, wherever it is. */
export function slotsNamed(component: Component, slot: string): Slot[] {
  const found: Slot[] = []
  visitViews([component.view], {
    view(node) {
      if (node.kind === 'slot' && node.name === slot) found.push(node)
    },
  })
  return found
}

/**
 * What holds each `slot` of a name in a component: the nearest view around it that is not a
 * condition or a repetition. A slot that the component gives on to another is held where the slot
 * of that one is.
 */
export function slotHolders(
  components: ReadonlyMap<string, Component>,
  component: string,
  slot: string,
): View[] {
  const shown = components.get(component)
  if (!shown) return []
  const found: View[] = []
  type Holder = { view: View } | { given: string; slot: string } | undefined
  const walk = (nodes: View[], holder: Holder) => {
    for (const node of nodes) {
      switch (node.kind) {
        case 'slot':
          if (node.name === slot && holder) {
            if ('view' in holder) found.push(holder.view)
            else found.push(...slotHolders(components, holder.given, holder.slot))
          }
          walk(node.fallback, holder)
          break
        case 'when':
          walk([...node.then, ...node.else], holder)
          break
        case 'each':
          walk(node.children, holder)
          break
        case 'listItem':
          walk([node.content], holder)
          break
        case 'instance':
          for (const content of node.slots ?? []) {
            walk(content.children, { given: node.component, slot: content.slot })
          }
          break
        default:
          walk(heldViews(node), { view: node })
      }
    }
  }
  walk([shown.view], undefined)
  return found
}

/** The views that a view holds, each with room of its own in it. */
export function heldViews(node: View): View[] {
  switch (node.kind) {
    case 'stack':
      return [...(node.under ?? []), ...node.children, ...(node.over ?? [])]
    case 'layers':
    case 'form':
    case 'section':
    case 'pressable':
      return node.children
    case 'scroll':
    case 'screen':
      return [node.content]
    case 'list':
      return [node.rows]
    case 'listItem':
      return [node.content]
    case 'navigation':
      return [node.root, ...(node.destination ? [node.destination.screen] : [])]
    case 'tabs':
    case 'deck':
      return node.items.map((item) => item.content)
    case 'cover':
      return node.children
    default:
      return []
  }
}

/** The `slot`s among views as they are laid out, through conditions and repetitions. */
export function slotsAmong(views: View[]): Slot[] {
  return views.flatMap((view) => {
    if (view.kind === 'slot') return [view]
    if (view.kind === 'when') return slotsAmong([...view.then, ...view.else])
    return view.kind === 'each' ? slotsAmong(view.children) : []
  })
}

/**
 * The answers that a test gives for views laid out together, where each `slot` among them may
 * show any of what it can show. The test is asked of the views around the slots.
 */
export function viewAnswers(
  components: ReadonlyMap<string, Component>,
  owner: string,
  views: View[],
  test: (views: View[]) => boolean,
  seen: ReadonlySet<string> = new Set(),
): Set<boolean> {
  if (test(views)) return new Set([true])
  let answers = new Set([false])
  for (const nested of slotsAmong(views)) {
    const more = slotAnswers(components, owner, nested.name, test, seen)
    if (more.size === 0) continue
    answers = new Set([...answers].flatMap((answer) => [...more].map((other) => answer || other)))
  }
  return answers
}

/** The answers that a test gives for each of what a slot of a component can show. */
export function slotAnswers(
  components: ReadonlyMap<string, Component>,
  component: string,
  slot: string,
  test: (views: View[]) => boolean,
  seen: ReadonlySet<string> = new Set(),
): Set<boolean> {
  const key = `${component}#${slot}`
  if (seen.has(key)) return new Set()
  const inside = new Set([...seen, key])
  const answers = new Set<boolean>()
  for (const { owner, views } of slotFillings(components, component, slot)) {
    for (const answer of viewAnswers(components, owner, views, test, inside)) answers.add(answer)
  }
  return answers
}
