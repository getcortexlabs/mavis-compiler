import { describe, expect, it } from 'vitest'
import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import {
  abs,
  append,
  arithmetic,
  arrayOf,
  assign,
  call,
  choose,
  comparator,
  compare,
  concat,
  double,
  extremum,
  find,
  fixed,
  fold,
  giveBack,
  invoke,
  isNaN,
  iterate,
  lengthOf,
  list,
  literal,
  local,
  logical,
  match,
  member,
  model,
  negate,
  not,
  object,
  objectOf,
  parse,
  remove,
  rewrite,
  round,
  search,
  slice,
  sort,
  sorted,
  span,
  split,
  state,
  traverse,
  variable,
  withoutSpans,
} from '../../../test/support/ir.js'
import { lower } from './support/flavor.js'

function body(source: string): ir.Statement[] {
  const { functions, diagnostics } = lower(source)
  expect(diagnostics).toEqual([])
  return withoutSpans(functions[0]!.body)
}

function initial(source: string): ir.Expression {
  const { state, diagnostics } = lower(source)
  expect(diagnostics).toEqual([])
  return state.at(-1)!.initial
}

function refusals(source: string): string[] {
  return lower(source).diagnostics.map(
    ({ code, span }) => `${span.start.line}:${span.start.column} ${code}`,
  )
}

describe('statements', () => {
  it('turns ++ and -- into compound assignments', () => {
    expect(body('let count = 0\nfunction run() { count++; --count }')).toEqual(
      [assign(state('count'), '+=', double(1)), assign(state('count'), '-=', double(1))].map(
        withoutSpans,
      ),
    )
  })

  it('keeps the assignment operator', () => {
    expect(body('let count = 0\nfunction run() { count = count * 2; count /= 4 }')).toEqual(
      [
        assign(state('count'), '=', arithmetic(state('count'), '*', double(2))),
        assign(state('count'), '/=', double(4)),
      ].map(withoutSpans),
    )
  })

  it('calls a function of the component', () => {
    expect(body('function run() { reset() }\nfunction reset() {}')).toEqual([
      { kind: 'call', function: 'reset', arguments: [] },
    ])
  })

  it('appends to a string as JavaScript does', () => {
    const name = state('name', 'string')
    expect(body("let name = ''\nfunction run() { name += 1 }")).toEqual([
      withoutSpans(assign(name, '+=', ir.interpolate([double(1)]))),
    ])
  })

  it('reads else if as an if inside the else', () => {
    const count = state('count')
    const source = `let count = 0
function run() {
  if (count > 9) count = 0
  else if (count < 0) { count = 9 }
  else { count++ }
}`
    expect(body(source)).toEqual([
      {
        kind: 'if',
        condition: compare(count, '>', double(9)),
        then: [withoutSpans(assign(count, '=', double(0)))],
        else: [
          {
            kind: 'if',
            condition: compare(count, '<', double(0)),
            then: [withoutSpans(assign(count, '=', double(9)))],
            else: [withoutSpans(assign(count, '+=', double(1)))],
          },
        ],
      },
    ])
  })

  it('pushes onto an array and replaces it', () => {
    const names = state('names', arrayOf('string'))
    expect(
      body("let names: string[] = []\nfunction run() { names.push('Ana'); names = [] }"),
    ).toEqual(
      [append(names, ir.text('Ana')), assign(names, '=', list([], 'string'))].map(withoutSpans),
    )
  })
})

