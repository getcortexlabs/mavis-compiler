import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

/**
 * A deck of views, one for each of its `ids` in their order, of which `shown` names the one that
 * is shown. Each has all the room of the deck.
 */
export function deck(element: ElementReader): ir.View | undefined {
  const shown = element.attribute('shown')
  const ids = element.attribute('ids')
  const views = element.children({ width: { size: 'fill' }, height: { size: 'fill' } })
  const names =
    ids?.kind === 'array'
      ? ids.elements.flatMap((id) => (id.kind === 'literal' ? [String(id.value)] : []))
      : []
  if (!shown || names.length !== views.length) {
    element.refuse('unsupported-element', 'A deck holds one view for each of its ids')
    return undefined
  }
  return {
    kind: 'deck',
    shown,
    items: views.map((content, index) => ({ id: names[index]!, content })),
    span: element.span,
  }
}
