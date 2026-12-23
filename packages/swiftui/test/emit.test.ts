import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  abs,
  accept,
  append,
  arithmetic,
  arrayOf,
  assign,
  button,
  call,
  choose,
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
  logical,
  match,
  member,
  model,
  negate,
  not,
  object,
  objectOf,
  parameter,
  parse,
  prop,
  raise,
  remove,
  rewrite,
  round,
  search,
  sequence,
  show,
  span,
  stack,
  state,
  text,
  toDouble,
  toggle,
  traverse,
  variable,
  watch,
  watchAll,
  watched,
  when,
} from '../../../test/support/ir.js'
import { expression } from '../src/emit/expression.js'
import { swiftui } from '../src/index.js'

function emit(node: ir.Expression): string {
  const diagnostics: ir.Diagnostic[] = []
  const swift = expression(node, {
    span,
    diagnostics,
    platform: 'mobile',
    components: new Map(),
    models: new Map(),
    locals: new Set(),
    results: new Set(),
    beforeBrace: false,
    needs: new Set(),
    within: undefined,
  })
  expect(diagnostics).toEqual([])
  return swift
}

function refusals(node: ir.Component, ...others: ir.Component[]): string[] {
  const { files, diagnostics } = swiftui.emit({
    version: ir.IR_VERSION,
    models: [],
    components: [node, ...others],
  })
  expect(files).toEqual([])
  return diagnostics.map(({ code }) => code)
}

/** The body of the view, next to whatever other components it shows. */
function body(parts: Partial<ir.Component>, ...others: ir.Component[]): string[] {
  const { files, diagnostics } = swiftui.emit({
    version: ir.IR_VERSION,
    models: [],
    components: [component(parts), ...others],
  })
  expect(diagnostics).toEqual([])
  const lines = files[0]!.contents.split('\n')
  const start = lines.indexOf('    var body: some View {')
  const end = lines.indexOf('    }', start)
  return lines.slice(start + 1, end).map((line) => line.slice(8))
}

/** What the view declares, without its body: one line each, as the view indents them. */
function members(parts: Partial<ir.Component>): string[] {
  const { files, diagnostics } = swiftui.emit({
    version: ir.IR_VERSION,
    models: [],
    components: [component(parts)],
  })
  expect(diagnostics).toEqual([])
  const lines = files[0]!.contents.split('\n')
  const start = lines.indexOf('struct Example: View {')
  const before = lines.slice(start + 1, lines.indexOf('    var body: some View {'))
  const after = lines.slice(lines.indexOf('    }', start + before.length) + 1, lines.indexOf('}'))
  return [...before, ...after].filter((line) => line !== '').map((line) => line.slice(4))
}

const [a, b, c] = ['a', 'b', 'c'].map((name) => state(name, 'integer')) as [
  ir.StateReference,
  ir.StateReference,
  ir.StateReference,
]
const [ready, busy] = [state('ready', 'boolean'), state('busy', 'boolean')]
const names = state('names', arrayOf('string'))

describe('expressions', () => {
  it('parenthesizes only where precedence needs it', () => {
    expect(emit(arithmetic(arithmetic(a, '+', b), '*', c))).toBe('(a + b) * c')
    expect(emit(arithmetic(a, '+', arithmetic(b, '*', c)))).toBe('a + b * c')
    expect(emit(arithmetic(a, '-', arithmetic(b, '-', c)))).toBe('a - (b - c)')
    expect(emit(arithmetic(arithmetic(a, '-', b), '-', c))).toBe('a - b - c')
  })

  it('orders arithmetic, comparisons and logic as Swift does', () => {
    const sum = arithmetic(a, '+', b)
    expect(emit(compare(sum, '>', c))).toBe('a + b > c')
    expect(emit(logical(compare(a, '<', b), '&&', logical(ready, '||', busy)))).toBe(
      'a < b && (ready || busy)',
    )
    expect(emit(logical(logical(ready, '&&', busy), '||', compare(a, '==', b)))).toBe(
      'ready && busy || a == b',
    )
  })

  it('never chains comparisons', () => {
    expect(emit(compare(compare(a, '<', b), '==', compare(b, '<', c)))).toBe('(a < b) == (b < c)')
  })

  it('applies a prefix operator to all of its operand', () => {
    expect(emit(not(ready))).toBe('!ready')
    expect(emit(not(not(ready)))).toBe('!(!ready)')
    expect(emit(not(compare(a, '==', b)))).toBe('!(a == b)')
    expect(emit(negate(arithmetic(a, '+', b)))).toBe('-(a + b)')
    expect(emit(negate(integer(-1)))).toBe('-(-1)')
    expect(emit(arithmetic(a, '-', integer(-1)))).toBe('a - -1')
  })

  it('keeps a choice inside another one apart', () => {
    const inner = choose(busy, integer(1), integer(2))
    expect(emit(choose(ready, a, inner))).toBe('ready ? a : (busy ? 1 : 2)')
    expect(emit(arithmetic(choose(ready, a, b), '+', c))).toBe('(ready ? a : b) + c')
  })

  it('writes a double so that Swift reads a double', () => {
    expect(emit(double(2))).toBe('2.0')
    expect(emit(double(0.5))).toBe('0.5')
    expect(emit(double(1e21))).toBe('1e+21')
    expect(emit(integer(2))).toBe('2')
  })

  it('converts between number types', () => {
    expect(emit(arithmetic(state('total'), '*', toDouble(a)))).toBe('total * Double(a)')
    expect(emit(toDouble(state('sizes', arrayOf('integer')), arrayOf('double')))).toBe(
      'sizes.map { Double($0) }',
    )
  })

  it('counts an array by its elements and a string by its UTF-16 code units', () => {
    expect(emit(lengthOf(names))).toBe('names.count')
    expect(emit(lengthOf(state('title', 'string')))).toBe('title.utf16.count')
    expect(emit(lengthOf(choose(ready, names, list([], 'string'))))).toBe(
      '(ready ? names : []).count',
    )
  })

  it('writes an array with its elements', () => {
    expect(emit(list([ir.text('a'), ir.text('b')], 'string'))).toBe('["a", "b"]')
  })

  it('escapes what a Swift string cannot hold as written', () => {
    expect(emit(ir.text('say "hi"\n\\(name)\u0007'))).toBe('"say \\"hi\\"\\n\\\\(name)\\u{7}"')
  })

  it('interpolates everything that is not text', () => {
    const parts = [ir.text('"'), a, ir.text(' is '), literal(true, 'boolean')]
    expect(emit(ir.interpolate(parts))).toBe('"\\"\\(a) is \\(true)"')
    const light = choose(ready, ir.text('on'), ir.text('off'))
    expect(emit(ir.interpolate([ir.text('It is '), light]))).toBe(
      '"It is \\(ready ? "on" : "off")"',
    )
  })

  it('quotes a name that is a Swift keyword', () => {
    expect(emit(state('repeat', 'integer'))).toBe('`repeat`')
  })
})

