import { describe, expect, it } from 'vitest'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  abs,
  accept,
  append,
  arithmetic,
  arrayOf,
  assign,
  barItem,
  button,
  call,
  compare,
  component,
  computed,
  concat,
  declare,
  declareFunction,
  derive,
  double,
  each,
  effect,
  event,
  fixed,
  fold,
  giveBack,
  handle,
  input,
  integer,
  invoke,
  isNaN,
  lengthOf,
  list,
  literal,
  local,
  member,
  model,
  navigation,
  object,
  objectOf,
  parameter,
  parse,
  prop,
  raise,
  remove,
  round,
  screen,
  search,
  sequence,
  show,
  span,
  stack,
  state,
  text,
  toDouble,
  traverse,
  variable,
  watch,
} from '../../../test/support/ir.js'
import { narrowIntegers } from '../src/index.js'

const narrowAll = (components: ir.Component[]) =>
  narrowIntegers({ models: [], components }).components
const narrow = (node: ir.Component) => narrowAll([node])[0]!

function run(...body: ir.Statement[]): ir.FunctionDeclaration {
  return declareFunction('run', { body })
}

function kinds(declared: { name: string; type: ir.Type }[]): Record<string, string> {
  const show = (type: ir.Type): string =>
    type.kind === 'array' ? `[${show(type.element)}]` : type.kind
  return Object.fromEntries(declared.map(({ name, type }) => [name, show(type)]))
}

describe('state', () => {
  it('holds a counter as an integer everywhere it is used', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(0))],
        functions: [run(assign(state('count'), '+=', double(1)))],
        view: text(ir.interpolate([ir.text('Count: '), state('count')])),
      }),
    )
    expect(narrowed.state).toEqual([declare('count', integer(0))])
    expect(narrowed.functions).toEqual([run(assign(state('count', 'integer'), '+=', integer(1)))])
    expect(narrowed.view).toEqual(
      text(ir.interpolate([ir.text('Count: '), state('count', 'integer')])),
    )
  })

  it('keeps a double when the state is divided', () => {
    const original = component({
      state: [declare('half', double(8))],
      functions: [run(assign(state('half'), '/=', double(2)))],
    })
    expect(narrow(original)).toEqual(original)
  })

  it('keeps a double when a value has a fraction', () => {
    const original = component({
      state: [declare('price', double(0))],
      functions: [run(assign(state('price'), '=', double(9.5)))],
    })
    expect(narrow(original)).toEqual(original)
  })

  it('follows a double through the states it is assigned to', () => {
    const narrowed = narrow(
      component({
        state: [declare('first', double(0)), declare('second', double(0))],
        functions: [
          run(
            assign(state('first'), '=', state('second')),
            assign(state('second'), '=', arithmetic(state('second'), '/', double(2))),
          ),
        ],
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ first: 'double', second: 'double' })
  })

  it('counts a write made from the view', () => {
    const narrowed = narrow(
      component({
        state: [declare('ratio', double(1))],
        view: button('Halve', assign(state('ratio'), '/=', double(2))),
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ ratio: 'double' })
  })

  it('counts a write made from the bar of a screen, and types what the bar shows', () => {
    const halve = barItem({ action: [assign(state('ratio'), '/=', double(2))] })
    const add = barItem({ action: [assign(state('count'), '+=', double(1))] })
    const many: ir.BarWhen = {
      kind: 'when',
      condition: compare(state('count'), '>', double(9)),
      then: [add],
      else: [],
      span,
    }
    const narrowed = narrow(
      component({
        state: [declare('ratio', double(1)), declare('count', double(0))],
        view: navigation(screen(stack(), ir.interpolate([state('count')]), halve, many)),
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ ratio: 'double', count: 'integer' })
    expect(narrowed.view).toMatchObject({
      root: {
        bar: {
          title: { parts: [{ type: { kind: 'integer' } }] },
          items: [{}, { condition: { left: state('count', 'integer'), right: integer(9) } }],
        },
      },
    })
  })

  it('converts an integer where it meets a double', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(2)), declare('total', double(0.5))],
        functions: [
          run(
            assign(state('total'), '=', arithmetic(state('total'), '*', state('count'))),
            assign(state('total'), '=', arithmetic(state('count'), '+', double(1))),
            assign(state('total'), '+=', double(1)),
          ),
        ],
      }),
    )
    const count = state('count', 'integer')
    expect(narrowed.functions[0]!.body).toEqual([
      assign(state('total'), '=', arithmetic(state('total'), '*', toDouble(count))),
      assign(state('total'), '=', toDouble(arithmetic(count, '+', integer(1), 'integer'))),
      assign(state('total'), '+=', double(1)),
    ])
  })
})

