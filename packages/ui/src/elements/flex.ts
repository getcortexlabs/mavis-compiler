import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Node } from '../element.js'
import type { ElementReader } from './reader.js'
import type { Offer, Over, Room } from './room.js'

const EXTENTS = { vertical: 'height', horizontal: 'width' } as const
const ACROSS = { vertical: 'horizontal', horizontal: 'vertical' } as const

/**
 * The children of an element of React Native, one after another along its direction. What stands
 * across it is told by `align`, and by the `alignSelf` of each child over it.
 */
export function flexed(element: ElementReader, style: ir.Style): Omit<ir.Stack, 'style'> {
  const axis = element.constant('direction', ['vertical', 'horizontal']) ?? 'vertical'
  const stands = element.constant('align', ['start', 'center', 'end', 'stretch']) ?? 'stretch'
  const distribution = element.constant('justify', ['center', 'end', 'between', 'around', 'evenly'])
  const spacing = Number(element.written('gap') ?? '0')
  if (!(spacing >= 0)) element.refuse('unsupported-layout', 'gap needs a number of points')
  if (spacing > 0 && (distribution === 'around' || distribution === 'evenly'))
    element.refuse(
      'unsupported-layout',
      `gap is not supported yet with justifyContent: 'space-${distribution}'`,
    )
  const has = (extent: 'width' | 'height') =>
    style[extent] !== undefined || style.measured?.[extent] !== undefined
  const isBounded = has(EXTENTS[axis])
  const across = ACROSS[axis]
  const hugs = !has(EXTENTS[across])
  const line = { stands, ...(hugs && { hugs }) }
  const along = isBounded ? 'flex' : 'content'
  const room: Room =
    axis === 'vertical' ? { width: line, height: along } : { width: along, height: line }
  const { flow, pinned } = apart(element.nodes(), (component) => element.rootOf(component))
  const children = flow.flatMap((child) => element.place(child, room) ?? [])
  const { top = 0, bottom = 0, leading = 0, trailing = 0 } = style.padding ?? {}
  const sides = {
    vertical: { before: top, after: bottom },
    horizontal: { before: leading, after: trailing },
  }
  const lengthwise: Over = {
    over:
      distribution === 'center' || distribution === 'end'
        ? distribution
        : distribution
          ? AROUND[distribution]
          : 'start',
    ...sides[axis],
  }
  const crosswise: Over = {
    over: stands === 'stretch' ? 'start' : stands,
    across: true,
    ...sides[axis === 'vertical' ? 'horizontal' : 'vertical'],
  }
  const over: Room =
    axis === 'vertical'
      ? { width: crosswise, height: lengthwise }
      : { width: lengthwise, height: crosswise }
  const laid = (behind: boolean) => {
    const views = pinned
      .filter((each) => each.behind === behind)
      .flatMap(({ node }) => element.place(node, over) ?? [])
    return views.length > 0 ? views : undefined
  }
  const [under, above] = [laid(true), laid(false)]
  const usual = stands === 'stretch' ? 'start' : stands
  const isMixed = usual !== 'center' && children.some((child) => isCentered(child, across))
  return {
    kind: 'stack',
    axis,
    spacing,
    ...(isBounded && distribution && { distribution }),
    ...(hugs && { align: isMixed ? 'center' : usual }),
    children: isMixed ? children.map((child) => standing(child, across, usual)) : children,
    ...(under && { under }),
    ...(above && { over: above }),
    ...((under || above) && element.clips && { clips: true as const }),
    span: element.span,
  }
}

/** Where a view with no side stands along a box whose room is shared out among what it holds. */
const AROUND = { between: 'start', around: 'center', evenly: 'center' } as const

type RootOf = (component: string) => Node | undefined

/** What is shown over the whole screen is written in a box and takes no room in it. */
const isCover = (node: Node) =>
  node.kind === 'element' && node.flexes === true && node.tag === 'cover'

/**
 * Whether a node is laid over the box that holds it: an element that says so, or a component
 * whose root does, whatever holds.
 */
function isPinned(node: Node, rootOf: RootOf, seen: readonly string[] = []): boolean {
  if (node.kind === 'element')
    return isCover(node) || node.attributes.some(({ name }) => name === 'pinned')
  if (node.kind === 'when') {
    const shown = [...node.then, ...node.else]
    return shown.length > 0 && shown.every((each) => isPinned(each, rootOf, seen))
  }
  if (node.kind !== 'instance' || seen.includes(node.shown.component)) return false
  const root = rootOf(node.shown.component)
  return root !== undefined && isPinned(root, rootOf, [...seen, node.shown.component])
}