describe('refusals', () => {
  it('does not turn an array into text yet', () => {
    expect(refusals(component({ view: text(ir.interpolate([names])) }))).toEqual([
      'unsupported-array-text',
    ])
  })

  it('keeps the names SwiftUI needs for itself', () => {
    expect(refusals(component({ state: [declare('body', integer(0))] }))).toEqual(['reserved-name'])
    expect(refusals(component({ state: [declare('$count', integer(0))] }))).toEqual([
      'unsupported-name',
    ])
    expect(refusals(component({ view: each({ items: names, item: '$name' }) }))).toEqual([
      'unsupported-name',
    ])
    expect(refusals(component({ state: [declare('Text', integer(0))] }))).toEqual(['reserved-name'])
  })

  it('tells items apart by themselves or by their position only', () => {
    const key = ir.interpolate([local('name', 'string'), ir.text('!')])
    expect(refusals(component({ view: each({ items: names, item: 'name', key }) }))).toEqual([
      'unsupported-key',
    ])
  })
})

describe('views', () => {
  it('writes an else that only holds another condition as else if', () => {
    const view = when(
      ready,
      [text(ir.text('Ready'))],
      [when(busy, [text(ir.text('Busy'))], [text(ir.text('Idle')), text(ir.text('Still'))])],
    )
    expect(body({ view })).toEqual([
      'if ready {',
      '    Text(verbatim: "Ready")',
      '} else if busy {',
      '    Text(verbatim: "Busy")',
      '} else {',
      '    Text(verbatim: "Idle")',
      '    Text(verbatim: "Still")',
      '}',
    ])
  })

  it('leaves out an empty else', () => {
    expect(body({ view: when(ready, [text(ir.text('Ready'))]) })).toEqual([
      'if ready {',
      '    Text(verbatim: "Ready")',
      '}',
    ])
  })

  it('repeats by position unless the item is its own key', () => {
    const name = local('name', 'string')
    const children = [text(name)]
    const repeated = (parts: Partial<ir.Each>) =>
      body({ view: each({ items: names, item: 'name', children, ...parts }) })[0]

    expect(repeated({})).toBe('ForEach(MvIndexed(names), id: \\.offset) { _, name in')
    expect(repeated({ index: 'at', key: local('at', 'integer') })).toBe(
      'ForEach(MvIndexed(names), id: \\.offset) { at, name in',
    )
    expect(repeated({ key: name })).toBe('ForEach(names, id: \\.self) { name in')
    expect(repeated({ index: 'at', key: name })).toBe(
      'ForEach(MvIndexed(names), id: \\.element) { at, name in',
    )
  })

  it('reaches a member that a local hides through self', () => {
    const count = state('count', 'integer')
    const view = each({
      items: state('counts', arrayOf('integer')),
      item: 'count',
      children: [button('Keep', assign(count, '=', local('count', 'integer')), call('reset'))],
    })
    expect(body({ view }).slice(1, 4)).toEqual([
      '    Button {',
      '        self.count = count',
      '        reset()',
    ])
  })
})

describe('watchers', () => {
  const count = state('count', 'integer')

  it('names the previous value first, as onChange does', () => {
    const named = (parts: Partial<ir.Watched> & Partial<Pick<ir.Watcher, 'immediate'>>) =>
      body({ watchers: [watch({ source: count, ...parts })] }).at(-2)

    expect(named({})).toBe('.onChange(of: count) {')
    expect(named({ value: 'next' })).toBe('.onChange(of: count) { _, next in')
    expect(named({ value: 'next', previous: 'last', immediate: true })).toBe(
      '.onChange(of: count, initial: true) { last, next in',
    )
  })

  it('groups a root that is not one view', () => {
    const view = when(ready, [text(ir.text('Ready'))])
    expect(body({ view, watchers: [watch({ source: count })] })).toEqual([
      'Group {',
      '    if ready {',
      '        Text(verbatim: "Ready")',
      '    }',
      '}',
      '.onChange(of: count) {',
      '}',
    ])
  })

  it('indents a modifier under a view that does not end in a brace', () => {
    const watched = watch({ source: count, body: [append(names, ir.text('changed'))] })
    expect(body({ view: text(ir.text('Hello')), watchers: [watched] })).toEqual([
      'Text(verbatim: "Hello")',
      '    .onChange(of: count) {',
      '        names.append("changed")',
      '    }',
    ])
  })
})