describe('computed values', () => {
  it('holds an integer when what it is derived from is one', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(1))],
        computed: [
          derive('twice', arithmetic(state('count'), '*', double(2))),
          derive('half', arithmetic(state('count'), '/', double(2))),
        ],
      }),
    )
    const count = state('count', 'integer')
    expect(narrowed.computed).toEqual([
      derive('twice', arithmetic(count, '*', integer(2), 'integer')),
      derive('half', arithmetic(toDouble(count), '/', double(2))),
    ])
  })

  it('makes a double of the state it is assigned to', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(1)), declare('shown', double(0))],
        computed: [derive('half', arithmetic(state('count'), '/', double(2)))],
        functions: [run(assign(state('shown'), '=', computed('half')))],
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ count: 'integer', shown: 'double' })
  })
})

describe('comparisons', () => {
  it('compares integers as integers and anything else as doubles', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(1)), declare('ratio', double(0.5))],
        computed: [
          derive('isFirst', compare(state('count'), '==', double(1))),
          derive('isOver', compare(state('count'), '>', state('ratio'))),
        ],
      }),
    )
    const count = state('count', 'integer')
    expect(narrowed.computed.map(({ value }) => value)).toEqual([
      compare(count, '==', integer(1)),
      compare(toDouble(count), '>', state('ratio')),
    ])
  })

  it('counts a length as an integer and converts it next to a double', () => {
    const names = state('names', arrayOf('string'))
    const narrowed = narrow(
      component({
        state: [declare('names', list([], 'string'))],
        computed: [
          derive('next', arithmetic(lengthOf(names), '+', double(1))),
          derive('share', arithmetic(double(1), '/', lengthOf(names))),
        ],
      }),
    )
    expect(narrowed.computed).toEqual([
      derive('next', arithmetic(lengthOf(names), '+', integer(1), 'integer')),
      derive('share', arithmetic(double(1), '/', toDouble(lengthOf(names)))),
    ])
  })
})

describe('arrays', () => {
  it('holds integers when every element it is given is one', () => {
    const narrowed = narrow(
      component({
        state: [declare('sizes', list([double(1), double(2)]))],
        functions: [run(append(state('sizes', arrayOf('double')), double(3)))],
      }),
    )
    const sizes = state('sizes', arrayOf('integer'))
    expect(narrowed.state).toEqual([declare('sizes', list([integer(1), integer(2)], 'integer'))])
    expect(narrowed.functions).toEqual([run(append(sizes, integer(3)))])
  })

  it('holds doubles once one element has a fraction', () => {
    const original = component({
      state: [declare('prices', list([double(1), double(2)]))],
      functions: [run(append(state('prices', arrayOf('double')), double(2.5)))],
    })
    expect(narrow(original)).toEqual(original)
  })

  it('converts every element of an integer array given to a double one', () => {
    const narrowed = narrow(
      component({
        state: [declare('sizes', list([double(1)])), declare('prices', list([double(0.5)]))],
        functions: [
          run(assign(state('prices', arrayOf('double')), '=', state('sizes', arrayOf('double')))),
        ],
      }),
    )
    expect(narrowed.functions).toEqual([
      run(
        assign(
          state('prices', arrayOf('double')),
          '=',
          toDouble(state('sizes', arrayOf('integer')), arrayOf('double')),
        ),
      ),
    ])
  })
})

