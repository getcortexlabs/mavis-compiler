import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  append,
  arrayOf,
  assign,
  button,
  choose,
  compare,
  component,
  concat,
  declare,
  declareFunction,
  giveBack,
  handle,
  invoke,
  lengthOf,
  list,
  literal,
  local,
  member,
  object,
  objectOf,
  parameter,
  prop,
  remove,
  show,
  stack,
  state,
  traverse,
  variable,
} from '../../../test/support/ir.js'
import { sharedArrays } from '../src/index.js'

const names = state('names', arrayOf('string'))
const kept = state('kept', arrayOf('string'))
const ana = literal('Ana', 'string')
const grow = button('Grow', append(names, ana))

function refused(parts: Partial<ir.Component>): string[] {
  return sharedArrays([component(parts)]).map(({ code }) => code)
}

describe('arrays', () => {
  it('lets one be stored again in a component that changes none in place', () => {
    const copy = declareFunction('copy', { body: [assign(kept, '=', names)] })
    expect(refused({ functions: [copy] })).toEqual([])
  })

  it('refuses to store one that is already held once any is changed in place', () => {
    const copy = declareFunction('copy', { body: [assign(kept, '=', names)] })
    expect(refused({ functions: [copy], view: grow })).toEqual(['unsupported-sharing'])
  })

  it('takes one that is written where it is stored, whichever branch writes it', () => {
    const ready = state('ready', 'boolean')
    const reset = declareFunction('reset', {
      body: [
        assign(kept, '=', list([ana], 'string')),
        assign(kept, '=', choose(ready, list([], 'string'), list([ana], 'string'))),
      ],
    })
    expect(refused({ functions: [reset], view: grow })).toEqual([])
    const either = assign(kept, '=', choose(ready, list([], 'string'), names))
    expect(
      refused({ functions: [declareFunction('either', { body: [either] })], view: grow }),
    ).toEqual(['unsupported-sharing'])
  })

  it('looks inside the arrays and the objects that hold one, once for each statement', () => {
    const rows = state('rows', arrayOf(arrayOf('string')))
    const group = state('group', objectOf('Group'))
    const pair: ir.ArrayLiteral = {
      kind: 'array',
      elements: [names, kept],
      type: arrayOf(arrayOf('string')),
    }
    const body = [
      append(rows, local('given', arrayOf('string'))),
      assign(rows, '=', pair),
      assign(group, '=', object('Group', { names })),
      assign(member(group, 'names', arrayOf('string')), '=', list([], 'string')),
    ].map((statement, line) => ({
      ...statement,
      span: { ...statement.span, start: { line, column: 1 } },
    }))
    const keep = declareFunction('keep', {
      parameters: [parameter('given', arrayOf('string'))],
      body,
    })
    const lines = sharedArrays([component({ functions: [keep] })]).map(
      ({ span }) => span.start.line,
    )
    expect(lines).toEqual([0, 1, 2])
  })

  it('takes what a method or a spread makes as new', () => {
    const long = compare(lengthOf(local('name', 'string')), '>', literal(3, 'double'))
    const store = declareFunction('store', {
      body: [
        assign(kept, '=', traverse('filter', { of: names, item: 'name', body: long })),
        assign(kept, '=', concat([names, list([ana], 'string')], 'string')),
      ],
    })
    expect(refused({ functions: [store], view: grow })).toEqual([])
  })

  it('counts taking elements out as a change in place', () => {
    const copy = declareFunction('copy', { body: [assign(kept, '=', names)] })
    const shrink = button('Shrink', remove(names, literal(0, 'double'), literal(1, 'double')))
    expect(refused({ functions: [copy], view: shrink })).toEqual(['unsupported-sharing'])
  })

  it('refuses a variable that would be a second name for an array', () => {
    const alias = declareFunction('alias', { body: [variable('same', names)] })
    expect(refused({ functions: [alias], view: grow })).toEqual(['unsupported-sharing'])
  })

  it('lets a variable hand on the array it made, unless it is read again', () => {
    const made = variable('made', concat([names], 'string'), true)
    const held = local('made', arrayOf('string'))
    const handOn = [made, append(held, ana), assign(kept, '=', held)]
    expect(refused({ functions: [declareFunction('run', { body: handOn })], view: grow })).toEqual(
      [],
    )
    const keep = [...handOn, append(held, ana)]
    expect(refused({ functions: [declareFunction('run', { body: keep })], view: grow })).toEqual([
      'unsupported-sharing',
    ])
  })

  it('follows an array through the function that gives it back', () => {
    const type = arrayOf('string')
    const made = variable('made', concat([names], 'string'))
    const functions = [
      declareFunction('copied', { result: type, body: [made, giveBack(local('made', type))] }),
      declareFunction('same', { result: type, body: [giveBack(names)] }),
      declareFunction('passed', {
        parameters: [parameter('given', type)],
        result: type,
        body: [giveBack(local('given', type))],
      }),
    ]
    const stored = (name: string) =>
      refused({
        functions: [
          ...functions,
          declareFunction('run', { body: [assign(kept, '=', invoke(name, [], type))] }),
        ],
        view: grow,
      })
    expect(stored('copied')).toEqual([])
    expect(stored('same')).toEqual(['unsupported-sharing'])
    expect(stored('passed')).toEqual(['unsupported-sharing'])
  })

  it('does not mind an array that is only read', () => {
    const count = declare('count', { kind: 'length', of: names, type: { kind: 'integer' } })
    expect(refused({ state: [count], view: grow })).toEqual([])
  })

  it('counts a change made in place by any component of the module', () => {
    const given = prop('given', arrayOf('string'))
    const picked = local('picked', arrayOf('string'))
    const storing = [
      component({ functions: [declareFunction('keep', { body: [assign(kept, '=', given)] })] }),
      component({
        view: show('Other', {}, handle('picked', ['picked'], assign(kept, '=', picked))),
      }),
      component({ view: show('Other', { names: kept }) }),
    ]
    const shared = (other: Partial<ir.Component>) =>
      storing.map((keeping) =>
        sharedArrays([keeping, component({ name: 'Other', ...other })]).map(({ code }) => code),
      )
    expect(shared({})).toEqual([[], [], []])
    expect(shared({ view: stack(grow) })).toEqual([
      ['unsupported-sharing'],
      ['unsupported-sharing'],
      [],
    ])
  })
})
