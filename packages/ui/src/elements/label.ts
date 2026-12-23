import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function label(element: ElementReader): ir.Text {
  const lines = element.count('lines')
  return {
    kind: 'text',
    content: ir.interpolate([element.attribute('text') ?? ir.text('')]),
    alignment: element.textAlignment(),
    wraps: element.wraps() && lines !== 1,
    ...(lines !== undefined && lines > 1 && { lines }),
    style: element.box(),
    span: element.span,
  }
}