describe('locals', () => {
  it('gives an item the type of the array and counts positions in integers', () => {
    const narrowed = narrow(
      component({
        state: [declare('sizes', list([double(1)])), declare('prices', list([double(0.5)]))],
        view: stack(
          each({
            items: state('sizes', arrayOf('double')),
            item: 'size',
            index: 'position',
            children: [text(ir.interpolate([local('size'), local('position', 'integer')]))],
          }),
          each({
            items: state('prices', arrayOf('double')),
            item: 'size',
            children: [text(ir.interpolate([local('size')]))],
          }),
        ),
      }),
    )
    expect(narrowed.view).toEqual(
      stack(
        each({
          items: state('sizes', arrayOf('integer')),
          item: 'size',
          index: 'position',
          children: [
            text(ir.interpolate([local('size', 'integer'), local('position', 'integer')])),
          ],
        }),
        each({
          items: state('prices', arrayOf('double')),
          item: 'size',
          children: [text(ir.interpolate([local('size')]))],
        }),
      ),
    )
  })

  it('counts what an item is added to', () => {
    const narrowed = narrow(
      component({
        state: [
          declare('prices', list([double(0.5)])),
          declare('total', double(0)),
          declare('picked', double(0)),
        ],
        view: each({
          items: state('prices', arrayOf('double')),
          item: 'price',
          index: 'position',
          children: [
            button(
              'Add',
              assign(state('total'), '+=', local('price')),
              assign(state('picked'), '=', local('position', 'integer')),
            ),
          ],
        }),
      }),
    )
    expect(kinds(narrowed.state)).toEqual({
      prices: '[double]',
      total: 'double',
      picked: 'integer',
    })
  })

  it('gives the values of a watcher the type of what it watches', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(0)), declare('last', double(0))],
        watchers: [
          watch({
            source: state('count'),
            value: 'value',
            previous: 'previous',
            body: [assign(state('last'), '=', local('previous'))],
          }),
        ],
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ count: 'integer', last: 'integer' })
    expect(narrowed.watchers[0]!.body).toEqual([
      assign(state('last', 'integer'), '=', local('previous', 'integer')),
    ])
  })
})

describe('functions', () => {
  const add = (amount: ir.Expression, body: ir.Statement[] = []) =>
    component({
      state: [declare('count', double(0))],
      functions: [
        declareFunction('add', {
          parameters: [parameter('amount')],
          body: [assign(state('count'), '+=', local('amount')), ...body],
        }),
        run(call('add', amount)),
      ],
    })

  it('holds a parameter as an integer when every argument is one', () => {
    const narrowed = narrow(add(double(2)))
    expect(narrowed.functions).toEqual([
      declareFunction('add', {
        parameters: [parameter('amount', 'integer')],
        body: [assign(state('count', 'integer'), '+=', local('amount', 'integer'))],
      }),
      run(call('add', integer(2))),
    ])
  })

  it('lets one argument with a fraction widen the parameter and what it is added to', () => {
    const narrowed = narrow(add(double(0.5), [call('add', double(1))]))
    expect(kinds(narrowed.state)).toEqual({ count: 'double' })
    expect(kinds(narrowed.functions[0]!.parameters)).toEqual({ amount: 'double' })
    expect(narrowed.functions[0]!.body.at(-1)).toEqual(call('add', double(1)))
  })

  it('gives a result the type of everything that is returned', () => {
    const twice = (factor: number) =>
      declareFunction('twice', {
        parameters: [parameter('value')],
        result: { kind: 'double' },
        body: [giveBack(arithmetic(local('value'), '*', double(factor)))],
      })
    const using = (declaration: ir.FunctionDeclaration) =>
      narrow(
        component({
          state: [declare('count', double(1))],
          functions: [
            declaration,
            run(assign(state('count'), '=', invoke('twice', [state('count')]))),
          ],
        }),
      )

    const whole = using(twice(2))
    expect(whole.functions[0]!.result).toEqual({ kind: 'integer' })
    expect(whole.functions[1]).toEqual(
      run(
        assign(
          state('count', 'integer'),
          '=',
          invoke('twice', [state('count', 'integer')], 'integer'),
        ),
      ),
    )

    const fractional = using(twice(1.5))
    expect(fractional.functions[0]!.result).toEqual({ kind: 'double' })
    expect(kinds(fractional.state)).toEqual({ count: 'double' })
  })
})