describe('expressions', () => {
  it('reads a template literal as an interpolation', () => {
    expect(initial('let count = 0\nlet label = `a${count}b`')).toEqual(
      ir.interpolate([ir.text('a'), state('count'), ir.text('b')]),
    )
  })

  it('folds string concatenation into one interpolation', () => {
    expect(initial("let count = 0\nlet label = 'a' + count + 'b' + 'c'")).toEqual(
      ir.interpolate([ir.text('a'), state('count'), ir.text('bc')]),
    )
  })

  it('adds numbers before it joins them to a string', () => {
    expect(initial("let label = 1 + 2 + 'a'")).toEqual(
      ir.interpolate([arithmetic(double(1), '+', double(2)), ir.text('a')]),
    )
  })

  it('drops parentheses', () => {
    expect(initial('let total = (1 + 2) * 3')).toEqual(
      arithmetic(arithmetic(double(1), '+', double(2)), '*', double(3)),
    )
  })

  it('reads booleans and plain strings', () => {
    expect(initial('let ready = true')).toEqual(literal(true, 'boolean'))
    expect(initial('let name = `plain`')).toEqual(ir.text('plain'))
  })

  it('compares with the strict operators', () => {
    const count = state('count')
    expect(initial('let count = 0\nlet same = count === 1')).toEqual(
      compare(count, '==', double(1)),
    )
    expect(initial('let count = 0\nlet other = count !== 1')).toEqual(
      compare(count, '!=', double(1)),
    )
    expect(initial("let name = ''\nlet named = name !== ''")).toEqual(
      compare(state('name', 'string'), '!=', ir.text('')),
    )
  })

  it('combines booleans', () => {
    const [ready, busy] = [state('ready', 'boolean'), state('busy', 'boolean')]
    expect(initial('let ready = true\nlet busy = false\nlet free = ready && !busy')).toEqual(
      logical(ready, '&&', not(busy)),
    )
  })

  it('folds the sign into a number and negates anything else', () => {
    expect(initial('let low = -(-2)')).toEqual(double(2))
    expect(initial('let count = 1\nlet opposite = -count')).toEqual(negate(state('count')))
  })

  it('chooses between two values of one type', () => {
    expect(initial("let ready = true\nlet label = ready ? 'Go' : 'Wait'")).toEqual(
      choose(state('ready', 'boolean'), ir.text('Go'), ir.text('Wait')),
    )
  })

  it('types an array by what it is given to', () => {
    expect(initial('let empty: string[] = []')).toEqual(list([], 'string'))
    expect(initial('let sizes = [1, 2]')).toEqual(list([double(1), double(2)]))
  })

  it('counts the elements of an array and the code units of a string', () => {
    expect(initial('let sizes = [1]\nlet total = sizes.length')).toEqual(
      lengthOf(state('sizes', arrayOf('double'))),
    )
    expect(initial("let name = 'Ana'\nlet letters = name.length")).toEqual(
      lengthOf(state('name', 'string')),
    )
  })
})

describe('refusals', () => {
  it('names the construct it cannot translate, where it is', () => {
    expect(refusals('let count = 0\nfunction run() {\n  count = Math.sign(count)\n}')).toEqual([
      '3:11 unsupported-expression',
    ])
  })

  it('reports every refused statement of a body', () => {
    expect(
      refusals('let count = 0\nfunction run() {\n  for (;;) {}\n  count %= 2\n  count++\n}'),
    ).toEqual(['3:3 unsupported-loop', '4:9 unsupported-operator'])
  })

  it('refuses operators and types outside the subset', () => {
    expect(refusals('let count = 0\nlet rest = count ** 2')).toEqual(['2:18 unsupported-operator'])
    expect(refusals("let pair: [number, string] = [1, 'a']")).toEqual(['1:5 unsupported-type'])
  })

  it('only assigns state, a variable and the fields of an object', () => {
    expect(refusals('function run(amount: number) { amount = 1 }')).toEqual([
      '1:32 unsupported-assignment',
    ])
    expect(refusals("let names = ['Ana']\nfunction run() { names.length = 0 }")).toEqual([
      '2:18 unsupported-assignment',
    ])
  })

  it('says which name it cannot read', () => {
    const { diagnostics } = lower('let count = 0\nfunction run() { count = NaN }')
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'NaN is not a state, a computed value or a local, so it cannot be read here',
    ])
  })

  it('reports what the type checker rejects', () => {
    expect(refusals("let count = 0\nfunction run() { count = 'one' }")).toEqual(['2:18 typescript'])
  })

  it('tests numeric and text conditions with JavaScript truthiness', () => {
    const source = `let count = 0
let name = ''
function run() {
  if (count) count = 0
  if (name) { count = 1 } else { count = 2 }
}
let label = count ? 'some' : 'none'`
    expect(body(source)).toMatchObject([
      { kind: 'if', condition: { kind: 'present', truthy: true, value: { name: 'count' } } },
      { kind: 'if', condition: { kind: 'present', truthy: true, value: { name: 'name' } } },
    ])
    expect(initial(source)).toMatchObject({
      kind: 'conditional',
      condition: { kind: 'present', truthy: true },
    })
  })

  it('does not guess what a loose or a mixed operator means', () => {
    expect(refusals('let count = 0\nlet same = count == 1')).toEqual(['2:18 unsupported-operator'])
    expect(refusals("let name = ''\nlet first = name < 'm'")).toEqual(['2:13 unsupported-operands'])
    expect(refusals("let name = ''\nlet shown = name || 5")).toEqual(['2:5 unsupported-type'])
    expect(initial("let name = ''\nlet shown = name || 'Nobody'")).toMatchObject({
      kind: 'coalesce',
      empty: true,
    })
    expect(initial('let count = 0\nlet none = !count')).toMatchObject({
      kind: 'not',
      operand: { kind: 'present', truthy: true },
    })
    expect(refusals("let ready = true\nlet mixed = `${ready ? 'yes' : 0}`")).toEqual([
      '2:16 unsupported-operands',
    ])
  })

  it('takes one plain value in a push', () => {
    const source = `let names = ['Ana']
function run() {
  names.push('Bia', 'Caio')
  names.push(...names)
}`
    expect(refusals(source)).toEqual(['3:3 unsupported-statement', '4:14 unsupported-statement'])
  })
})

