import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function label(element: ElementReader): ir.Text {
  return {
    kind: 'text',
    content: ir.interpolate([element.attribute('text') ?? ir.text('')]),
    alignment: element.textAlignment(),
    wraps: element.wraps(),
    style: element.box(),
    span: element.span,
  }
}
