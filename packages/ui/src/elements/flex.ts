import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import type { Room } from './room.js'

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
  const children = element.children(room)
  const usual = stands === 'stretch' ? 'start' : stands
  const isMixed = usual !== 'center' && children.some((child) => isCentered(child, across))
  return {
    kind: 'stack',
    axis,
    spacing,
    ...(isBounded && distribution && { distribution }),
    ...(hugs && { align: isMixed ? 'center' : usual }),
    children: isMixed ? children.map((child) => standing(child, across, usual)) : children,
    span: element.span,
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

export function flexBox(element: ElementReader): ir.Stack {
  const style = element.box()
  return { ...flexed(element, style), style }
}