describe('variables', () => {
  const count = state('count')

  it('declares a variable that the statements after it read', () => {
    const next = variable('next', arithmetic(count, '+', double(1)))
    expect(body('let count = 0\nfunction run() { const next = count + 1; count = next }')).toEqual(
      withoutSpans([next, assign(count, '=', local('next'))]),
    )
  })

  it('marks as mutable a variable that is given another value', () => {
    const source = `let count = 0
function run() {
  let total = 0, kept = 1
  total += count
  total++
  count = total + kept
}`
    const total = local('total')
    expect(body(source)).toEqual(
      withoutSpans([
        variable('total', double(0), true),
        variable('kept', double(1)),
        assign(total, '+=', count),
        assign(total, '+=', double(1)),
        assign(count, '=', arithmetic(total, '+', local('kept'))),
      ]),
    )
  })

  it('marks as mutable a variable whose array is changed in place', () => {
    const sizes = local('sizes', arrayOf('double'))
    expect(
      body('function run() { const sizes: number[] = []; sizes.push(1); sizes.splice(0, 1) }'),
    ).toEqual(
      withoutSpans([
        variable('sizes', list([]), true),
        append(sizes, double(1)),
        remove(sizes, double(0), double(1)),
      ]),
    )
  })

  it('types a variable by what it is declared as', () => {
    const [declared] = body("function run() { const mode: 'all' | 'done' = 'all' }")
    expect(declared).toMatchObject({ name: 'mode', type: { kind: 'string' } })
  })

  it('refuses a variable it cannot hold or name', () => {
    const source = `let sizes = [1, 2]
function run(amount: number) {
  var old = 1
  let later: number
  const [first] = sizes
  const none = null
  amount = 2
}`
    expect(refusals(source)).toEqual([
      '3:3 unsupported-statement',
      '4:7 unsupported-statement',
      '5:10 unsupported-statement',
      '6:9 unsupported-type',
      '7:3 unsupported-assignment',
    ])
  })
})

