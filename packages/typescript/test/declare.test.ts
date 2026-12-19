import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  accept,
  arrayOf,
  component,
  declare,
  declareFunction,
  double,
  local,
  model,
  object,
  objectOf,
  variable,
} from '../../../test/support/ir.js'
import { reached, type SharedModel } from '../src/index.js'

describe('the shared models that components hold', () => {
  const shared = (...models: ir.Model[]): SharedModel[] =>
    models.map((model) => ({ model, diagnostics: [] }))
  const names = (found: SharedModel[]) => found.map(({ model }) => model.name)
  const owner = model('Owner', { name: 'string' })
  const pet = model('Pet', { name: 'string', owner: objectOf('Owner') })
  const vet = model('Vet', { name: 'string' })

  it('are the ones a declaration names, in an array too', () => {
    const kennel = component({ props: [accept('pets', arrayOf(objectOf('Vet')))] })
    expect(names(reached(shared(owner, pet, vet), [kennel]))).toEqual(['Vet'])
  })

  it('are the ones an expression makes or a variable holds', () => {
    const made = declare('weight', double(0))
    const keep = declareFunction('keep', {
      body: [
        variable('held', object('Vet', {})),
        variable('other', local('held', objectOf('Owner'))),
      ],
    })
    const kennel = component({ state: [made], functions: [keep] })
    expect(names(reached(shared(owner, pet, vet), [kennel]))).toEqual(['Owner', 'Vet'])
  })

  it('bring along the models that their fields hold', () => {
    const kennel = component({ props: [accept('pet', objectOf('Pet'))] })
    expect(names(reached(shared(owner, pet, vet), [kennel]))).toEqual(['Owner', 'Pet'])
  })

  it('leave out one that a component hides behind a model of its own', () => {
    const kennel = component({
      models: [model('Pet', { vet: objectOf('Vet') })],
      props: [accept('pet', objectOf('Pet'))],
    })
    expect(names(reached(shared(owner, pet, vet), [kennel]))).toEqual(['Vet'])
  })
})