describe('components', () => {
  it('emits state, computed values, the view and functions in that order', () => {
    const count = state('count', 'integer')
    const { files } = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [
        component({
          state: [declare('count', integer(0)), declare('title', ir.text('Total'))],
          computed: [derive('isEmpty', compare(count, '==', integer(0)))],
          functions: [
            declareFunction('reset', {
              body: [
                {
                  kind: 'if',
                  condition: not(computed('isEmpty', 'boolean')),
                  then: [assign(count, '=', integer(0))],
                  else: [],
                  span,
                },
              ],
            }),
          ],
          view: {
            ...stack(text(state('title', 'string')), button('Reset')),
            axis: 'horizontal',
            spacing: 8,
          },
        }),
      ],
    })
    expect(files[0]?.contents).toBe(`// Generated by Mavis Compiler from test

import SwiftUI

struct Example: View {
    @State private var count: Int = 0
    @State private var title: String = "Total"

    private var isEmpty: Bool {
        count == 0
    }

    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: title)
            Button {
            } label: {
                Text(verbatim: "Reset")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
        }
    }

    private func reset() {
        if !isEmpty {
            count = 0
        }
    }
}
`)
  })
})

describe('objects', () => {
  const point = objectOf('Point')
  const origin = state('origin', point)
  const other = local('other', point)

  it('declares a model as an observable class with an initializer for its fields', () => {
    expect(members({ models: [model('Point', { x: 'integer', label: 'string' })] })).toEqual([
      '@Observable',
      'final class Point {',
      '    var x: Int',
      '    var label: String',
      '    init(x: Int, label: String) {',
      '        self.x = x',
      '        self.label = label',
      '    }',
      '}',
    ])
  })

  it('makes an object, reads a field and tells two objects apart', () => {
    expect(emit(object('Point', { x: integer(1), y: double(2) }))).toBe('Point(x: 1, y: 2.0)')
    expect(emit(member(origin, 'x', 'integer'))).toBe('origin.x')
    expect(emit(member(choose(ready, origin, other), 'x', 'integer'))).toBe(
      '(ready ? origin : other).x',
    )
    expect(emit(compare(other, '==', origin))).toBe('other === origin')
    expect(emit(logical(compare(other, '!=', origin), '&&', ready))).toBe(
      'other !== origin && ready',
    )
  })

  it('assigns and appends through a field', () => {
    const view = button(
      'Move',
      assign(member(origin, 'x', 'integer'), '+=', integer(1)),
      append(member(origin, 'tags', arrayOf('string')), ir.text('moved')),
    )
    expect(body({ view }).slice(1, 3)).toEqual([
      '    origin.x += 1',
      '    origin.tags.append("moved")',
    ])
  })

  it('refuses a model named like a type the view uses, and an object as text', () => {
    expect(refusals(component({ models: [model('Text', { value: 'string' })] }))).toEqual([
      'reserved-name',
    ])
    expect(refusals(component({ view: text(ir.interpolate([ir.text('At '), origin])) }))).toEqual([
      'unsupported-object-text',
    ])
  })
})

describe('functions', () => {
  it('declares parameters without labels and a result', () => {
    const twice = declareFunction('twice', {
      parameters: [parameter('value', 'integer'), parameter('label', 'string')],
      result: { kind: 'integer' },
      body: [giveBack(arithmetic(local('value', 'integer'), '*', integer(2), 'integer'))],
    })
    expect(members({ functions: [twice] })).toEqual([
      'private func twice(_ value: Int, _ label: String) -> Int {',
      '    return value * 2',
      '}',
    ])
    expect(emit(invoke('twice', [a, ir.text('a')], 'integer'))).toBe('twice(a, "a")')
  })

  it('drops a result in so many words, and writes nothing after a return', () => {
    const functions = [
      declareFunction('twice', { result: { kind: 'integer' }, body: [giveBack(integer(2))] }),
      declareFunction('run', {
        body: [call('twice'), call('run'), giveBack(), assign(a, '=', integer(1))],
      }),
    ]
    expect(members({ functions }).slice(3)).toEqual([
      'private func run() {',
      '    _ = twice()',
      '    run()',
      '    return',
      '}',
    ])
  })
})

describe('variables', () => {
  const run = (...body: ir.Statement[]) =>
    members({ functions: [declareFunction('run', { body })] }).slice(1, -1)

  it('declares one that changes as var and any other as let', () => {
    const total = local('total', 'integer')
    expect(
      run(
        variable('total', integer(0), true),
        variable('step', arithmetic(a, '+', integer(1), 'integer')),
        assign(total, '+=', local('step', 'integer')),
        assign(a, '=', total),
      ),
    ).toEqual(['    var total = 0', '    let step = a + 1', '    total += step', '    a = total'])
  })

  it('says the type of an array that is written with nothing in it', () => {
    const empty = list([], 'string')
    expect(
      run(
        variable('none', empty, true),
        variable('either', choose(ready, empty, empty)),
        variable('some', list([ir.text('Ana')], 'string')),
      ),
    ).toEqual([
      '    var none: [String] = []',
      '    let either: [String] = ready ? [] : []',
      '    let some = ["Ana"]',
    ])
  })

  it('reaches a member through self once a variable has its name', () => {
    expect(
      run(assign(b, '=', a), variable('a', integer(1)), assign(b, '=', local('a', 'integer'))),
    ).toEqual(['    b = a', '    let a = 1', '    b = a'])
    expect(run(variable('b', integer(1)), assign(a, '=', b))).toEqual([
      '    let b = 1',
      '    a = self.b',
    ])
  })
})

