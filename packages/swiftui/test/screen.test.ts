import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  assign,
  barItem,
  component,
  declare,
  integer,
  literal,
  navigation,
  screen,
  span,
  stack,
  state,
  styled,
  text,
  watch,
} from '../../../test/support/ir.js'
import { swiftui } from '../src/index.js'

function body(parts: Partial<ir.Component>, platform?: ir.Platform): string[] {
  const { files, diagnostics } = swiftui.emit(
    { version: ir.IR_VERSION, models: [], components: [component(parts)] },
    { platform },
  )
  expect(diagnostics).toEqual([])
  const lines = files[0]!.contents.split('\n')
  const start = lines.indexOf('    var body: some View {')
  return lines.slice(start + 1, lines.indexOf('    }', start)).map((line) => line.slice(8))
}

const hello = text(literal('Hello', 'string'))
const whole = styled(hello, { width: 'fill', height: 'fill' })
const count = state('count', 'integer')
const add = assign(count, '+=', integer(1))

/** The label of the one item of a bar. */
function labelOf(item: Partial<ir.BarItem>): string[] {
  const lines = body({ view: screen(whole, 'Home', barItem(item)) })
  const start = lines.findIndex((line) => line.trim() === '} label: {')
  const end = lines.indexOf(lines[start]!.replace('} label: {', '}'), start)
  return lines.slice(start + 1, end).map((line) => line.trim())
}

describe('a screen', () => {
  it('gives its title to the navigation it is in, which is small until it is said to be large', () => {
    expect(body({ view: screen(whole, 'Home') })).toEqual([
      'Text(verbatim: "Hello")',
      '    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)',
      '    .navigationTitle(Text(verbatim: "Home"))',
      '    .toolbarTitleDisplayMode(.inline)',
    ])
    const large = screen(whole, 'Home')
    expect(body({ view: { ...large, bar: { ...large.bar!, isLarge: true } } }).at(-1)).toBe(
      '    .toolbarTitleDisplayMode(.large)',
    )
  })

  it('has its title worked out from what it shows', () => {
    const view = screen(whole, ir.interpolate([count, ir.text(' taps')]))
    expect(
      body({
        state: [declare('count', integer(0))],
        view,
      }),
    ).toContain('    .navigationTitle(Text(verbatim: "\\(count) taps"))')
  })

  it('writes what it is drawn over and its bar under what it holds, whatever that ends on', () => {
    const sky = { red: 0, green: 122, blue: 255, alpha: 1 }
    const view = {
      ...screen(styled(stack(hello), { width: 'fill', height: 'fill' }), 'Home'),
      background: sky,
    }
    expect(body({ view })).toEqual([
      'VStack(spacing: 0) {',
      '    Text(verbatim: "Hello")',
      '}',
      '.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)',
      '.background(Color(red: 0, green: 122 / 255, blue: 1))',
      '.navigationTitle(Text(verbatim: "Home"))',
      '.toolbarTitleDisplayMode(.inline)',
    ])
  })

  it('hides the bar it has none of', () => {
    expect(body({ view: { ...screen(whole), bar: undefined } }).at(-1)).toBe(
      '    .toolbar(.hidden, for: .navigationBar)',
    )
  })

  it('has the one size of title that a window has on a Mac, and hides the bar of the window', () => {
    const large = screen(whole, 'Home')
    const view = { ...large, bar: { ...large.bar!, isLarge: true } }
    expect(body({ view }, 'desktop').at(-1)).toBe('    .navigationTitle(Text(verbatim: "Home"))')
    expect(body({ view: { ...large, bar: undefined } }, 'desktop').at(-1)).toBe(
      '    .toolbar(.hidden, for: .windowToolbar)',
    )
  })

  it('is in the navigation that its component starts, when it starts one', () => {
    expect(body({ view: navigation(screen(whole, 'Home')) })).toEqual([
      'NavigationStack {',
      '    Text(verbatim: "Hello")',
      '        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)',
      '        .navigationTitle(Text(verbatim: "Home"))',
      '        .toolbarTitleDisplayMode(.inline)',
      '}',
    ])
  })

  it('is watched from outside the navigation', () => {
    const watched = body({
      view: navigation(screen(whole, 'Home')),
      watchers: [watch({ source: count, body: [add] })],
    })
    expect(watched[5]).toBe('}')
    expect(watched[6]).toMatch(/^\.onChange\(of: count\)/)
  })
})