describe('objects', () => {
  const point = objectOf('Point')
  const models = [model('Point', { x: 'double', y: 'double' })]
  const origin = state('origin', point)
  const start = declare('origin', object('Point', { x: double(0), y: double(0) }))

  it('holds a field as an integer when every object is given one', () => {
    const narrowed = narrow(
      component({
        models,
        state: [start],
        functions: [run(assign(member(origin, 'x'), '+=', double(1)))],
      }),
    )
    expect(narrowed.models).toEqual([model('Point', { x: 'integer', y: 'integer' })])
    expect(narrowed.state[0]!.initial).toEqual(object('Point', { x: integer(0), y: integer(0) }))
    expect(narrowed.functions).toEqual([
      run(assign(member(origin, 'x', 'integer'), '+=', integer(1))),
    ])
  })

  it('decides each field of a model by itself, whichever object gives it a fraction', () => {
    const narrowed = narrow(
      component({
        models,
        state: [start, declare('total', double(0))],
        functions: [
          declareFunction('move', {
            parameters: [parameter('to', point)],
            body: [
              assign(member(local('to', point), 'y'), '=', double(0.5)),
              assign(state('total'), '=', member(origin, 'x')),
            ],
          }),
        ],
      }),
    )
    expect(narrowed.models).toEqual([model('Point', { x: 'integer', y: 'double' })])
    expect(kinds(narrowed.state)).toEqual({ origin: 'object', total: 'integer' })
    expect(narrowed.state[0]!.initial).toEqual(object('Point', { x: integer(0), y: double(0) }))
  })
})

describe('counts', () => {
  it('goes over whole numbers, whatever the count turns out to be', () => {
    const view = (count: ir.Expression, item: ir.Expression) =>
      each({ items: sequence(count), item: 'row', children: [text(ir.interpolate([item]))] })
    const narrowed = narrow(
      component({
        state: [declare('rows', double(3)), declare('half', double(1.5))],
        view: stack(view(state('rows'), local('row')), view(state('half'), local('row'))),
      }),
    )
    expect(narrowed.view).toEqual(
      stack(
        each({
          items: sequence(state('rows', 'integer'), 'integer'),
          item: 'row',
          children: [text(ir.interpolate([local('row', 'integer')]))],
        }),
        each({
          items: sequence(state('half'), 'integer'),
          item: 'row',
          children: [text(ir.interpolate([local('row', 'integer')]))],
        }),
      ),
    )
  })
})

