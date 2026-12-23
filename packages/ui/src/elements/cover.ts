import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import { SCREEN } from './room.js'

const ARRIVALS = ['none', 'slide', 'fade'] as const

/**
 * What a frontend shows over the whole screen while `open` holds, as a modal of React Native is.
 * What it holds has the screen for room, whatever holds the cover.
 */
export function cover(element: ElementReader): ir.View | undefined {
  const open = element.attribute('open') ?? {
    kind: 'literal',
    value: true,
    type: { kind: 'boolean' },
  }
  const clear = element.boolean('clear') === true
  const told = element.written('arrives') ?? 'none'
  const arrives = ARRIVALS.find((each) => each === told)
  const dismiss = element.event('dismiss') ?? []
  const children = element.children(SCREEN)
  if (!arrives) {
    element.refuse('unsupported-value', `A cover arrives with ${ARRIVALS.join(', ')}`)
    return undefined
  }
  return { kind: 'cover', open, clear, arrives, dismiss, children, span: element.span }
}