describe('array methods', () => {
  const sizes = state('sizes', arrayOf('integer'))
  const size = local('size', 'integer')
  const at = local('at', 'integer')
  const todos = state('todos', arrayOf(objectOf('Todo')))
  const todo = local('todo', objectOf('Todo'))
  const big = { of: sizes, item: 'size', body: compare(size, '>', integer(1)) }
  const late = { ...big, index: 'at', body: compare(size, '>', at) }

  it('hands each element to a closure that names it', () => {
    expect(emit(traverse('filter', big))).toBe('sizes.filter { size in size > 1 }')
    expect(
      emit(traverse('map', { ...big, body: arithmetic(size, '*', integer(2), 'integer') })),
    ).toBe('sizes.map { size in size * 2 }')
    expect(emit(traverse('some', big))).toBe('sizes.contains { size in size > 1 }')
    expect(emit(traverse('every', big))).toBe('sizes.allSatisfy { size in size > 1 }')
    expect(emit(lengthOf(traverse('filter', big)))).toBe('sizes.filter { size in size > 1 }.count')
  })

  it('takes the position from enumerated when the function asks for it', () => {
    expect(emit(traverse('filter', late))).toBe(
      'sizes.enumerated().filter { at, size in size > at }.map(\\.element)',
    )
    expect(emit(traverse('map', { ...late, body: arithmetic(size, '+', at, 'integer') }))).toBe(
      'sizes.enumerated().map { at, size in size + at }',
    )
    expect(emit(traverse('every', late))).toBe(
      'sizes.enumerated().allSatisfy { at, size in size > at }',
    )
    expect(emit(traverse('findIndex', late))).toBe(
      'sizes.enumerated().first { at, size in size > at }?.offset ?? -1',
    )
  })

  it('gives -1 for a position that is not found, apart from what is around it', () => {
    const where = traverse('findIndex', big)
    const first = search('indexOf', sizes, integer(2))
    expect(emit(where)).toBe('sizes.firstIndex { size in size > 1 } ?? -1')
    expect(emit(first)).toBe('sizes.firstIndex(of: 2) ?? -1')
    expect(emit(arithmetic(first, '+', integer(1), 'integer'))).toBe(
      '(sizes.firstIndex(of: 2) ?? -1) + 1',
    )
    expect(emit(compare(where, '!=', integer(-1)))).toBe(
      '(sizes.firstIndex { size in size > 1 } ?? -1) != -1',
    )
    expect(emit(choose(ready, first, integer(0)))).toBe('ready ? sizes.firstIndex(of: 2) ?? -1 : 0')
  })

  it('looks for a value by equality and for an object by which object it is', () => {
    expect(emit(search('includes', sizes, a))).toBe('sizes.contains(a)')
    expect(emit(search('includes', todos, todo))).toBe('todos.contains { $0 === todo }')
    expect(emit(search('indexOf', todos, todo))).toBe('todos.firstIndex { $0 === todo } ?? -1')
  })

  it('writes a closure as an argument where a brace is to follow', () => {
    const then = [assign(a, '=', integer(0))]
    const branch = (condition: ir.Expression): ir.Statement => ({
      kind: 'if',
      condition,
      then,
      else: [],
      span,
    })
    const conditions = members({
      functions: [
        declareFunction('run', {
          body: [
            branch(traverse('some', big)),
            branch(compare(lengthOf(traverse('filter', late)), '>', integer(0))),
            branch(traverse('every', { ...big, of: traverse('map', { ...big, body: size }) })),
            branch(compare(traverse('findIndex', big), '>', search('indexOf', todos, todo))),
            branch(search('includes', todos, todo)),
          ],
        }),
      ],
    })
      .filter((line) => line.includes('if '))
      .map((line) => line.trim())
    expect(conditions).toEqual([
      'if sizes.contains(where: { size in size > 1 }) {',
      'if sizes.enumerated().filter({ at, size in size > at }).map(\\.element).count > 0 {',
      'if sizes.map({ size in size }).allSatisfy({ size in size > 1 }) {',
      'if (sizes.firstIndex(where: { size in size > 1 }) ?? -1) > (todos.firstIndex(where: { $0 === todo }) ?? -1) {',
      'if todos.contains(where: { $0 === todo }) {',
    ])
    expect(body({ view: when(traverse('some', big), [text(ir.text('Big'))]) })[0]).toBe(
      'if sizes.contains(where: { size in size > 1 }) {',
    )
  })

  it('folds with reduce, from the value to start from', () => {
    const sum = local('sum', 'integer')
    const total = fold({
      of: sizes,
      initial: integer(0),
      total: 'sum',
      item: 'size',
      body: arithmetic(sum, '+', size, 'integer'),
    })
    expect(emit(total)).toBe('sizes.reduce(0) { sum, size in sum + size }')
    expect(emit(arithmetic(total, '*', integer(2), 'integer'))).toBe(
      'sizes.reduce(0) { sum, size in sum + size } * 2',
    )
    expect(emit(fold({ ...total, of: traverse('filter', big) }))).toBe(
      'sizes.filter { size in size > 1 }.reduce(0) { sum, size in sum + size }',
    )
    const part = local('sum')
    const halves = fold({
      ...total,
      initial: double(0),
      body: arithmetic(part, '+', arithmetic(toDouble(size), '/', double(2))),
    })
    expect(emit(halves)).toBe('sizes.reduce(0.0) { sum, size in sum + Double(size) / 2.0 }')
  })

  it('gives reduce its closure in parentheses before a brace', () => {
    const total = fold({
      of: sizes,
      initial: integer(0),
      total: 'sum',
      item: 'size',
      body: arithmetic(local('sum', 'integer'), '+', size, 'integer'),
    })
    expect(body({ view: when(compare(total, '>', integer(9)), [text(ir.text('Many'))]) })[0]).toBe(
      'if sizes.reduce(0, { sum, size in sum + size }) > 9 {',
    )
  })

  it('reaches a member through self inside a closure that names an element like it', () => {
    const hidden = { of: sizes, item: 'b', body: compare(local('b', 'integer'), '>', b) }
    expect(emit(traverse('filter', hidden))).toBe('sizes.filter { b in b > self.b }')
  })

  it('puts arrays end to end with +', () => {
    const more = concat([sizes, list([integer(3)], 'integer'), sizes], 'integer')
    expect(emit(more)).toBe('sizes + [3] + sizes')
    expect(emit(concat([sizes], 'integer'))).toBe('sizes')
    expect(emit(lengthOf(more))).toBe('(sizes + [3] + sizes).count')
    expect(emit(concat([choose(ready, sizes, sizes), sizes], 'integer'))).toBe(
      '(ready ? sizes : sizes) + sizes',
    )
  })

  it('takes elements out through a helper that counts as splice does', () => {
    const { files } = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [
        component({
          functions: [declareFunction('drop', { body: [remove(sizes, a, integer(1))] })],
        }),
      ],
    })
    const lines = files[0]!.contents.split('\n')
    expect(lines).toContain('        sizes.remove(from: a, count: 1)')
    expect(lines.slice(lines.indexOf('}') + 1)).toEqual([
      '',
      'private extension Array {',
      "    /// JavaScript's `splice(start, count)`: a start below zero counts from the end, and",
      '    /// what falls outside the array is left out.',
      '    mutating func remove(from start: Int, count: Int) {',
      '        let first = start < 0 ? Swift.max(self.count + start, 0) : Swift.min(start, self.count)',
      '        removeSubrange(first..<first + Swift.min(Swift.max(count, 0), self.count - first))',
      '    }',
      '}',
      '',
    ])
    const plain = swiftui.emit({ version: ir.IR_VERSION, models: [], components: [component({})] })
    expect(plain.files[0]!.contents).not.toContain('extension')
  })

  it('refuses a position with a fraction and a search that finds NaN', () => {
    const prices = state('prices', arrayOf('double'))
    const drop = declareFunction('drop', { body: [remove(sizes, double(0.5), integer(1))] })
    expect(refusals(component({ functions: [drop] }))).toEqual(['unsupported-position'])
    const found = derive('found', search('includes', prices, double(1.5)))
    expect(refusals(component({ computed: [found] }))).toEqual(['unsupported-search'])
  })
})