describe('effects and inputs', () => {
  it('types what an effect assigns and what an input keeps', () => {
    const narrowed = narrow(
      component({
        models: [model('Form', { name: 'string', age: 'double' })],
        state: [
          declare('form', object('Form', { name: ir.text(''), age: double(30) })),
          declare('next', double(0)),
        ],
        effects: [
          effect(
            assign(
              state('next'),
              '=',
              arithmetic(member(state('form', objectOf('Form')), 'age'), '+', double(1)),
            ),
          ),
        ],
        view: input(member(state('form', objectOf('Form')), 'name', 'string')),
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ form: 'object', next: 'integer' })
    expect(narrowed.effects).toEqual([
      effect(
        assign(
          state('next', 'integer'),
          '=',
          arithmetic(
            member(state('form', objectOf('Form')), 'age', 'integer'),
            '+',
            integer(1),
            'integer',
          ),
        ),
      ),
    ])
  })
})

describe('variables', () => {
  const count = state('count', 'integer')

  it('holds what its first value is when it is given no other', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(1))],
        functions: [
          run(
            variable('next', arithmetic(state('count'), '+', double(1))),
            variable('half', arithmetic(local('next'), '/', double(2))),
            assign(state('count'), '=', local('next')),
          ),
        ],
      }),
    )
    const next = local('next', 'integer')
    expect(narrowed.functions[0]!.body).toEqual([
      variable('next', arithmetic(count, '+', integer(1), 'integer')),
      variable('half', arithmetic(toDouble(next), '/', double(2))),
      assign(count, '=', next),
    ])
  })

  it('holds an integer only when every value it is given later is one', () => {
    const narrowed = narrow(
      component({
        functions: [
          run(
            variable('whole', double(0), true),
            variable('part', double(0), true),
            assign(local('whole'), '+=', double(2)),
            assign(local('part'), '=', double(0.5)),
            assign(local('part'), '+=', local('whole')),
          ),
        ],
      }),
    )
    const whole = local('whole', 'integer')
    expect(narrowed.functions[0]!.body).toEqual([
      variable('whole', integer(0), true),
      variable('part', double(0), true),
      assign(whole, '+=', integer(2)),
      assign(local('part'), '=', double(0.5)),
      assign(local('part'), '+=', toDouble(whole)),
    ])
  })

  it('tells two variables of one name apart', () => {
    const branch = (value: ir.Expression): ir.Statement[] => [
      variable('step', double(1), true),
      assign(local('step'), '=', value),
    ]
    const narrowed = narrow(
      component({
        functions: [
          run({
            kind: 'if',
            condition: state('ready', 'boolean'),
            then: branch(double(2)),
            else: branch(double(2.5)),
            span,
          }),
        ],
      }),
    )
    expect(narrowed.functions[0]!.body).toEqual([
      {
        kind: 'if',
        condition: state('ready', 'boolean'),
        then: [
          variable('step', integer(1), true),
          assign(local('step', 'integer'), '=', integer(2)),
        ],
        else: branch(double(2.5)),
        span,
      },
    ])
  })
})

