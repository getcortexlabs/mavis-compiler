import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  arrayOf,
  assign,
  barItem,
  button,
  call,
  compare,
  component,
  declare,
  declareFunction,
  derive,
  double,
  fold,
  giveBack,
  invoke,
  local,
  raise,
  screen,
  show,
  span,
  stack,
  state,
  text,
  traverse,
  variable,
  watch,
} from '../../../test/support/ir.js'
import { changingReads } from '../src/index.js'

const count = state('count')
const result = { kind: 'double' } as const

const next = declareFunction('next', {
  result,
  body: [assign(count, '+=', double(1)), giveBack(count)],
})
const through = declareFunction('through', { result, body: [giveBack(invoke('next', []))] })
const twice = declareFunction('twice', {
  result,
  body: [variable('sum', count, true), assign(local('sum'), '+=', count), giveBack(local('sum'))],
})

function refused(parts: Partial<ir.Component>): string[] {
  const functions = [next, through, twice, ...(parts.functions ?? [])]
  return changingReads(component({ ...parts, functions })).map(({ message }) => message)
}

const changes = (name: string) =>
  `${name} changes state, so it cannot be called where a value is only read`

describe('reads', () => {
  it('lets a function that changes nothing but its own variables be called anywhere', () => {
    const shown = text(ir.interpolate([invoke('twice', [])]))
    expect(refused({ computed: [derive('double', invoke('twice', []))], view: shown })).toEqual([])
  })

  it('refuses a computed value, a source or a view that would change state', () => {
    expect(refused({ computed: [derive('fresh', invoke('next', []))] })).toEqual([changes('next')])
    expect(refused({ watchers: [watch({ source: invoke('next', []) })] })).toEqual([
      changes('next'),
    ])
    expect(refused({ view: stack(text(ir.interpolate([invoke('next', [])]))) })).toEqual([
      changes('next'),
    ])
  })

  it('refuses it in the title of a screen and in what an item of its bar is called', () => {
    const fresh = ir.interpolate([invoke('next', [])])
    expect(refused({ view: screen(stack(), fresh) })).toEqual([changes('next')])
    expect(refused({ view: screen(stack(), 'Home', barItem({ label: fresh })) })).toEqual([
      changes('next'),
    ])
    const condition = compare(invoke('next', []), '>', double(1))
    const under: ir.BarWhen = { kind: 'when', condition, then: [], else: [], span }
    expect(refused({ view: screen(stack(), 'Home', under) })).toEqual([changes('next')])
    const pressed = barItem({ label: ir.text('Next'), action: [call('next')] })
    expect(refused({ view: screen(stack(), 'Home', pressed) })).toEqual([])
  })

  it('sees a change made by a function that the one called calls', () => {
    expect(refused({ computed: [derive('fresh', invoke('through', []))] })).toEqual([
      changes('through'),
    ])
  })

  it('refuses it in the function given to an array method, wherever that is', () => {
    const sizes = state('sizes', arrayOf('double'))
    const fresh = traverse('map', { of: sizes, item: 'size', body: invoke('next', []) })
    const store = declareFunction('store', { body: [assign(sizes, '=', fresh)] })
    const summed = fold({
      of: sizes,
      initial: double(0),
      total: 'sum',
      item: 'size',
      body: invoke('next', []),
    })
    expect(refused({ computed: [derive('sum', summed)] })).toEqual([changes('next')])
    expect(refused({ state: [declare('count', double(0))], functions: [store] })).toEqual([
      changes('next'),
    ])
  })

  it('leaves a handler free to call what it likes', () => {
    const bump = button('Next', call('next'), assign(count, '=', invoke('through', [])))
    const guarded = traverse('some', {
      of: state('sizes', arrayOf('double')),
      item: 'size',
      body: compare(local('size'), '>', invoke('twice', [])),
    })
    const check = declareFunction('check', { body: [variable('any', guarded)] })
    expect(refused({ functions: [check], view: bump })).toEqual([])
  })

  it('refuses a function that raises an event as one that changes state', () => {
    const tell = declareFunction('tell', { result, body: [raise('told'), giveBack(count)] })
    const twiceTold = declareFunction('twiceTold', { result, body: [giveBack(invoke('tell', []))] })
    const raises = (name: string) =>
      `${name} raises an event, so it cannot be called where a value is only read`
    expect(refused({ functions: [tell], computed: [derive('told', invoke('tell', []))] })).toEqual([
      raises('tell'),
    ])
    expect(
      refused({
        functions: [tell, twiceTold],
        view: show('Tile', { size: invoke('twiceTold', []) }),
      }),
    ).toEqual([raises('twiceTold')])
  })
})