describe('inputs', () => {
  const form = state('form', objectOf('Form'))
  const draft = state('draft', 'string')

  it('binds a text field to a state or to a field reached from one', () => {
    expect(body({ view: input(draft, 'Name') })).toEqual([
      'TextField(text: $draft) {',
      '    Text(verbatim: "Name")',
      '}',
    ])
    const city = member(member(form, 'address', objectOf('Address')), 'city', 'string')
    expect(body({ view: input(city) })[0]).toBe('TextField(text: $form.address.city) {')
  })

  it('binds through the object when no state leads to the field', () => {
    const todo = local('todo', objectOf('Todo'))
    const view = each({
      items: state('todos', arrayOf(objectOf('Todo'))),
      item: 'todo',
      children: [toggle(member(todo, 'done', 'boolean'))],
    })
    expect(body({ view }).slice(1, 4)).toEqual([
      '    MvRow {',
      '        Toggle(isOn: Bindable(todo).done) {}',
      '            .labelsHidden()',
    ])
  })

  it('reaches the projection of a state that a local hides through self', () => {
    const view = each({ items: names, item: 'draft', children: [input(draft)] })
    expect(body({ view })[1]).toBe('    TextField(text: self.$draft) {')
  })

  it('lines a modifier up under the one a switch already has', () => {
    expect(body({ view: toggle(ready), watchers: [watch({ source: ready })] })).toEqual([
      'Toggle(isOn: $ready) {}',
      '    .labelsHidden()',
      '    .onChange(of: ready) {',
      '    }',
    ])
  })
})

describe('repetitions', () => {
  const rows = state('rows', 'integer')
  const todos = state('todos', arrayOf(objectOf('Todo')))
  const todo = local('todo', objectOf('Todo'))
  const row = local('row', 'integer')

  it('tells objects apart by a field', () => {
    const repeated = (parts: Partial<ir.Each>) =>
      body({ view: each({ items: todos, item: 'todo', ...parts }) })[0]

    expect(repeated({ key: member(todo, 'id', 'integer') })).toBe(
      'ForEach(todos, id: \\.id) { todo in',
    )
    expect(repeated({ index: 'at', key: member(todo, 'id', 'integer') })).toBe(
      'ForEach(MvIndexed(todos), id: \\.element.id) { at, todo in',
    )
    const owner = member(todo, 'owner', objectOf('Person'))
    expect(repeated({ key: member(owner, 'name', 'string') })).toBe(
      'ForEach(todos, id: \\.owner.name) { todo in',
    )
  })

  it('counts from 1 over a range that may be empty', () => {
    const repeated = (count: ir.Expression, parts: Partial<ir.Each> = {}) =>
      body({ view: each({ items: sequence(count, 'integer'), item: 'row', ...parts }) })[0]

    expect(repeated(rows)).toBe('ForEach(1..<rows + 1, id: \\.self) { row in')
    expect(repeated(integer(5), { key: row })).toBe('ForEach(1...5, id: \\.self) { row in')
    expect(repeated(choose(ready, a, b))).toBe(
      'ForEach(1..<(ready ? a : b) + 1, id: \\.self) { row in',
    )
    expect(repeated(rows, { index: 'at' })).toBe(
      'ForEach(MvIndexed(1..<rows + 1), id: \\.offset) { at, row in',
    )
    expect(emit(lengthOf(sequence(rows, 'integer')))).toBe('Array(1..<rows + 1).count')
  })

  it('refuses a key or a count that Swift cannot take', () => {
    const keyed = (key: ir.Expression) =>
      refusals(component({ view: each({ items: todos, item: 'todo', key }) }))

    expect(keyed(todo)).toEqual(['unsupported-key'])
    expect(keyed(member(todo, 'tags', arrayOf('string')))).toEqual(['unsupported-key'])
    expect(keyed(arithmetic(member(todo, 'id', 'integer'), '+', integer(1), 'integer'))).toEqual([
      'unsupported-key',
    ])
    const half = each({ items: sequence(state('half', 'double'), 'integer'), item: 'row' })
    expect(refusals(component({ view: half }))).toEqual(['unsupported-count'])
  })
})

