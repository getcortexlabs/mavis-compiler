import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function switchElement(element: ElementReader): ir.Toggle | undefined {
  const on = element.model('boolean')
  const style = element.box()
  return on && { kind: 'toggle', on, style, span: element.span }
}