describe('array methods', () => {
  const sizes = state('sizes', arrayOf('integer'))
  const prices = state('prices', arrayOf('double'))
  const size = local('size', 'integer')
  const declared = [declare('sizes', list([double(1)])), declare('prices', list([double(9.5)]))]
  const derived = (value: ir.Expression) =>
    narrow(component({ state: declared, computed: [derive('made', value)] })).computed[0]!

  it('keeps integers through a filter and follows what a map makes of them', () => {
    const loose = { sizes: state('sizes', arrayOf('double')), size: local('size') }
    const big = derived(
      traverse('filter', {
        of: loose.sizes,
        item: 'size',
        body: compare(loose.size, '>', double(1)),
      }),
    )
    expect(big.type).toEqual(arrayOf('integer'))
    expect(big.value).toEqual(
      traverse('filter', { of: sizes, item: 'size', body: compare(size, '>', integer(1)) }),
    )

    const halves = derived(
      traverse('map', {
        of: loose.sizes,
        item: 'size',
        index: 'at',
        body: arithmetic(arithmetic(loose.size, '+', local('at', 'integer')), '/', double(2)),
      }),
    )
    expect(halves.type).toEqual(arrayOf('double'))
    expect(halves.value).toEqual(
      traverse('map', {
        of: sizes,
        item: 'size',
        index: 'at',
        body: arithmetic(
          toDouble(arithmetic(size, '+', local('at', 'integer'), 'integer')),
          '/',
          double(2),
        ),
      }),
    )
  })

  it('folds whole numbers into a whole one, from a whole number to start from', () => {
    const loose = { sizes: state('sizes', arrayOf('double')), size: local('size') }
    const sum = derived(
      fold({
        of: loose.sizes,
        initial: double(0),
        total: 'sum',
        item: 'size',
        body: arithmetic(local('sum'), '+', loose.size),
      }),
    )
    expect(sum.type).toEqual({ kind: 'integer' })
    expect(sum.value).toEqual(
      fold({
        of: sizes,
        initial: integer(0),
        total: 'sum',
        item: 'size',
        body: arithmetic(local('sum', 'integer'), '+', size, 'integer'),
      }),
    )
  })

  it('folds into a double once a step or the start has a fraction, and converts what is whole', () => {
    const loose = { sizes: state('sizes', arrayOf('double')), size: local('size') }
    const halved = derived(
      fold({
        of: loose.sizes,
        initial: double(0),
        total: 'sum',
        item: 'size',
        body: arithmetic(local('sum'), '+', arithmetic(loose.size, '/', double(2))),
      }),
    )
    expect(halved.type).toEqual({ kind: 'double' })
    expect(halved.value).toMatchObject({
      of: sizes,
      initial: double(0),
      body: { left: local('sum'), right: { left: toDouble(size), right: double(2) } },
    })

    const started = derived(
      fold({
        of: loose.sizes,
        initial: double(0.5),
        total: 'sum',
        item: 'size',
        body: arithmetic(local('sum'), '+', loose.size),
      }),
    )
    expect(started.type).toEqual({ kind: 'double' })
    expect(started.value).toMatchObject({ body: { left: local('sum'), right: toDouble(size) } })

    const priced = derived(
      fold({
        of: prices,
        initial: double(0),
        total: 'sum',
        item: 'price',
        body: arithmetic(local('sum'), '+', local('price')),
      }),
    )
    expect(priced.type).toEqual({ kind: 'double' })
    expect(priced.value).toMatchObject({ initial: double(0), body: { right: local('price') } })
  })

  it('counts a position as an integer, found or not', () => {
    const where = derived(
      arithmetic(
        traverse('findIndex', {
          of: prices,
          item: 'price',
          body: compare(local('price'), '>', double(1)),
        }),
        '+',
        search('indexOf', state('sizes', arrayOf('double')), double(1)),
      ),
    )
    expect(where.type).toEqual({ kind: 'integer' })
  })

  it('looks for a value among numbers of its own kind', () => {
    const found = derived(search('includes', state('sizes', arrayOf('double')), double(1.5)))
    expect(found.value).toEqual(search('includes', toDouble(sizes, arrayOf('double')), double(1.5)))
    const whole = derived(search('includes', state('sizes', arrayOf('double')), double(2)))
    expect(whole.value).toEqual(search('includes', sizes, integer(2)))
  })

  it('widens each part of what is put end to end with doubles', () => {
    const all = derived(concat([state('sizes', arrayOf('double')), prices, list([double(3)])]))
    expect(all.type).toEqual(arrayOf('double'))
    expect(all.value).toEqual(
      concat([toDouble(sizes, arrayOf('double')), prices, list([double(3)])]),
    )
    const whole = derived(concat([state('sizes', arrayOf('double')), list([double(3)])]))
    expect(whole.value).toEqual(concat([sizes, list([integer(3)], 'integer')], 'integer'))
  })

  it('types where elements are taken out and how many', () => {
    const narrowed = narrow(
      component({
        state: declared,
        functions: [
          declareFunction('drop', {
            parameters: [parameter('at')],
            body: [remove(state('sizes', arrayOf('double')), local('at'), double(1))],
          }),
        ],
        view: button('Drop', call('drop', double(0))),
      }),
    )
    expect(narrowed.functions[0]!.body).toEqual([remove(sizes, local('at', 'integer'), integer(1))])
  })
})