describe('several sources', () => {
  const count = state('count', 'integer')
  const title = state('title', 'string')

  it('watches them as one value and names what the callback asked for', () => {
    const watcher = watchAll([watched(count, 'count'), watched(title)], {
      immediate: true,
      body: [assign(a, '=', local('count', 'integer'))],
    })
    expect(body({ watchers: [watcher] }).slice(-5)).toEqual([
      'VStack(spacing: 0) {}',
      '.onChange(of: [count, title] as [AnyHashable], initial: true) {',
      '    let count = self.count',
      '    a = count',
      '}',
    ])
  })

  it('refuses their previous values', () => {
    const watcher = watchAll([watched(count, 'next', 'last'), watched(title)])
    expect(refusals(component({ watchers: [watcher] }))).toEqual(['unsupported-watch'])
  })
})

describe('effects', () => {
  const count = state('count', 'integer')
  const total = state('total', 'integer')
  const form = state('form', objectOf('Form'))
  const twice = computed('twice', 'integer')
  const derived = [derive('twice', arithmetic(count, '*', integer(2), 'integer'))]

  const ran = (parts: Partial<ir.Component>, ...statements: ir.Statement[]) =>
    body({ ...parts, effects: [effect(...statements)] }).find((line) => line.startsWith('.on'))

  it('runs again for the one thing it reads', () => {
    expect(body({ effects: [effect(assign(total, '=', count))] }).slice(-3)).toEqual([
      '.onChange(of: count, initial: true) {',
      '    total = count',
      '}',
    ])
  })

  it('reads through conditions, fields, computed values and the functions it calls', () => {
    const name = member(form, 'name', 'string')
    const functions = [
      declareFunction('label', {
        parameters: [parameter('prefix', 'string')],
        result: { kind: 'string' },
        body: [giveBack(ir.interpolate([local('prefix', 'string'), name]))],
      }),
    ]
    const statement: ir.Statement = {
      kind: 'if',
      condition: ready,
      then: [assign(state('title', 'string'), '=', invoke('label', [ir.text('To ')], 'string'))],
      else: [assign(total, '=', twice)],
      span,
    }
    expect(ran({ functions, computed: derived }, statement)).toBe(
      '.onChange(of: [ready, form.name, twice] as [AnyHashable], initial: true) {',
    )
  })

  it('counts an object it uses whole by which object it is', () => {
    const picked = state('picked', objectOf('Form'))
    expect(ran({}, assign(picked, '=', form))).toBe(
      '.onChange(of: ObjectIdentifier(form), initial: true) {',
    )
    const all = state('all', arrayOf(objectOf('Form')))
    const kept = state('kept', arrayOf(objectOf('Form')))
    expect(ran({}, assign(kept, '=', all), assign(total, '=', count))).toBe(
      '.onChange(of: [all.map { ObjectIdentifier($0) }, count] as [AnyHashable], initial: true) {',
    )
  })

  it('lets an effect change a field of an object that it reads another field of', () => {
    const statement = assign(member(form, 'label', 'string'), '=', member(form, 'name', 'string'))
    expect(ran({}, statement)).toBe(
      '.onChange(of: [ObjectIdentifier(form), form.name] as [AnyHashable], initial: true) {',
    )
  })

  it('refuses an effect that would run itself again', () => {
    const refused = (parts: Partial<ir.Component>, ...statements: ir.Statement[]) => {
      const { diagnostics } = swiftui.emit({
        version: ir.IR_VERSION,
        models: [],
        components: [component({ ...parts, effects: [effect(...statements)] })],
      })
      return diagnostics.map(({ message }) => message)
    }
    const changes = (path: string) =>
      `An effect that changes what it reads is not supported yet, and this one changes ${path}`

    expect(refused({}, assign(count, '+=', integer(1)))).toEqual([changes('count')])
    expect(refused({}, append(names, ir.text('again')))).toEqual([changes('names')])
    expect(
      refused({ computed: derived }, assign(total, '=', twice), assign(count, '=', integer(0))),
    ).toEqual([changes('count')])
    expect(
      refused({}, assign(total, '=', member(form, 'age', 'integer')), assign(form, '=', form)),
    ).toEqual([changes('form')])
    expect(refused({}, assign(total, '=', integer(0)))).toEqual([
      'An effect that reads nothing is not supported yet',
    ])
  })

  it('reads a field on every element that a function of a method goes through', () => {
    const todos = state('todos', arrayOf(objectOf('Todo')))
    const todo = local('todo', objectOf('Todo'))
    const done = member(todo, 'done', 'boolean')
    const open = traverse('filter', { of: todos, item: 'todo', body: not(done) })
    const titles = traverse('map', {
      of: open,
      item: 'todo',
      body: member(todo, 'title', 'string'),
    })
    expect(ran({}, assign(names, '=', titles))).toBe(
      '.onChange(of: [todos.map { ObjectIdentifier($0) }, todos.map { todo in todo.done }, todos.map { todo in todo.title }] as [AnyHashable], initial: true) {',
    )
  })

  it('reads through a variable that names an object which state holds', () => {
    const held = local('held', objectOf('Form'))
    expect(
      ran(
        {},
        variable('held', form),
        assign(state('title', 'string'), '=', member(held, 'name', 'string')),
      ),
    ).toBe('.onChange(of: [ObjectIdentifier(form), form.name] as [AnyHashable], initial: true) {')
  })

  it('takes two names for objects of one kind as names for one object', () => {
    const picked = state('picked', objectOf('Form'))
    const { diagnostics } = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [
        component({
          effects: [
            effect(
              assign(total, '=', member(form, 'age', 'integer')),
              assign(member(picked, 'age', 'integer'), '=', integer(1)),
            ),
          ],
        }),
      ],
    })
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'An effect that changes what it reads is not supported yet, and this one changes picked.age',
    ])
  })

  it('refuses an effect that reads an object which it only gets as it runs', () => {
    const functions = [
      declareFunction('current', { result: objectOf('Form'), body: [giveBack(form)] }),
    ]
    const name = member(invoke('current', [], objectOf('Form')), 'name', 'string')
    const { diagnostics } = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [
        component({ functions, effects: [effect(assign(state('title', 'string'), '=', name))] }),
      ],
    })
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'What this effect reads cannot be told ahead: it reads an object that it only gets as it runs',
    ])
  })

  it('refuses an effect whose reads depend on an object it is handed', () => {
    const functions = [
      declareFunction('rename', { parameters: [parameter('who', objectOf('Form'))] }),
    ]
    expect(refusals(component({ functions, effects: [effect(call('rename', form))] }))).toEqual([
      'unsupported-effect',
    ])
  })
})