describe('arrays', () => {
  const sizes = state('sizes', arrayOf('double'))
  const size = local('size')
  const SIZES = 'let sizes = [1, 2]\n'

  it('hands every element to the function of a method', () => {
    const big = compare(size, '>', double(1))
    expect(initial(`${SIZES}let big = sizes.filter((size) => size > 1)`)).toEqual(
      traverse('filter', { of: sizes, item: 'size', body: big }),
    )
    expect(initial(`${SIZES}let any = sizes.some((size) => size > 1)`)).toEqual(
      traverse('some', { of: sizes, item: 'size', body: big }),
    )
    expect(initial(`${SIZES}let all = sizes.every(function (size) { return size > 1 })`)).toEqual(
      traverse('every', { of: sizes, item: 'size', body: big }),
    )
    expect(initial(`${SIZES}let where = sizes.findIndex((size) => size > 1)`)).toEqual(
      traverse('findIndex', { of: sizes, item: 'size', body: big }),
    )
  })

  it('gives the function the position it asks for', () => {
    const at = local('at', 'integer')
    expect(initial(`${SIZES}let labels = sizes.map((size, at) => \`\${at}: \${size}\`)`)).toEqual(
      traverse('map', {
        of: sizes,
        item: 'size',
        index: 'at',
        body: ir.interpolate([at, ir.text(': '), size]),
      }),
    )
  })

  it('goes through what another method gave', () => {
    const big = traverse('filter', { of: sizes, item: 'size', body: compare(size, '>', double(1)) })
    const twice = arithmetic(local('big'), '*', double(2))
    expect(
      initial(`${SIZES}let twice = sizes.filter((size) => size > 1).map((big) => big * 2)`),
    ).toEqual(traverse('map', { of: big, item: 'big', body: twice }))
  })

  it('folds the elements into what they come to, from the value it is given to start from', () => {
    const sum = local('sum')
    expect(initial(`${SIZES}let total = sizes.reduce((sum, size) => sum + size, 0)`)).toEqual(
      fold({
        of: sizes,
        initial: double(0),
        total: 'sum',
        item: 'size',
        body: arithmetic(sum, '+', size),
      }),
    )
    const all = local('all', 'string')
    expect(
      initial(`${SIZES}let all = sizes.reduce((all, size) => \`\${all}\${size} \`, '')`),
    ).toEqual(
      fold({
        of: sizes,
        initial: ir.text(''),
        total: 'all',
        item: 'size',
        body: ir.interpolate([all, size, ir.text(' ')]),
      }),
    )
  })

  it('refuses a fold with nothing to start from, or that comes to more than one value', () => {
    const source = `let sizes = [1, 2]
function run() {
  const first = sizes.reduce((sum, size) => sum + size)
  const placed = sizes.reduce((sum, size, at) => sum + size * at, 0)
  const kept = sizes.reduce((all, size) => [...all, size], [0])
  const long = sizes.reduce((sum, size) => { const twice = size * 2; return sum + twice }, 0)
}`
    expect(refusals(source)).toEqual([
      '3:17 unsupported-expression',
      '4:31 unsupported-expression',
      '5:60 unsupported-expression',
      '6:29 unsupported-expression',
    ])
  })

  it('looks for a value among the elements', () => {
    expect(initial(`${SIZES}let has = sizes.includes(2)`)).toEqual(
      search('includes', sizes, double(2)),
    )
    expect(initial(`${SIZES}let at = sizes.indexOf(2) + 1`)).toEqual(
      arithmetic(search('indexOf', sizes, double(2)), '+', double(1)),
    )
  })

  it('puts spread arrays and written elements end to end', () => {
    expect(initial(`${SIZES}let more = [0, ...sizes, 3, 4, ...sizes]`)).toEqual(
      concat([list([double(0)]), sizes, list([double(3), double(4)]), sizes]),
    )
    expect(initial(`${SIZES}let copy = [...sizes]`)).toEqual(concat([sizes]))
  })

  it('takes elements out of an array in place', () => {
    expect(body(`${SIZES}function run(at: number) { sizes.splice(at, 1) }`)).toEqual([
      withoutSpans(remove(sizes, local('at'), double(1))),
    ])
  })

  it('tests a numeric predicate of an array method like any other condition', () => {
    expect(initial(`${SIZES}let some = sizes.filter((size) => size)`)).toMatchObject({
      body: { kind: 'present', truthy: true, value: { name: 'size' } },
    })
  })

  it('refuses the methods and the functions it cannot take', () => {
    const source = `let sizes = [1, 2]
let rows = [[1]]
function big(size: number) { return size > 1 }
function run() {
  const sum = sizes.join(',')
  const named = sizes.filter(big)
  const long = sizes.map((size) => { const twice = size * 2; return twice })
  const spread = sizes.map((...all) => all.length)
  const from = sizes.indexOf(1, 1)
  const row = rows.indexOf(sizes)
  const gone = sizes.splice(0, 1)
  sizes.splice(0)
  sizes.splice(0, 1, 5)
}`
    expect(refusals(source)).toEqual([
      '6:30 unsupported-expression',
      '7:26 unsupported-expression',
      '8:28 unsupported-expression',
      '9:33 unsupported-expression',
      '10:15 unsupported-operands',
      '11:22 unsupported-expression',
      '12:3 unsupported-statement',
      '13:3 unsupported-statement',
    ])
  })
})

