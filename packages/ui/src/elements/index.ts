import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Given, Node } from '../element.js'
import type { Sheet } from '../style/sheet.js'
import { ancestor, type Ancestor } from '../style/cascade.js'
import {
  datePicker,
  mapView,
  media,
  menu,
  misplacedListItem,
  nativeList,
  picker,
  slider,
} from './collections.js'
import { button, pressable } from './button.js'
import { tabs } from './tabs.js'
import { boxAround, flexBox } from './flex.js'
import { frame } from './frame.js'
import { glassContainer, glassView } from './glass.js'
import { gridLayout } from './grid-layout.js'
import { image, picture } from './image.js'
import { label } from './label.js'
import { page } from './page.js'
import { ElementReader } from './reader.js'
import { SCREEN, type Room } from './room.js'
import { scrollView } from './scroll-view.js'
import { stackLayout } from './stack-layout.js'
import { switchElement } from './switch.js'
import { form, progress } from './form.js'
import { textField } from './text-field.js'
import { transition } from './transition.js'
import { DRAWN, vector } from './vector.js'
import { deck } from './deck.js'
import { cover } from './cover.js'

type Definition = (element: ElementReader) => ir.View | undefined

/** What the elements of another vocabulary are read into, which no template writes. */
const READ = new Map<string, Definition>([
  ['flex', flexBox],
  ['box', boxAround],
  ['deck', deck],
  ['cover', cover],
  ['vector', vector],
])

const definitions = new Map<string, Definition>([
  ['Tabs', tabs],
  ['Navigation', frame],
  ['Screen', page],
  ['Scroll', scrollView],
  ['List', nativeList],
  ['ListItem', misplacedListItem],
  ['Form', form],
  ['Progress', progress],
  ['Picker', picker],
  ['Stack', stackLayout],
  ['Column', (el) => stackLayout(el, 'vertical')],
  ['Row', (el) => stackLayout(el, 'horizontal')],
  [
    'Box',
    (el) => ({ kind: 'layers', children: el.children(SCREEN), style: el.box(), span: el.span }),
  ],
  ['Grid', gridLayout],
  ['GlassGroup', glassContainer],
  ['Glass', glassView],
  ['Text', label],
  ['Icon', image],
  ['Image', picture],
  ['DatePicker', datePicker],
  ['TimePicker', datePicker],
  ['Slider', slider],
  ['Menu', menu],
  ['WebView', (el) => media(el, 'web')],
  ['Video', (el) => media(el, 'video')],
  ['Map', mapView],
  ['TextArea', textField],
  ['Button', button],
  ['Pressable', pressable],
  ['Input', textField],
  ['Toggle', switchElement],
  ['Transition', transition],
])

/** What giving a meaning to the tags of a component goes by. */
export interface Placing {
  diagnostics: ir.Diagnostic[]
  sheet: Sheet
  /** What the views being resolved are offered by what holds them. */
  room: Room
  /** Whether what is being resolved is the root of its component. */
  isRoot: boolean
  /** The elements that hold what is being resolved in its template, from the outermost. */
  ancestors?: readonly Ancestor[]
  /** Told of every component that is shown, since its views are laid out for the room it has. */
  shows(instance: ir.Instance, room: Room, screenSlot: boolean | 'tab'): void
  /**
   * Told of what a component that is shown is given for a slot. Its views go into `into` once the
   * room that the slot has in that component is known.
   */
  gives(component: string, given: Given, into: ir.View[]): void
  /** Told of every slot that is placed, with the room that it has. */
  places(slot: ir.Slot, room: Room): void
  /** The root of a component that the app declares, as its template says it. */
  rootOf?(component: string): Node | undefined
}

export function resolveView(
  node: Node,
  placing: Placing,
  screenSlot: boolean | 'tab' = false,
): ir.View | undefined {
  const inside = { ...placing, isRoot: false }
  const all = (nodes: Node[]) => nodes.flatMap((child) => resolveView(child, inside) ?? [])
  if (node.kind === 'when') return { ...node, then: all(node.then), else: all(node.else) }
  if (node.kind === 'each') return { ...node, children: all(node.children) }
  if (node.kind === 'slot') {
    const slot: ir.Slot = { ...node, fallback: all(node.fallback) }
    placing.places(slot, placing.room)
    return slot
  }
  if (node.kind === 'instance') {
    for (const { name, span } of node.attributes) {
      placing.diagnostics.push({
        code: 'unknown-prop',
        message: `${name} is not a prop of ${node.shown.component}`,
        span,
      })
    }
    const given = (node.slots ?? []).map((content) => ({
      content,
      filled: {
        slot: content.slot,
        ...(content.values && { values: content.values }),
        children: [] as ir.View[],
        span: content.span,
      },
    }))
    const shown: ir.Instance = given.length
      ? { ...node.shown, slots: given.map(({ filled }) => filled) }
      : node.shown
    placing.shows(shown, placing.room, screenSlot)
    for (const { content, filled } of given) {
      placing.gives(shown.component, content, filled.children)
    }
    return shown
  }

  const definition = (node.flexes ? READ.get(node.tag) : undefined) ?? definitions.get(node.tag)
  if (!definition) {
    placing.diagnostics.push({
      code: 'unknown-element',
      message:
        node.written && DRAWN.has(node.tag)
          ? `<${node.written}> is a part of a drawing: write it in the drawing that shows it`
          : `<${node.written ?? node.tag}> is not supported yet`,
      span: node.span,
    })
    return undefined
  }
  const ancestors = [...(placing.ancestors ?? []), ancestor(node)]
  const reader = new ElementReader(node, {
    ...placing,
    resolve: (child, room, isRoot = false, slot = false) =>
      resolveView(child, { ...placing, ancestors, room, isRoot }, slot),
  })
  const view = definition(reader)
  const access = reader.access(view)
  reader.finish()
  return view && access && 'style' in view ? { ...view, access } : view
}
