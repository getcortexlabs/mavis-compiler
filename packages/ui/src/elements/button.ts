import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { flexed } from './flex.js'
import type { ElementReader } from './reader.js'

export function button(element: ElementReader): ir.Button {
  return {
    kind: 'button',
    ...(element.history && { history: element.history }),
    ...element.disabled(),
    label: ir.interpolate([element.attribute('text') ?? ir.text('')]),
    action: element.event('click') ?? [],
    style: element.box(),
    span: element.span,
  }
}

/** What a Pressable of React Native holds, laid out in all the room the Pressable has. */
function laid(element: ElementReader, style: ir.Style): ir.Stack {
  const has = (extent: 'width' | 'height') =>
    style[extent] !== undefined || style.measured?.[extent] !== undefined
  return {
    ...flexed(element, style),
    style: { ...(has('width') && { width: 'fill' }), ...(has('height') && { height: 'fill' }) },
  }
}

export function pressable(element: ElementReader): ir.Pressable {
  const style = element.box()
  const children = element.flexes
    ? [laid(element, style)]
    : element.children({
        width: 'room',
        height: element.writtenTag && style.height === 'fill' ? 'room' : 'content',
      })
  if (!children.length) element.refuse('unsupported-layout', 'A Pressable needs content')
  const disabled = element.disabled()
  return {
    kind: 'pressable',
    ...(element.menu && { menu: element.menu }),
    ...(element.preparation && { preparation: element.preparation }),
    children,
    ...disabled,
    ...(element.flexes && disabled.disabled && { undimmed: true as const }),
    action: element.event('click') ?? [],
    style,
    span: element.span,
  }
}