describe('functions', () => {
  const amount = local('amount')

  it('binds a parameter as a local of the body', () => {
    expect(body('let count = 0\nfunction add(amount: number) { count += amount }')).toEqual([
      withoutSpans(assign(state('count'), '+=', amount)),
    ])
  })

  it('passes arguments in a call made for what it does', () => {
    const source =
      'function run() { add(2) }\nlet count = 0\nfunction add(amount: number) { count += amount }'
    expect(body(source)).toEqual([withoutSpans(call('add', double(2)))])
  })

  it('returns a value from a function that gives one', () => {
    const { functions, diagnostics } = lower(
      'function half(amount: number) { if (amount === 0) return 0\n return amount / 2 }',
    )
    expect(diagnostics).toEqual([])
    expect(functions[0]!.result).toEqual({ kind: 'double' })
    expect(withoutSpans(functions[0]!.body)).toEqual(
      withoutSpans([
        {
          kind: 'if',
          condition: compare(amount, '==', double(0)),
          then: [giveBack(double(0))],
          else: [],
          span,
        },
        giveBack(arithmetic(amount, '/', double(2))),
      ]),
    )
  })

  it('reads the result of a call as a value', () => {
    const source =
      'let count = 0\nfunction run() { count = twice(count) + 1 }\nfunction twice(value: number) { return value * 2 }'
    expect(body(source)).toEqual([
      withoutSpans(
        assign(state('count'), '=', arithmetic(invoke('twice', [state('count')]), '+', double(1))),
      ),
    ])
  })

  it('ends a function that gives nothing with a bare return', () => {
    expect(body('let count = 0\nfunction run() { if (count > 1) return\n count++ }')).toEqual(
      withoutSpans([
        {
          kind: 'if',
          condition: compare(state('count'), '>', double(1)),
          then: [giveBack()],
          else: [],
          span,
        },
        assign(state('count'), '+=', double(1)),
      ]),
    )
  })

  it('refuses a result where there is none to use, and a value where none is given back', () => {
    expect(
      refusals('let count = 0\nfunction run() { count = reset() as never }\nfunction reset() {}'),
    ).toEqual(['2:26 unsupported-expression'])
    expect(refusals('let count = 0\nfunction run() { count = Math.hypot(count) }')).toEqual([
      '2:26 unsupported-expression',
    ])
  })
})

describe('objects', () => {
  const POINT = 'interface Point { x: number; y: number }\n'
  const point = objectOf('Point')
  const origin = state('origin', point)

  it('declares a model for an interface', () => {
    const { models, diagnostics } = lower(`${POINT}interface Shape { at: Point; names: string[] }`)
    expect(diagnostics).toEqual([])
    expect(withoutSpans(models)).toEqual(
      withoutSpans([
        model('Point', { x: 'double', y: 'double' }),
        model('Shape', { at: point, names: arrayOf('string') }),
      ]),
    )
  })

  it('writes the fields of a new object in the order of its model', () => {
    expect(initial(`${POINT}let origin: Point = { y: 2, x: 1 }`)).toEqual(
      object('Point', { x: double(1), y: double(2) }),
    )
  })

  it('takes a parameter named like a field as that field', () => {
    expect(
      body(
        `${POINT}let origin: Point = { x: 0, y: 0 }\nfunction move(x: number) { origin = { x, y: 0 } }`,
      ),
    ).toEqual([withoutSpans(assign(origin, '=', object('Point', { x: local('x'), y: double(0) })))])
  })

  it('reads and assigns a field, through however many objects', () => {
    const source = `${POINT}interface Line { from: Point }
let line: Line = { from: { x: 0, y: 0 } }
function run(to: Point) { line.from.x = to.x + 1; to.y++ }`
    const from = member(state('line', objectOf('Line')), 'from', point)
    const to = local('to', point)
    expect(body(source)).toEqual(
      withoutSpans([
        assign(member(from, 'x'), '=', arithmetic(member(to, 'x'), '+', double(1))),
        assign(member(to, 'y'), '+=', double(1)),
      ]),
    )
  })

  it('appends to an array that a field holds', () => {
    const source = `interface Group { names: string[] }
let group: Group = { names: [] }
function run() { group.names.push('Ana') }`
    const names = member(state('group', objectOf('Group')), 'names', arrayOf('string'))
    expect(body(source)).toEqual([withoutSpans(append(names, literal('Ana', 'string')))])
  })

  it('compares two objects as the one object they may be', () => {
    const source = `${POINT}let origin: Point = { x: 0, y: 0 }\nlet same = false\nfunction run(other: Point) { same = other === origin }`
    expect(body(source)).toEqual([
      withoutSpans(
        assign(state('same', 'boolean'), '=', compare(local('other', point), '==', origin)),
      ),
    ])
  })

  it('takes an object only as its own model', () => {
    const source = `${POINT}interface Place { x: number; y: number; name: string }
let origin: Point = { x: 0, y: 0 }
function run(place: Place) { origin = place }`
    const { diagnostics } = lower(source)
    expect(diagnostics.map(({ code, message }) => `${code}: ${message}`)).toEqual([
      'unsupported-type: This is a Place where a Point is expected, which is not supported yet',
    ])
  })

  it('refuses what it cannot take for an object or one of its fields', () => {
    expect(refusals(`${POINT}let copy: Point = { ...{ x: 0, y: 0 }, y: 1 }`)).toEqual([
      '2:21 unsupported-expression',
    ])
    expect(refusals('let loose = { x: 0 }')).toEqual(['1:5 unsupported-type'])
    expect(refusals(`${POINT}let origin: Point = { x: 0, y: 0 }\nlet size = origin.z`)).toEqual([
      '3:19 typescript',
    ])
    expect(
      refusals("let name = ''\nlet size = 0\nfunction run() { size = name.at.length }"),
    ).toEqual(['3:30 unsupported-expression'])
  })
})

