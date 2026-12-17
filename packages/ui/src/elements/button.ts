import * as ir from '@rafaelaugusto/mavis-compiler-ir'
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

export function pressable(element: ElementReader): ir.Pressable {
  const children = element.children({ width: 'room', height: 'content' })
  if (!children.length) element.refuse('unsupported-layout', 'A Pressable needs content')
  return {
    kind: 'pressable',
    children,
    ...element.disabled(),
    action: element.event('click') ?? [],
    style: element.box(),
    span: element.span,
  }
}
