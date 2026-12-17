import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import type { Room } from './room.js'

const ROOMS: Record<ir.Axis, Room> = {
  vertical: { width: 'room', height: 'content' },
  horizontal: { width: 'content', height: 'room' },
}

/** A scroll viewport needs a bounded extent along its scroll axis. */
export function scrollView(element: ElementReader): ir.Scroll | undefined {
  const axis = element.constant('axis', ['vertical', 'horizontal']) ?? 'vertical'
  const indicators =
    element.writtenTag === 'ScrollView' ? element.boolean('scrollBarIndicatorVisible') : undefined
  const pageScroll = element.pageScroll
  const boundary =
    pageScroll && element.writtenTag === 'ScrollView'
      ? element.attribute('mvStatusBoundary')
      : undefined
  if (boundary && boundary.type.kind !== 'double' && boundary.type.kind !== 'integer')
    element.refuse('unsupported-layout', 'The status bar threshold must be numeric')
  if (pageScroll && axis !== 'vertical')
    element.refuse('unsupported-layout', 'Page scroll restoration needs a vertical ScrollView')
  const style = element.box()
  const extent = axis === 'vertical' ? 'height' : 'width'
  const [content, ...others] = element.nodes()
  if (style[extent] === undefined) {
    element.refuse(
      'unsupported-layout',
      `A Scroll needs a ${extent} of its own where it is, since what it holds has none to give it: make it what a Screen holds, put it in a * ${axis === 'vertical' ? 'row' : 'column'} or give it a ${extent}`,
    )
  }
  for (const other of others) {
    element.report({
      code: 'unexpected-children',
      message: 'A Scroll holds one element: put these in a layout',
      span: other.span,
    })
  }
  const held = content && element.place(content, ROOMS[axis])
  return (
    held && {
      kind: 'scroll',
      axis,
      ...(indicators !== undefined && { indicators }),
      ...(pageScroll && { pageScroll }),
      ...(boundary && { statusBoundary: boundary }),
      content: held,
      style,
      span: element.span,
    }
  )
}