describe('types', () => {
  it('takes a union of values of one kind as that kind', () => {
    expect(initial("let filter: 'all' | 'done' = 'all'").type).toEqual({ kind: 'string' })
    expect(initial('let level: 1 | 2 | 3 = 1').type).toEqual({ kind: 'double' })
    expect(refusals("let mixed: 'all' | 1 = 1")).toEqual(['1:5 unsupported-type'])
  })
})

describe('what JavaScript itself gives', () => {
  const name = state('name', 'string')
  const size = state('size')
  const declared = "let name = 'Ana'\nlet size = 1.5\n"
  const value = (written: string) => initial(`${declared}let made = ${written}`)

  it('rewrites a string and looks for one in another', () => {
    expect(value('name.trim().toUpperCase()')).toEqual(
      rewrite('toUpperCase', rewrite('trim', name)),
    )
    expect(value("name.toLowerCase().includes('an')")).toEqual(
      match('includes', rewrite('toLowerCase', name), ir.text('an')),
    )
    expect(value("name.startsWith('A') && name.endsWith(name)")).toEqual(
      logical(match('startsWith', name, ir.text('A')), '&&', match('endsWith', name, name)),
    )
  })

  it('reads a string as a number and tells when it spells none', () => {
    expect(value('Number(name)')).toEqual(parse(name))
    expect(value('Number(size)')).toEqual(size)
    expect(value('isNaN(Number(name)) || Number.isNaN(size)')).toEqual(
      logical(isNaN(parse(name)), '||', isNaN(size)),
    )
  })

  it('writes a number as text, with the digits it is asked for', () => {
    expect(value('size.toFixed(2)')).toEqual(fixed(size, 2))
    expect(value('size.toFixed()')).toEqual(fixed(size, 0))
    expect(value('String(size)')).toEqual(ir.interpolate([size]))
    expect(value('size.toString() + name.toString()')).toEqual(ir.interpolate([size, name]))
    expect(value('String(name)')).toEqual(name)
  })

  it('brings a number to a whole one and drops its sign', () => {
    expect(value('Math.round(size) + Math.floor(size)')).toEqual(
      arithmetic(round('round', size), '+', round('floor', size)),
    )
    expect(value('Math.abs(Math.ceil(size) - Math.trunc(size))')).toEqual(
      abs(arithmetic(round('ceil', size), '-', round('trunc', size))),
    )
  })

  it('calls a function of the component that has the name of one of them', () => {
    const source = `${declared}function isNaN(given: number): boolean { return given > 1 }
let made = isNaN(size)`
    expect(initial(source)).toEqual(invoke('isNaN', [size], 'boolean'))
  })

  it('refuses what it does not have yet, and a call that asks for more than it gives', () => {
    const source = `${declared}function run() {
  const padded = name.padStart(4)
  const parts = name.split('')
  const from = name.includes('a', 1)
  const digits = size.toFixed(size)
  const many = size.toFixed(101)
  const radix = size.toString(2)
  const precise = size.toPrecision(2)
  const float = parseFloat(name)
  const flag = Number(true)
  const most = Math.max(size)
  const maybe = name?.trim()
}`
    expect(refusals(source)).toEqual([
      '5:28 unsupported-expression',
      '6:16 unsupported-expression',
      '7:31 unsupported-expression',
      '8:29 unsupported-expression',
      '9:17 unsupported-expression',
      '10:24 unsupported-expression',
      '12:16 unsupported-expression',
      '13:16 unsupported-expression',
      '14:21 unsupported-operator',
    ])
  })
})

