import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import type { Room } from './room.js'

const ROOMS: Record<ir.Axis, Room> = {
  vertical: { width: 'room', height: 'content' },
  horizontal: { width: 'content', height: 'room' },
}

const ALONG = {
  vertical: { size: 'height', alignment: 'verticalAlignment' },
  horizontal: { size: 'width', alignment: 'horizontalAlignment' },
} as const

export function stackLayout(element: ElementReader, direction?: ir.Axis): ir.Stack {
  const axis = direction ?? element.constant('axis', ['vertical', 'horizontal']) ?? 'vertical'
  const { size, alignment } = ALONG[axis]
  const stands = element.declared[alignment]
  if (element.declared[size] !== undefined && (stands === 'center' || stands === 'end')) {
    element.refuse(
      'unsupported-style',
      `A Stack with a ${size} that is told where to stand holds its children there too, which is not supported yet: leave out its ${size} or its ${alignment}`,
    )
  }
  const gap = element.written('spacing') ?? '0'
  const spacing = Number(gap)
  if (!/^\d+(?:\.\d+)?$/.test(gap) || !Number.isFinite(spacing))
    element.refuse('unsupported-layout', 'Stack spacing needs a nonnegative number of points')
  return {
    kind: 'stack',
    axis,
    spacing,
    style: element.box(),
    children: element.children(ROOMS[axis]),
    span: element.span,
  }
}
