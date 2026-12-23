import { expect, it } from 'vitest'
import { component, show, stack } from '../../../test/support/ir.js'
import { IR_VERSION, withFreeNames, type Instance, type Module } from '../src/index.js'

const module = (...names: string[]): Module => ({
  version: IR_VERSION,
  models: [],
  components: [
    component({ name: 'App', view: stack(...names.map((name) => show(name))) }),
    ...names.map((name) => component({ name })),
  ],
})

const shown = ({ components }: Module) =>
  (components[0]!.view as { children: Instance[] }).children.map((each) => each.component)

it('names a component that a target cannot name as it is, wherever it is shown', () => {
  const authored = module('Button', 'Card')
  const [renamed, options] = withFreeNames(
    authored,
    { app: { root: 'Button' } },
    new Set(['Button']),
  )
  expect(renamed.components.map(({ name }) => name)).toEqual(['App', 'ButtonView', 'Card'])
  expect(shown(renamed)).toEqual(['ButtonView', 'Card'])
  expect(options.app.root).toBe('ButtonView')
  expect(shown(authored)).toEqual(['Button', 'Card'])
})

it('takes a name that nothing of the app has', () => {
  const [renamed] = withFreeNames(module('Text', 'TextView'), {}, new Set(['Text']))
  expect(shown(renamed)).toEqual(['TextView2', 'TextView'])
})

it('leaves a module whose names are free as it is', () => {
  const authored = module('Card')
  expect(withFreeNames(authored, {}, new Set(['Button']))[0]).toBe(authored)
})