describe('counted loops and positions', () => {
  it('reads names[i] throughout a checked loop and a known local literal position', () => {
    const statements = body(`function run(): string {
      const names = ['Maya', 'Bea']
      let result = names[1]
      for (let i = 0; i < names.length; i++) { result += names[i] }
      return result
    }`)
    expect(statements[1]).toMatchObject({ kind: 'let', value: { kind: 'subscript' } })
    expect(statements[2]).toMatchObject({
      kind: 'loop',
      variable: { name: 'i', mutable: true },
      step: { operator: '+=' },
      body: [{ kind: 'assign', value: { kind: 'subscript', index: { name: 'i' } } }],
    })
  })
  it('requires a fallback for an escaped array, a changed counter, or an unknown position', () => {
    for (const snippet of [
      'const save = names; for (let i=0;i<names.length;i++) { result += names[i] }',
      'for (let i=0;i<names.length;i++) { ++i; result += names[i] }',
      'result += names[names.length]',
    ]) {
      const source =
        "function run():string { const names=['Maya']; let result=''; " +
        snippet +
        '; return result }'
      expect(lower(source).diagnostics.map((d) => d.code)).toContain('unsupported-position')
    }
  })
  it('lowers dynamic and fractional positions, a lazy fallback, remainder, and a descending step', () => {
    const statements = body(`function run(): string {
      const names = ['Maya']
      let result=''
      for(let i=3; i>=0; i-=1) { result += names[(i - 2.5) % 3] ?? 'outside' }
      return result
    }`)
    expect(statements[2]).toMatchObject({
      kind: 'loop',
      step: { operator: '-=' },
      body: [
        {
          kind: 'assign',
          value: { kind: 'subscript', index: { operator: '%' }, fallback: { value: 'outside' } },
        },
      ],
    })
  })
})

describe('for…of', () => {
  const sizes = state('sizes', arrayOf('double'))
  const total = local('total')

  it('goes over the elements of an array, and their positions through entries()', () => {
    const source = `let sizes = [1, 2]
function run() {
  let total = 0
  for (const size of sizes) total += size
  for (const [at, size] of sizes.entries()) {
    total += at * size
  }
}`
    expect(body(source).slice(1)).toEqual(
      withoutSpans([
        iterate(sizes, 'size', [assign(total, '+=', local('size'))]),
        iterate(
          sizes,
          'size',
          [assign(total, '+=', arithmetic(local('at', 'integer'), '*', local('size')))],
          'at',
        ),
      ]),
    )
  })

  it('refuses what it cannot go over', () => {
    const source = `let sizes = [1, 2]
let rows = [[1, 2]]
let name = 'Ana'
function run() {
  for (const letter of name) {}
  for (const [first, second] of rows) {}
  for (const size in sizes) {}
  for (const size of sizes) { if (size > 1) break }
  for (const size of sizes) { if (size > 1) continue }
  let size = 0
  for (size of sizes) {}
}`
    expect(refusals(source)).toEqual([
      '5:24 unsupported-loop',
      '6:8 unsupported-loop',
      '7:22 unsupported-loop',
      '11:8 unsupported-loop',
    ])
  })
})