describe('props and events', () => {
  const size = prop('size', 'integer')
  const tile = component({
    name: 'Tile',
    props: [accept('label', 'string'), accept('size', 'integer')],
    events: [
      event('grown', parameter('size', 'integer')),
      event('item-removed', parameter('at', 'integer'), parameter('label', 'string')),
      event('cleared'),
    ],
  })

  it('declares a prop as a constant and an event as a closure that may be left out', () => {
    const { props, events } = tile
    expect(members({ props, events, state: [declare('count', integer(0))] })).toEqual([
      'let label: String',
      'let size: Int',
      'var onGrown: (Int) -> Void = { _ in }',
      'var onItemRemoved: (Int, String) -> Void = { _, _ in }',
      'var onCleared: () -> Void = {}',
      '@State private var count: Int = 0',
    ])
  })

  it('reads a prop by its name and raises an event by calling its closure', () => {
    const grow = declareFunction('grow', {
      parameters: [parameter('size', 'integer'), parameter('onCleared', 'integer')],
      body: [
        raise('grown', arithmetic(size, '+', local('size', 'integer'), 'integer')),
        raise('cleared'),
      ],
    })
    expect(members({ ...tile, name: 'Example', functions: [grow] }).slice(-4)).toEqual([
      'private func grow(_ size: Int, _ onCleared: Int) {',
      '    onGrown(self.size + size)',
      '    self.onCleared()',
      '}',
    ])
    expect(body({ props: tile.props, view: text(ir.interpolate([size])) })).toEqual([
      'Text(verbatim: "\\(size)")',
    ])
  })

  it('shows a component on one line when it is only given props', () => {
    const given = { size: a, label: ir.text('First') }
    expect(body({ view: stack(show('Tile', given)) }, tile)).toEqual([
      'VStack(spacing: 0) {',
      '    Tile(label: "First", size: a)',
      '}',
    ])
  })

  it('gives handlers as closures, in the order the component declares its events', () => {
    const shown = show(
      'Tile',
      { label: ir.text('First'), size: a },
      handle('cleared', [], assign(a, '=', integer(0))),
      handle('item-removed', ['at'], assign(b, '=', local('at', 'integer'))),
      handle('grown', ['a'], assign(a, '=', local('a', 'integer'))),
    )
    expect(body({ view: shown }, tile)).toEqual([
      'Tile(',
      '    label: "First",',
      '    size: a,',
      '    onGrown: { a in',
      '        self.a = a',
      '    },',
      '    onItemRemoved: { at, _ in',
      '        b = at',
      '    },',
      '    onCleared: {',
      '        a = 0',
      '    }',
      ')',
    ])
  })

  it('puts a modifier under a component as it does under any view', () => {
    const watching = [watch({ source: a, body: [assign(b, '=', a)] })]
    const cleared = handle('cleared', [])
    const given = { label: ir.text('First'), size: a }
    expect(body({ watchers: watching, view: show('Tile', given) }, tile).slice(0, 2)).toEqual([
      'Tile(label: "First", size: a)',
      '    .onChange(of: a) {',
    ])
    expect(
      body({ watchers: watching, view: show('Tile', given, cleared) }, tile).slice(-4),
    ).toEqual([')', '.onChange(of: a) {', '    b = a', '}'])
  })

  it('watches a prop like state, for a watcher and for an effect', () => {
    const total = state('total', 'integer')
    const { props, events } = tile
    const told = [watch({ source: size, body: [raise('grown', size)] })]
    expect(body({ props, events, watchers: told }).slice(-3)).toEqual([
      '.onChange(of: size) {',
      '    onGrown(size)',
      '}',
    ])
    expect(body({ props, effects: [effect(assign(total, '=', size))] }).slice(-3)).toEqual([
      '.onChange(of: size, initial: true) {',
      '    total = size',
      '}',
    ])
  })

  it('refuses an effect that raises an event, itself or through a function', () => {
    const { props, events } = tile
    const tell = declareFunction('tell', { body: [raise('grown', size)] })
    const refused = (...statements: ir.Statement[]) =>
      swiftui
        .emit({
          version: ir.IR_VERSION,
          models: [],
          components: [
            component({ props, events, functions: [tell], effects: [effect(...statements)] }),
          ],
        })
        .diagnostics.map(({ message }) => message)
    const raises =
      'An effect that raises an event is not supported yet, and this one raises grown: watch what it depends on'
    expect(refused(raise('grown', size))).toEqual([raises])
    expect(refused(assign(a, '=', size), call('tell'))).toEqual([raises])
  })

  it('keeps the names of views and of their closures for themselves', () => {
    const named = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [component({ name: 'Text' }), component({ view: show('Text') })],
    })
    expect(named.diagnostics).toEqual([])
    expect(named.files.map(({ path }) => path)).toEqual([
      'Views/TextView.swift',
      'Views/Example.swift',
    ])
    expect(named.files[1]!.contents).toContain('TextView()')
    expect(refusals(component({ models: [model('Tile', {})] }), tile)).toEqual(['reserved-name'])
    expect(refusals(component({ state: [declare('Tile', integer(0))] }), tile)).toEqual([
      'reserved-name',
    ])
    expect(
      refusals(component({ props: [accept('onCleared', 'string')], events: [event('cleared')] })),
    ).toEqual(['reserved-name'])
    expect(refusals(component({ events: [event('item-removed'), event('itemRemoved')] }))).toEqual([
      'reserved-name',
    ])
    expect(refusals(component({ view: show('Missing') }))).toEqual(['unknown-component'])
  })
})