describe('the items of a bar', () => {
  const view = screen(
    whole,
    'Home',
    barItem({ label: literal('Edit', 'string'), action: [add] }),
    barItem({ label: literal('Save', 'string'), placement: 'trailing' }),
  )

  it('are at the sides of the toolbar of the window on a Mac', () => {
    const placed = body({ view }, 'desktop').filter((line) => line.includes('ToolbarItem'))
    expect(placed.map((line) => line.trim())).toEqual([
      'ToolbarItem(placement: .navigation) {',
      'ToolbarItem(placement: .primaryAction) {',
    ])
  })

  it('are buttons at the side they are put, in the order they are written', () => {
    expect(body({ view }).slice(4)).toEqual([
      '    .toolbar {',
      '        ToolbarItem(placement: .topBarLeading) {',
      '            Button {',
      '                count += 1',
      '            } label: {',
      '                Text(verbatim: "Edit")',
      '            }',
      '        }',
      '        ToolbarItem(placement: .topBarTrailing) {',
      '            Button {',
      '            } label: {',
      '                Text(verbatim: "Save")',
      '            }',
      '        }',
      '    }',
    ])
  })

  it('are there while their condition holds', () => {
    const isEditing = state('isEditing', 'boolean')
    const done = barItem({ label: literal('Done', 'string'), placement: 'trailing' })
    const edit = barItem({ label: literal('Edit', 'string'), placement: 'trailing' })
    const entry: ir.BarWhen = {
      kind: 'when',
      condition: isEditing,
      then: [done],
      else: [edit],
      span,
    }
    const lines = body({ view: screen(whole, 'Home', entry) }).map((line) => line.trim())
    expect(lines.slice(4)).toEqual([
      '.toolbar {',
      'if isEditing {',
      'ToolbarItem(placement: .topBarTrailing) {',
      'Button {',
      '} label: {',
      'Text(verbatim: "Done")',
      '}',
      '}',
      '} else {',
      'ToolbarItem(placement: .topBarTrailing) {',
      'Button {',
      '} label: {',
      'Text(verbatim: "Edit")',
      '}',
      '}',
      '}',
      '}',
    ])
    const only: ir.BarWhen = { ...entry, else: [] }
    expect(
      body({ view: screen(whole, 'Home', only) }).filter((line) => line.includes('else')),
    ).toEqual([])
  })

  it('show a symbol, and say what it is called when it is called something', () => {
    expect(labelOf({ icon: { kind: 'symbol', name: 'edit' } })).toEqual([
      'Image(systemName: "square.and.pencil")',
    ])
    expect(
      labelOf({ icon: { kind: 'symbol', name: 'add' }, label: literal('New', 'string') }),
    ).toEqual(['Label {', 'Text(verbatim: "New")', '} icon: {', 'Image(systemName: "plus")', '}'])
  })

  it('show for a standard action what UIKit shows, under a name the app can translate', () => {
    expect(labelOf({ icon: { kind: 'standard', action: 'close' } })).toEqual([
      'Label {',
      'Text("Close")',
      '} icon: {',
      'Image(systemName: "xmark")',
      '}',
    ])
    expect(labelOf({ icon: { kind: 'standard', action: 'edit' } })).toEqual(['Text("Edit")'])
    expect(labelOf({ icon: { kind: 'standard', action: 'done' } })).toEqual([
      'Text("Done")',
      '.fontWeight(.semibold)',
    ])
  })

  it('are called what the screen calls them, which a standard action leaves to it', () => {
    expect(
      labelOf({ icon: { kind: 'standard', action: 'add' }, label: literal('New entry', 'string') }),
    ).toEqual([
      'Label {',
      'Text(verbatim: "New entry")',
      '} icon: {',
      'Image(systemName: "plus")',
      '}',
    ])
  })
})