/** The order a view laid over a box is drawn in, among the others: 0 unless it says. */
function orderOf(node: Node, rootOf: RootOf): number {
  if (node.kind === 'when')
    return [...node.then, ...node.else].map((each) => orderOf(each, rootOf)).find(Boolean) ?? 0
  if (node.kind === 'each')
    return node.children.map((each) => orderOf(each, rootOf)).find(Boolean) ?? 0
  if (node.kind === 'instance') {
    const root = rootOf(node.shown.component)
    return root?.kind === 'element' ? orderOf(root, rootOf) : 0
  }
  if (isCover(node)) return Number.MAX_SAFE_INTEGER
  const told = node.kind === 'element' && node.attributes.find(({ name }) => name === 'zIndex')
  return told && told.value.kind === 'literal' ? Number(told.value.value) || 0 : 0
}

interface Laid {
  node: Node
  behind: boolean
}

/**
 * What a box holds, apart: the children that flow in it, and the ones laid over it. A condition
 * or a list that holds both is read once for each kind. One that is laid over the box is drawn
 * behind what flows when it comes before all of it, or when its `zIndex` is less than none.
 */
function apart(nodes: readonly Node[], rootOf: RootOf): { flow: Node[]; pinned: Laid[] } {
  const split = (node: Node): { flowing?: Node; laid?: Node } => {
    if (node.kind === 'when') {
      const then = node.then.map(split)
      const otherwise = node.else.map(split)
      const part = (kind: 'flowing' | 'laid') => ({
        ...node,
        then: then.flatMap((each) => each[kind] ?? []),
        else: otherwise.flatMap((each) => each[kind] ?? []),
      })
      const [flowing, laid] = [part('flowing'), part('laid')]
      const holds = (each: typeof flowing) => each.then.length + each.else.length > 0
      if (!holds(laid)) return { flowing: node }
      return { ...(holds(flowing) && { flowing }), laid }
    }
    if (node.kind === 'each') {
      const parts = node.children.map(split)
      const laid = parts.flatMap((each) => each.laid ?? [])
      const flowing = parts.flatMap((each) => each.flowing ?? [])
      if (laid.length === 0) return { flowing: node }
      return {
        ...(flowing.length > 0 && { flowing: { ...node, children: flowing } }),
        laid: { ...node, children: laid },
      }
    }
    return isPinned(node, rootOf) ? { laid: node } : { flowing: node }
  }
  const flow: Node[] = []
  const pinned: (Laid & { order: number })[] = []
  for (const node of nodes) {
    const { flowing, laid } = split(node)
    if (laid) {
      const order = orderOf(laid, rootOf)
      pinned.push({ node: laid, order, behind: order < 0 || (order === 0 && flow.length === 0) })
    }
    if (flowing) flow.push(flowing)
  }
  return {
    flow,
    pinned: pinned
      .map((each, index) => ({ ...each, index }))
      .sort((one, other) => one.order - other.order || one.index - other.index),
  }
}

function isCentered(view: ir.View, axis: ir.Axis): boolean {
  if (view.kind === 'when')
    return [...view.then, ...view.else].some((child) => isCentered(child, axis))
  if (view.kind === 'each') return view.children.some((child) => isCentered(child, axis))
  return 'style' in view && view.style[axis] === 'center'
}

/** A view that says where it stands, where it left that to what holds it. */
function standing(view: ir.View, axis: ir.Axis, at: ir.Placement): ir.View {
  const all = (views: ir.View[]) => views.map((child) => standing(child, axis, at))
  if (view.kind === 'when') return { ...view, then: all(view.then), else: all(view.else) }
  if (view.kind === 'each') return { ...view, children: all(view.children) }
  const extent = EXTENTS[axis]
  return 'style' in view && view.style[axis] === undefined && view.style[extent] !== 'fill'
    ? { ...view, style: { ...view.style, [axis]: at } }
    : view
}

/**
 * A box around a component, which stands and is sized as the style that the component was given
 * says. Along an axis, the component is as large as the box where the box is told its size, as
 * large as it needs where the box is told where to stand, and has the room of the box otherwise.
 */
export function boxAround(element: ElementReader): ir.Stack {
  const { room } = element
  const whole = element.peek('whole')
  const all = whole?.kind === 'literal' ? String(whole.value) : ''
  const sides = { width: ['pinLeft', 'pinRight'], height: ['pinTop', 'pinBottom'] } as const
  const told = (name: string) => element.peek(name) !== undefined
  const sized = (['width', 'height'] as const).filter(
    (axis) =>
      told(axis) ||
      all.includes(axis) ||
      sides[axis].every(told) ||
      (told('grows') && room[axis] === 'flex'),
  )
  const style = element.box()
  const offer = (axis: 'width' | 'height', stands: ir.Placement | undefined): Offer => {
    if (sized.includes(axis)) return { size: 'fill' }
    const given = room[axis]
    const isOver = typeof given === 'object' && 'over' in given
    return stands !== undefined || isOver ? 'content' : given
  }
  const children = element.children({
    width: offer('width', style.horizontal),
    height: offer('height', style.vertical),
  })
  return { kind: 'stack', axis: 'vertical', spacing: 0, children, style, span: element.span }
}

export function flexBox(element: ElementReader): ir.Stack {
  const style = element.box()
  return { ...flexed(element, style), style }
}