describe('components', () => {
  const size = prop('size', 'integer')
  const shown = (name: string, parts: Partial<ir.Component>) => component({ name, ...parts })
  const tile = (parts: Partial<ir.Component> = {}) =>
    shown('Tile', {
      props: [accept('size'), accept('ratio')],
      view: text(ir.interpolate([prop('size')])),
      ...parts,
    })

  it('gives a prop the type of everything it is given, wherever that is', () => {
    const board = shown('Board', {
      state: [declare('count', double(1))],
      view: stack(
        show('Tile', { size: state('count'), ratio: double(1) }),
        show('Tile', { size: double(2), ratio: double(0.5) }),
      ),
    })
    const [narrowedBoard, narrowedTile] = narrowAll([board, tile()])
    expect(kinds(narrowedTile!.props)).toEqual({ size: 'integer', ratio: 'double' })
    expect(narrowedTile!.view).toEqual(text(ir.interpolate([size])))
    expect(narrowedBoard!.view).toEqual(
      stack(
        show('Tile', { size: state('count', 'integer'), ratio: double(1) }),
        show('Tile', { size: integer(2), ratio: double(0.5) }),
      ),
    )
  })

  it('widens a prop for every component once one of them gives it a fraction', () => {
    const whole = shown('Whole', { view: show('Tile', { size: double(2), ratio: double(0.5) }) })
    const part = shown('Part', { view: show('Tile', { size: double(2.5), ratio: double(0.5) }) })
    const [narrowedWhole, , narrowedTile] = narrowAll([whole, part, tile()])
    expect(kinds(narrowedTile!.props)).toEqual({ size: 'double', ratio: 'double' })
    expect(narrowedWhole!.view).toEqual(show('Tile', { size: double(2), ratio: double(0.5) }))
  })

  it('types what an event hands over by what is raised, and a handler by that', () => {
    const raising = tile({
      events: [event('grown', parameter('size')), event('scaled', parameter('ratio'))],
      functions: [
        run(
          raise('grown', arithmetic(prop('size'), '+', double(1))),
          raise('scaled', arithmetic(prop('size'), '/', double(2))),
        ),
      ],
    })
    const board = shown('Board', {
      state: [declare('count', double(0)), declare('half', double(0))],
      view: show(
        'Tile',
        { size: state('count'), ratio: double(0.5) },
        handle('grown', ['next'], assign(state('count'), '=', local('next'))),
        handle('scaled', ['ratio'], assign(state('half'), '=', local('ratio'))),
      ),
    })
    const [narrowedBoard, narrowedTile] = narrowAll([board, raising])
    expect(narrowedTile!.events).toEqual([
      event('grown', parameter('size', 'integer')),
      event('scaled', parameter('ratio')),
    ])
    expect(narrowedTile!.functions[0]!.body).toEqual([
      raise('grown', arithmetic(size, '+', integer(1), 'integer')),
      raise('scaled', arithmetic(toDouble(size), '/', double(2))),
    ])
    expect(kinds(narrowedBoard!.state)).toEqual({ count: 'integer', half: 'double' })
    expect(narrowedBoard!.view).toEqual(
      show(
        'Tile',
        { size: state('count', 'integer'), ratio: double(0.5) },
        handle('grown', ['next'], assign(state('count', 'integer'), '=', local('next', 'integer'))),
        handle('scaled', ['ratio'], assign(state('half'), '=', local('ratio'))),
      ),
    )
  })

  it('lets what a handler does with a value reach back into the component that raised it', () => {
    const raising = tile({
      events: [event('grown', parameter('size'))],
      functions: [run(raise('grown', double(1.5)))],
    })
    const board = shown('Board', {
      state: [declare('count', double(0))],
      view: show(
        'Tile',
        { size: state('count'), ratio: double(0.5) },
        handle('grown', ['next'], assign(state('count'), '=', local('next'))),
      ),
    })
    const [narrowedBoard, narrowedTile] = narrowAll([board, raising])
    expect(kinds(narrowedBoard!.state)).toEqual({ count: 'double' })
    expect(kinds(narrowedTile!.props)).toEqual({ size: 'double', ratio: 'double' })
  })

  it('keeps apart what two components call the same', () => {
    const [first, second] = narrowAll([
      shown('First', { state: [declare('count', double(1))] }),
      shown('Second', { state: [declare('count', double(1.5))] }),
    ])
    expect(kinds(first!.state)).toEqual({ count: 'integer' })
    expect(kinds(second!.state)).toEqual({ count: 'double' })
  })
})