describe('destructuring', () => {
  const PLACES = `interface Place { city: string }
interface Task { title: string; done: boolean; place: Place }
let task: Task = { title: '', done: false, place: { city: '' } }
`
  const task = state('task', objectOf('Task'))

  it('reads each field into a variable of its own, renamed or nested', () => {
    const source = `${PLACES}function run() { const { title, done: finished, place: { city } } = task }`
    expect(body(source)).toEqual(
      withoutSpans([
        variable('title', member(task, 'title', 'string')),
        variable('finished', member(task, 'done', 'boolean')),
        variable('city', member(member(task, 'place', objectOf('Place')), 'city', 'string')),
      ]),
    )
  })

  it('lets a variable it declares be given another value', () => {
    const source = `${PLACES}function run() { let { title } = task; title = 'Done' }`
    expect(body(source)).toEqual(
      withoutSpans([
        variable('title', member(task, 'title', 'string'), true),
        assign(local('title', 'string'), '=', literal('Done', 'string')),
      ]),
    )
  })

  it('refuses a rest, a default, an array and a value that is not read by name', () => {
    const source = `${PLACES}let sizes = [1]
function make(): Task { return task }
function run() {
  const { title, ...others } = task
  const { done = true } = task
  const [first] = sizes
  const { length } = sizes
  const { city } = make().place
}`
    expect(refusals(source)).toEqual([
      '7:18 unsupported-statement',
      '8:18 unsupported-statement',
      '9:10 unsupported-statement',
      '10:9 unsupported-statement',
      '11:20 unsupported-statement',
    ])
  })
})

describe('finding, slicing, splitting, the largest and sorting', () => {
  const sizes = state('sizes', arrayOf('double'))
  const name = state('name', 'string')
  const size = local('size')
  const declared = "let sizes = [1, 2]\nlet name = 'Ana'\n"
  const value = (written: string) => initial(`${declared}let made = ${written}`)

  it('finds the first or the last element accepted, or the fallback written after ??', () => {
    expect(value('sizes.find((size) => size > 1) ?? 0')).toEqual(
      find('find', {
        of: sizes,
        item: 'size',
        body: compare(size, '>', double(1)),
        fallback: double(0),
      }),
    )
    expect(value('sizes.findLast((size, at) => at > 0) ?? -1')).toEqual(
      find('findLast', {
        of: sizes,
        item: 'size',
        index: 'at',
        body: compare(local('at', 'integer'), '>', double(0)),
        fallback: double(-1),
      }),
    )
  })

  it('slices an array or a string from a start, and to an end when it is given', () => {
    expect(value('sizes.slice()')).toEqual(slice(sizes, double(0)))
    expect(value('sizes.slice(1, -1)')).toEqual(slice(sizes, double(1), double(-1)))
    expect(value('name.slice(-2)')).toEqual(slice(name, double(-2)))
  })

  it('splits a string where a separator written here is', () => {
    expect(value("name.split(', ')")).toEqual(split(name, ', '))
  })

  it('takes the largest or the smallest of two numbers or more', () => {
    expect(value('Math.max(sizes.length, 2.5, 1)')).toEqual(
      extremum('max', [lengthOf(sizes), double(2.5), double(1)]),
    )
    expect(value('Math.min(1, 2)')).toEqual(extremum('min', [double(1), double(2)]))
  })

  it('sorts with a function that compares two elements, and strings without one', () => {
    const [a, b] = [local('a'), local('b')]
    expect(value('sizes.toSorted((a, b) => b - a)')).toEqual(
      sorted(sizes, comparator('a', 'b', arithmetic(b, '-', a))),
    )
    expect(initial("let names = ['b', 'a']\nlet made = names.toSorted()")).toEqual(
      sorted(state('names', arrayOf('string'))),
    )
    expect(body(`${declared}function run() { sizes.sort((a, b) => a - b) }`)).toEqual([
      withoutSpans(sort(sizes, comparator('a', 'b', arithmetic(a, '-', b)))),
    ])
  })

  it('refuses what it cannot match', () => {
    const source = `${declared}function run() {
  const ordered = sizes.toSorted()
  const same = sizes.sort((a, b) => a - b)
  const named = sizes.toSorted(compare)
  const letters = name.split('')
  const few = name.split(',', 2)
  const parts = name.split(name)
  const one = Math.min(1)
  const many = Math.max(...sizes)
}
function compare(a: number, b: number) { return a - b }`
    expect(refusals(source)).toEqual([
      '4:19 unsupported-expression',
      '5:22 unsupported-expression',
      '6:32 unsupported-expression',
      '7:30 unsupported-expression',
      '8:31 unsupported-expression',
      '9:28 unsupported-expression',
      '10:15 unsupported-expression',
      '11:16 unsupported-expression',
    ])
  })
})
