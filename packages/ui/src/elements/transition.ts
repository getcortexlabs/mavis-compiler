import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

const TRANSITIONS = ['fade', 'slide', 'scale'] as const satisfies readonly ir.Transition[]

/** `<Transition name="slide">` around a condition: the views of its branches come and go animated. */
export function transition(element: ElementReader): ir.View | undefined {
  const name = element.constant('name', TRANSITIONS) ?? 'fade'
  const [only, ...others] = element.nodes()
  if (only?.kind !== 'when' || others.length) {
    element.refuse(
      'unsupported-transition',
      'A <Transition> holds one condition, as a v-if with its v-else, or {open && <Card />}',
    )
    return undefined
  }
  const view = element.stead(only, element.room)
  if (view?.kind !== 'when') return view
  const animated = (when: ir.When): ir.When => {
    const [next] = when.else
    const chained = next?.kind === 'when' && when.else.length === 1
    return { ...when, transition: name, else: chained ? [animated(next)] : when.else }
  }
  return animated(view)
}