describe('models of the module', () => {
  const point = model('Point', { x: 'double', y: 'double' })
  const origin = declare('origin', object('Point', { x: double(0), y: double(0) }))
  const moved = (by: number) =>
    run(assign(member(state('origin', objectOf('Point')), 'x'), '=', double(by)))

  it('gives a field the type of what every component puts in it', () => {
    const narrowed = narrowIntegers({
      models: [point],
      components: [
        component({ name: 'First', state: [origin] }),
        component({ name: 'Second', state: [origin], functions: [moved(2)] }),
      ],
    })
    expect(narrowed.models).toEqual([model('Point', { x: 'integer', y: 'integer' })])
    expect(narrowed.components[1]!.functions[0]!.body).toEqual([
      assign(member(state('origin', objectOf('Point')), 'x', 'integer'), '=', integer(2)),
    ])
  })

  it('widens a field for every component once one of them gives it a fraction', () => {
    const narrowed = narrowIntegers({
      models: [point],
      components: [
        component({ name: 'First', state: [origin] }),
        component({ name: 'Second', state: [origin], functions: [moved(0.5)] }),
      ],
    })
    expect(narrowed.models).toEqual([model('Point', { x: 'double', y: 'integer' })])
    expect(narrowed.components[0]!.state[0]!.initial).toEqual(
      object('Point', { x: double(0), y: integer(0) }),
    )
  })

  it('keeps a model that a component declares under the same name apart', () => {
    const narrowed = narrowIntegers({
      models: [point],
      components: [
        component({ name: 'First', state: [origin], functions: [moved(0.5)] }),
        component({ name: 'Second', models: [point], state: [origin] }),
      ],
    })
    expect(narrowed.models).toEqual([model('Point', { x: 'double', y: 'integer' })])
    expect(narrowed.components[1]!.models).toEqual([model('Point', { x: 'integer', y: 'integer' })])
  })
})

describe('what JavaScript itself gives', () => {
  it('keeps a whole number whole when it is rounded or loses its sign', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(3)), declare('price', double(9.5))],
        computed: [
          derive('near', round('round', state('count'))),
          derive('size', abs(arithmetic(state('count'), '-', double(5)))),
          derive('whole', round('floor', state('price'))),
        ],
      }),
    )
    expect(kinds(narrowed.computed)).toEqual({ near: 'integer', size: 'integer', whole: 'double' })
    expect(narrowed.computed.map(({ value }) => value)).toEqual([
      state('count', 'integer'),
      abs(arithmetic(state('count', 'integer'), '-', integer(5), 'integer'), 'integer'),
      round('floor', state('price')),
    ])
  })

  it('takes a number read from a string, and one that is asked about, for a double', () => {
    const narrowed = narrow(
      component({
        state: [declare('count', double(3)), declare('draft', literal('3', 'string'))],
        computed: [
          derive('read', parse(state('draft', 'string'))),
          derive('missing', isNaN(state('count'))),
          derive('shown', fixed(state('count'), 1)),
        ],
      }),
    )
    expect(kinds(narrowed.state)).toEqual({ count: 'integer', draft: 'string' })
    expect(kinds(narrowed.computed)).toEqual({
      read: 'double',
      missing: 'boolean',
      shown: 'string',
    })
    expect(narrowed.computed.slice(1).map(({ value }) => value)).toEqual([
      isNaN(toDouble(state('count', 'integer'))),
      fixed(toDouble(state('count', 'integer')), 1),
    ])
  })
})