describe('models of the module', () => {
  const point = model('Point', { x: 'integer', label: 'string' })
  const emitted = (models: ir.Model[], ...components: ir.Component[]) =>
    swiftui.emit({ version: ir.IR_VERSION, models, components })

  it('writes each as a file of its own, which needs no view', () => {
    const { files, diagnostics } = emitted([point], component({}))
    expect(diagnostics).toEqual([])
    expect(files.map(({ path }) => path)).toEqual(['Models/Point.swift', 'Views/Example.swift'])
    expect(files[0]!.contents.split('\n')).toEqual([
      '// Generated by Mavis Compiler from test',
      '',
      'import Observation',
      '',
      '@Observable',
      'final class Point {',
      '    var x: Int',
      '    var label: String',
      '',
      '    init(x: Int, label: String) {',
      '        self.x = x',
      '        self.label = label',
      '    }',
      '}',
      '',
    ])
  })

  it('lets a view hide one behind a model of its own, and nothing else take its name', () => {
    const codes = (...components: ir.Component[]) =>
      emitted([point], ...components).diagnostics.map(({ code }) => code)
    expect(codes(component({ models: [model('Point', { y: 'integer' })] }))).toEqual([])
    expect(codes(component({ state: [declare('Point', integer(0))] }))).toEqual(['reserved-name'])
    expect(codes(component({ name: 'Point' }))).toEqual(['reserved-name'])
    expect(emitted([model('Text', {})], component({})).diagnostics.map(({ code }) => code)).toEqual(
      ['reserved-name'],
    )
  })
})

describe('what JavaScript itself gives', () => {
  const name = state('name', 'string')
  const price = state('price')

  /** The extensions a file ends with: what each extends and the first line of each member. */
  function helpers(...views: ir.Expression[]): string[] {
    const { files, diagnostics } = swiftui.emit({
      version: ir.IR_VERSION,
      models: [],
      components: [
        component({ view: stack(...views.map((value) => text(ir.interpolate([value])))) }),
      ],
    })
    expect(diagnostics).toEqual([])
    const lines = files[0]!.contents.split('\n')
    return lines
      .slice(lines.indexOf('}') + 1)
      .filter((line) => /^private extension|^    (var |func |init\()/.test(line))
      .map((line) => line.trim().replace(/ \{$/, ''))
  }

  it('rewrites a string with the methods Swift has, in no language in particular', () => {
    expect(emit(rewrite('toUpperCase', name))).toBe('name.uppercased(with: nil)')
    expect(emit(rewrite('toLowerCase', rewrite('trim', name)))).toBe(
      'name.trimmed.lowercased(with: nil)',
    )
  })

  it('looks for a string at a start, at an end and anywhere', () => {
    expect(emit(match('startsWith', name, ir.text('A')))).toBe('name.hasPrefix("A")')
    expect(emit(match('endsWith', name, name))).toBe('name.hasSuffix(name)')
    expect(emit(match('includes', name, ir.text('an')))).toBe('name.contains("an")')
    expect(emit(match('includes', name, ir.text('')))).toBe('name.includes("")')
    expect(emit(not(match('includes', name, name)))).toBe('!name.includes(name)')
  })

  it('reads and writes numbers through the helpers that count as JavaScript does', () => {
    expect(emit(parse(name))).toBe('Double(parsing: name)')
    expect(emit(isNaN(parse(name)))).toBe('Double(parsing: name).isNaN')
    expect(emit(fixed(price, 2))).toBe('price.fixed(2)')
    expect(emit(fixed(arithmetic(price, '*', double(2)), 0))).toBe('(price * 2.0).fixed(0)')
    expect(emit(ir.interpolate([ir.text('Price: '), price, a]))).toBe(
      '"Price: \\(price.text)\\(a)"',
    )
    expect(emit(ir.interpolate([arithmetic(price, '/', double(2))]))).toBe(
      '"\\((price / 2.0).text)"',
    )
  })

  it('rounds a double the way it is asked to', () => {
    expect(emit(round('round', price))).toBe('price.roundedHalfUp')
    expect(emit(round('floor', price))).toBe('price.rounded(.down)')
    expect(emit(round('ceil', arithmetic(price, '+', double(1))))).toBe(
      '(price + 1.0).rounded(.up)',
    )
    expect(emit(round('trunc', price))).toBe('price.rounded(.towardZero)')
    expect(emit(abs(arithmetic(a, '-', b, 'integer'), 'integer'))).toBe('abs(a - b)')
  })

  it('ends a file with the helpers it used and the ones those are written with', () => {
    expect(helpers(ir.text('plain'), a)).toEqual([])
    expect(helpers(price)).toEqual(['private extension Double', 'var text: String'])
    expect(helpers(fixed(price, 2))).toEqual([
      'private extension Double',
      'var text: String',
      'func fixed(_ digits: Int) -> String',
    ])
    expect(helpers(parse(name), round('round', price), match('includes', name, name))).toEqual([
      'private extension String',
      'var trimmed: String',
      'func includes(_ other: String) -> Bool',
      'private extension Double',
      'var text: String',
      'init(parsing text: String)',
      'var roundedHalfUp: Double',
    ])
  })
})
