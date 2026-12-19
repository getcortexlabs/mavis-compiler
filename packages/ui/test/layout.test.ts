import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { AuthoredFile } from '@getcortexlabs/mavis-compiler-typescript'
import { describe, expect, it } from 'vitest'
import { assign, literal, show, span, state } from '../../../test/support/ir.js'
import type { Element, Node } from '../src/element.js'
import { resolveView } from '../src/elements/index.js'
import { SCREEN, type Room } from '../src/elements/room.js'
import { readSheet } from '../src/style/sheet.js'

function element(
  tag: string,
  attributes: Record<string, string> = {},
  ...children: Node[]
): Element {
  return {
    kind: 'element',
    tag,
    attributes: Object.entries(attributes).map(([name, value]) => ({
      name,
      value: ir.text(value),
      span,
    })),
    events: [],
    model: undefined,
    children,
    span,
  }
}

function tapped(node: Element, ...action: ir.Statement[]): Element {
  return { ...node, events: [{ name: 'click', action, span }] }
}

const label = (attributes: Record<string, string> = {}) => element('Text', attributes)

function resolve(node: Node, room: Room = SCREEN, css = '') {
  const diagnostics: ir.Diagnostic[] = []
  const shown: [string, Room][] = []
  const given: [string, string, ir.View[]][] = []
  const slots: [string, Room][] = []
  const view = resolveView(node, {
    diagnostics,
    sheet: readSheet([{ text: css, offset: 0 }], new AuthoredFile('Card.vue', css), diagnostics),
    room,
    isRoot: true,
    shows: ({ component }, at) => shown.push([component, at]),
    gives: (component, { slot }, into) => given.push([component, slot, into]),
    places: ({ name }, at) => slots.push([name, at]),
  })
  return { view, shown, given, slots, refused: diagnostics.map(({ code }) => code) }
}

/** The styles of the children of a layout, which is laid out as a screen. */
function inside(tag: string, attributes: Record<string, string>, ...children: Node[]): ir.Style[] {
  const { view, refused } = resolve(element(tag, attributes, ...children))
  expect(refused).toEqual([])
  if (view?.kind !== 'stack') throw new Error(`${tag} is not a stack`)
  return view.children.map((child) => ('style' in child ? child.style : {}))
}

function styleOf(node: Node, room?: Room): ir.Style {
  const { view, refused } = resolve(node, room)
  expect(refused).toEqual([])
  if (!view || !('style' in view)) throw new Error('No view with a style')
  return view.style
}

describe('the room an element has', () => {
  it('fills a screen both ways', () => {
    expect(styleOf(element('Stack'))).toEqual({ width: 'fill', height: 'fill' })
  })

  it('fills a stack across it and takes what it needs along it', () => {
    expect(inside('Stack', {}, label(), element('Stack'))).toEqual([
      { width: 'fill' },
      { width: 'fill' },
    ])
    expect(inside('Stack', { axis: 'horizontal' }, label())).toEqual([{ height: 'fill' }])
  })

  it('stands where it is told to instead of stretching', () => {
    expect(
      inside(
        'Stack',
        {},
        label({ horizontalAlignment: 'center' }),
        label({ horizontalAlignment: 'right' }),
        label({ horizontalAlignment: 'left', verticalAlignment: 'bottom' }),
      ),
    ).toEqual([{ horizontal: 'center' }, { horizontal: 'end' }, { horizontal: 'start' }])
    expect(inside('Stack', { axis: 'horizontal' }, label({ verticalAlignment: 'middle' }))).toEqual(
      [{ vertical: 'center' }],
    )
  })

  it('keeps a size it is given and stands in the middle unless told otherwise', () => {
    expect(
      inside(
        'Stack',
        {},
        label({ width: '120' }),
        label({ width: '120', horizontalAlignment: 'right' }),
        label({ height: '40' }),
      ),
    ).toEqual([
      { width: 120, horizontal: 'center' },
      { width: 120, horizontal: 'end' },
      { width: 'fill', height: 40 },
    ])
  })

  it('is the room of whatever is under a condition or a repetition', () => {
    const when: Node = {
      kind: 'when',
      condition: literal(true, 'boolean'),
      then: [label()],
      else: [label({ width: '10' })],
      span,
    }
    const { view } = resolve(element('Stack', {}, when))
    expect(view).toMatchObject({
      children: [{ then: [{ style: { width: 'fill' } }], else: [{ style: { width: 10 } }] }],
    })
  })

  it('is told to whoever lays out a component that is shown there', () => {
    const badge: Node = { kind: 'instance', shown: show('Badge'), attributes: [], span }
    const row = element('Stack', { axis: 'horizontal' }, badge)
    expect(resolve(element('Stack', {}, badge, row)).shown).toEqual([
      ['Badge', { width: 'room', height: 'content' }],
      ['Badge', { width: 'content', height: 'room' }],
    ])
  })
})

describe('what an element is drawn with', () => {
  it('has its margin, its padding, its colors, its corners and its font', () => {
    const css = '.card { margin: 8 16; padding: 4; background-color: #fff; border-radius: 12 }'
    const { view } = resolve(
      element('Text', {
        class: 'card',
        color: '#000',
        opacity: '0.5',
        fontSize: '20',
        fontWeight: '600',
      }),
      { width: 'content', height: 'content' },
      css,
    )
    expect(view).toMatchObject({
      style: {
        margin: { top: 8, trailing: 16, bottom: 8, leading: 16 },
        padding: { top: 4, trailing: 4, bottom: 4, leading: 4 },
        background: { red: 255, green: 255, blue: 255, alpha: 1 },
        cornerRadius: 12,
        color: { red: 0, green: 0, blue: 0, alpha: 1 },
        opacity: 0.5,
        fontSize: 20,
        fontWeight: 600,
      },
    })
  })

  it('says nothing of a margin or a radius of zero', () => {
    expect(
      styleOf(label({ margin: '0', borderRadius: '0' }), { width: 'content', height: 'content' }),
    ).toEqual({})
  })

  it('keeps a label to one line, at the left, until it is told otherwise', () => {
    expect(resolve(label()).view).toMatchObject({ alignment: 'start', wraps: false })
    expect(resolve(label({ textWrap: 'true', textAlignment: 'center' })).view).toMatchObject({
      alignment: 'center',
      wraps: true,
    })
  })

  it('refuses what only text has on what holds no text of its own', () => {
    expect(resolve(element('Stack', { textAlignment: 'center' })).refused).toEqual([
      'unsupported-style',
    ])
    expect(resolve(element('Stack', { color: 'red', fontSize: '20' })).refused).toEqual([])
  })
})

describe('a grid', () => {
  const columns = (written: string, ...children: Node[]) =>
    resolve(element('Grid', { columns: written }, ...children)).view

  it('is a row whose * columns fill, auto ones fit and numbers are points', () => {
    const view = columns(
      '*, auto 40',
      label({ col: '2', text: 'Sized' }),
      label({ text: 'Wide' }),
      label({ col: '1', text: 'Fits' }),
    )
    expect(view).toMatchObject({
      kind: 'stack',
      axis: 'horizontal',
      children: [
        { content: ir.interpolate([ir.text('Wide')]), style: { width: 'fill', height: 'fill' } },
        { content: ir.interpolate([ir.text('Fits')]), style: { height: 'fill' } },
        { content: ir.interpolate([ir.text('Sized')]), style: { width: 40, height: 'fill' } },
      ],
    })
  })

  it('is a column of rows where the grid has a height to share', () => {
    const { view, refused } = resolve(
      element('Grid', { rows: 'auto, *' }, label({ row: '1' }), label()),
    )
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      axis: 'vertical',
      children: [{ style: { width: 'fill' } }, { style: { width: 'fill', height: 'fill' } }],
    })
  })

  it('takes the one row of its columns as said, where that is the height it has anyway', () => {
    const grid = (attributes: Record<string, string>) =>
      element('Grid', { columns: '*, auto', ...attributes }, label(), label({ col: '1' }))
    expect(resolve(element('Stack', {}, grid({ rows: 'auto' }))).refused).toEqual([])
    expect(resolve(grid({ rows: '*' })).refused).toEqual([])
    expect(resolve(grid({ rows: 'auto' })).refused).toEqual(['unsupported-grid'])
    expect(resolve(grid({ rows: 'auto, auto' })).refused).toEqual(['unsupported-grid'])
  })

  it('orders cells by row and column, including fixed and unequal flexible tracks', () => {
    const { view, refused } = resolve(
      element(
        'Grid',
        { columns: '1fr 3fr', rows: 'auto 60' },
        label({ row: '1', col: '1', text: 'D' }),
        label({ col: '1', text: 'B' }),
        label({ row: '1', text: 'C' }),
        label({ text: 'A' }),
      ),
    )
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      kind: 'stack',
      axis: 'vertical',
      children: [
        {
          weights: [1, 3],
          children: [
            { children: [{ content: ir.text('A') }] },
            { children: [{ content: ir.text('B') }] },
          ],
        },
        {
          style: { height: 60 },
          children: [
            { children: [{ content: ir.text('C') }] },
            { children: [{ content: ir.text('D') }] },
          ],
        },
      ],
    })
  })

  it('diagnoses duplicate, invalid and missing grid cells', () => {
    const grid = (...nodes: Node[]) =>
      resolve(element('Grid', { columns: '* *', rows: 'auto auto' }, ...nodes)).refused
    expect(grid(label(), label())).toEqual(['unsupported-grid'])
    expect(grid(label({ row: '2' }))).toEqual(['unsupported-grid'])
    expect(grid(label())).toEqual(['unsupported-grid'])
    expect(
      resolve(element('Grid', { columns: '0* *' }, label(), label({ col: '1' }))).refused,
    ).toContain('unsupported-grid')
  })

  it('places a component it shows by the column it is given', () => {
    const badge: Node = {
      kind: 'instance',
      shown: show('Badge'),
      attributes: [{ name: 'col', value: ir.text('1'), span }],
      span,
    }
    const { shown, refused } = resolve(element('Grid', { columns: '*, auto' }, label(), badge))
    expect(refused).toEqual([])
    expect(shown).toEqual([['Badge', { width: 'content', height: 'room' }]])
  })

  it('refuses a slot among tracks', () => {
    const slot: Node = { kind: 'slot', name: ir.DEFAULT_SLOT, fallback: [], span }
    const { slots, refused } = resolve(element('Grid', { columns: '*, auto' }, slot))
    expect(refused).toEqual(['unsupported-grid'])
    expect(slots).toEqual([])
  })

  it('refuses a * column where the grid is only as wide as what it holds', () => {
    const row = element(
      'Stack',
      { axis: 'horizontal' },
      element('Grid', { columns: '*, auto' }, label(), label({ col: '1' })),
    )
    expect(resolve(row).refused).toEqual(['unsupported-grid'])
  })
})

describe('a grid with no rows and no columns', () => {
  it('has its children one over another, each with the whole of it', () => {
    const { view, refused } = resolve(
      element('Grid', {}, label(), label({ verticalAlignment: 'bottom', width: '40' })),
    )
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      kind: 'layers',
      style: { width: 'fill', height: 'fill' },
      children: [
        { style: { width: 'fill', height: 'fill' } },
        { style: { width: 40, horizontal: 'center', vertical: 'end' } },
      ],
    })
  })

  it('is one cell as well when its one row and its one column are said', () => {
    const grid = element('Grid', { rows: '*', columns: '*' }, label(), label())
    expect(resolve(grid).view).toMatchObject({ kind: 'layers' })
  })

  it('has room for what is under a condition', () => {
    const when: Node = {
      kind: 'when',
      condition: literal(true, 'boolean'),
      then: [label()],
      else: [],
      span,
    }
    const { view, refused } = resolve(element('Grid', {}, label(), when))
    expect(refused).toEqual([])
    expect(view).toMatchObject({ children: [{}, { then: [{ style: { width: 'fill' } }] }] })
  })
})

describe('a scroll view', () => {
  it('gives what it holds its width, and as much height as that needs', () => {
    const { view, refused } = resolve(element('Scroll', {}, element('Stack')))
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      kind: 'scroll',
      axis: 'vertical',
      style: { width: 'fill', height: 'fill' },
      content: { kind: 'stack', style: { width: 'fill' } },
    })
    expect(view).not.toHaveProperty('content.style.height')
  })

  it('goes sideways when it is told to', () => {
    const across = element('Scroll', { axis: 'horizontal' }, element('Stack'))
    const { view } = resolve(across)
    expect(view).toMatchObject({ axis: 'horizontal', content: { style: { height: 'fill' } } })
    expect(view).not.toHaveProperty('content.style.width')
  })

  it('needs a height where the layout around it has none to give', () => {
    const inStack = (attributes: Record<string, string>) =>
      resolve(element('Stack', {}, element('Scroll', attributes, label())))
    expect(inStack({}).refused).toEqual(['unsupported-layout'])
    expect(inStack({ height: '200' }).refused).toEqual([])
    expect(resolve(element('Scroll', { verticalAlignment: 'top' }, label())).refused).toEqual([
      'unsupported-layout',
    ])
  })

  it('holds one element', () => {
    expect(resolve(element('Scroll', {}, label(), label())).refused).toEqual([
      'unexpected-children',
    ])
  })
})

describe('an image', () => {
  const star = (attributes: Record<string, string> = {}) =>
    element('Icon', { name: 'star', width: '24', height: '24', ...attributes })

  it('is a symbol of the system, in the color it is tinted with', () => {
    expect(resolve(star({ tintColor: '#ff9500' })).view).toEqual({
      kind: 'image',
      source: { kind: 'symbol', name: 'star' },
      tint: { red: 255, green: 149, blue: 0, alpha: 1 },
      style: { width: 24, height: 24, horizontal: 'center', vertical: 'center' },
      span,
    })
    expect(resolve(star()).view).toMatchObject({ tint: undefined })
  })

  it('is refused when it is a file, or has no size', () => {
    expect(resolve(star({ name: '~/logo.png' })).refused).toEqual(['unsupported-image'])
    expect(resolve(star({ name: '' })).refused).toEqual(['unsupported-image'])
    expect(resolve(element('Icon', { name: 'star', width: '24' })).refused).toEqual([
      'unsupported-image',
    ])
  })
})

describe('glass', () => {
  it('is the background of a grid, a capsule that does not answer to touch unless told', () => {
    const { view, refused } = resolve(element('Glass', { padding: '12' }, label()))
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      kind: 'layers',
      style: { glass: { variant: 'regular', isInteractive: false } },
    })
    expect(view).not.toHaveProperty('style.glass.cornerRadius')
    expect(view).not.toHaveProperty('style.glass.tint')
  })

  it('is as it is told to be', () => {
    const told = {
      variant: 'clear',
      radius: '20',
      tint: '#007aff',
      interactive: 'true',
      fallback: 'blur',
      columns: 'auto, auto',
    }
    const { view, refused } = resolve(element('Glass', told, label(), label({ col: '1' })))
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      kind: 'stack',
      axis: 'horizontal',
      style: {
        glass: {
          variant: 'clear',
          cornerRadius: 20,
          tint: { red: 0, green: 122, blue: 255, alpha: 1 },
          isInteractive: true,
        },
      },
    })
  })

  it('joins other glass of its container that comes within 16 points, or as many as said', () => {
    const container = (attributes: Record<string, string>) =>
      resolve(element('GlassGroup', attributes, element('Glass', {}, label())))
    expect(container({}).view).toMatchObject({ kind: 'layers', style: { glassSpacing: 16 } })
    expect(container({ spacing: '0' }).view).toMatchObject({ style: { glassSpacing: 0 } })
    expect(container({ spacing: '201' }).refused).toEqual(['unsupported-glass'])
    expect(container({ spacing: 'wide' }).refused).toEqual(['unsupported-glass'])
  })

  it('has no background and no corners but its own', () => {
    for (const [name, value] of [
      ['backgroundColor', 'white'],
      ['borderRadius', '8'],
    ] as const) {
      expect(resolve(element('Glass', { [name]: value }, label())).refused).toEqual([
        'unsupported-glass',
      ])
    }
    expect(resolve(element('Glass', { radius: 'round' }, label())).refused).toEqual([
      'unsupported-glass',
    ])
    expect(resolve(element('Glass', { fallback: 'none' }, label())).refused).toEqual([
      'unsupported-value',
    ])
  })
})

describe('a page', () => {
  const count = state('count', 'integer')
  const add = assign(count, '+=', literal(1, 'integer'))
  const item = (attributes: Record<string, string>) => tapped(element('Action', attributes), add)
  const page = (attributes: Record<string, string>, ...children: Node[]) =>
    resolve(element('Screen', attributes, ...children))
  const bar = (attributes: Record<string, string>, ...items: Node[]) =>
    page({}, element('Toolbar', attributes, ...items), label())

  it('is a screen, with what it holds laid out for the whole of it', () => {
    const { view, refused } = page({ backgroundColor: '#f2f2f7' }, label())
    expect(refused).toEqual([])
    expect(view).toEqual({
      kind: 'screen',
      bar: undefined,
      background: { red: 242, green: 242, blue: 247, alpha: 1 },
      content: expect.objectContaining({ kind: 'text', style: { width: 'fill', height: 'fill' } }),
      span,
    })
  })

  it('has the title of its bar, small unless it is told to be large', () => {
    expect(bar({ title: 'Home' }).view).toMatchObject({
      bar: { title: ir.interpolate([ir.text('Home')]), isLarge: false },
    })
    expect(bar({ title: 'Home', largeTitle: 'true' }).view).toMatchObject({
      bar: { isLarge: true },
    })
  })

  it('shows a bar that has a title or an item, unless it says whether the bar is hidden', () => {
    const titled = element('Toolbar', { title: 'Home' })
    const shown = (attributes: Record<string, string>, ...bars: Node[]) =>
      page(attributes, ...bars, label()).view
    expect(shown({}, titled)).toMatchObject({ bar: { items: [] } })
    expect(shown({}, element('Toolbar', {}, item({ text: 'Edit' })))).toMatchObject({
      bar: { items: [{}] },
    })
    expect(shown({}, element('Toolbar'))).toMatchObject({ bar: undefined })
    expect(shown({ toolbarHidden: 'true' }, titled)).toMatchObject({ bar: undefined })
    expect(shown({ toolbarHidden: 'false' })).toMatchObject({
      bar: { title: ir.text(''), items: [] },
    })
  })

  it('puts an item at the left unless it is told to put it at the right', () => {
    const { view, refused } = bar(
      { title: 'Home' },
      item({ text: 'Edit' }),
      item({ text: 'Done', placement: 'end' }),
    )
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      bar: {
        items: [
          {
            label: ir.interpolate([ir.text('Edit')]),
            icon: undefined,
            placement: 'leading',
            action: [add],
          },
          { label: ir.interpolate([ir.text('Done')]), placement: 'trailing' },
        ],
      },
    })
  })

  it('knows the bar items of UIKit by their numbers, and a symbol by its name', () => {
    const { view, refused } = bar(
      {},
      item({ action: 'close' }),
      item({ action: 'add', text: 'New entry' }),
      item({ icon: 'edit' }),
    )
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      bar: {
        items: [
          { label: undefined, icon: { kind: 'standard', action: 'close' } },
          {
            label: ir.interpolate([ir.text('New entry')]),
            icon: { kind: 'standard', action: 'add' },
          },
          { label: undefined, icon: { kind: 'symbol', name: 'edit' } },
        ],
      },
    })
  })

  it('has the items that are under a condition while it holds, and the others while it does not', () => {
    const isEditing = state('isEditing', 'boolean')
    const when: Node = {
      kind: 'when',
      condition: isEditing,
      then: [item({ text: 'Done', placement: 'end' })],
      else: [item({ action: 'add', placement: 'end' })],
      span,
    }
    const { view, refused } = bar({ title: 'Home' }, item({ action: 'close' }), when)
    expect(refused).toEqual([])
    expect(view).toMatchObject({
      bar: {
        items: [
          { kind: 'item', icon: { kind: 'standard', action: 'close' } },
          {
            kind: 'when',
            condition: isEditing,
            then: [{ kind: 'item', label: ir.interpolate([ir.text('Done')]) }],
            else: [{ kind: 'item', icon: { kind: 'standard', action: 'add' } }],
          },
        ],
      },
    })
    const empty: Node = { ...when, then: [label()], else: [] }
    expect(bar({}, empty).refused).toEqual(['unsupported-page'])
  })

  it('refuses an item with nothing to show, a number that is no item and a file for an icon', () => {
    expect(bar({}, item({})).refused).toEqual(['unsupported-page'])
    expect(bar({}, item({ action: 'unknown' })).refused).toEqual(['unsupported-value'])
    expect(bar({}, item({ icon: '~/plus.png' })).refused).toEqual(['unsupported-page'])
    expect(bar({}, element('BackButton', { text: 'Back' })).refused).toEqual(['unsupported-page'])
  })

  it('holds one element under its bar', () => {
    expect(page({}).refused).toEqual(['unsupported-page'])
    expect(page({}, label(), label()).refused).toEqual(['unexpected-children'])
    expect(page({}, element('Toolbar'), element('Toolbar'), label()).refused).toEqual([
      'unexpected-children',
    ])
  })

  it('is the root of its component, or what the frame that is the root starts with', () => {
    expect(resolve(element('Stack', {}, element('Screen', {}, label()))).refused).toEqual([
      'unsupported-page',
    ])
    const { view, refused } = resolve(element('Navigation', {}, element('Screen', {}, label())))
    expect(refused).toEqual([])
    expect(view).toMatchObject({ kind: 'navigation', root: { kind: 'screen' } })
  })

  describe('a bound navigation path', () => {
    const path = state('path', { kind: 'array', element: { kind: 'string' } })
    const root = element('Screen', {}, label())
    const id: ir.LocalReference = { kind: 'local', name: 'id', type: { kind: 'string' } }
    const route = {
      kind: 'each',
      item: 'id',
      items: path,
      index: undefined,
      key: id,
      children: [root],
      span,
    } as const
    function navigate(
      changes: Partial<Extract<Node, { kind: 'each' }>> = {},
      place: ir.ControlValue = path,
    ) {
      return resolve({
        ...element('Navigation', {}, root, { ...route, children: [root], ...changes }),
        model: { place, span },
      })
    }

    it('binds a typed ID to the destination and accepts the implicit ID key', () => {
      const { view, refused } = navigate({ key: undefined })
      expect(refused).toEqual([])
      expect(view).toMatchObject({
        kind: 'navigation',
        destination: { item: 'id', path, screen: { kind: 'screen' } },
      })
    })

    it('resolves model routes through nested choices of app screens', () => {
      const path = state('path', { kind: 'array', element: { kind: 'object', name: 'Route' } })
      const screen = (component: string): Node => ({
        kind: 'instance',
        shown: { kind: 'instance', component, props: [], handlers: [], span },
        attributes: [],
        span,
      })
      const choice: Node = {
        kind: 'when',
        condition: literal(true, 'boolean'),
        then: [screen('Detail')],
        else: [root],
        span,
      }
      const { view, refused } = navigate(
        {
          items: path,
          key: undefined,
          children: [{ ...choice, then: [screen('Search')], else: [choice] }],
        },
        path,
      )
      expect(refused).toEqual([])
      expect(view).toMatchObject({
        destination: {
          screen: {
            kind: 'when',
            then: [{ component: 'Search' }],
            else: [{ then: [{ component: 'Detail' }], else: [{ kind: 'screen' }] }],
          },
        },
      })
      for (const fallback of [[], [label()], [root, root]]) {
        expect(navigate({ children: [{ ...choice, else: fallback }] }).refused).toEqual([
          'unsupported-page',
        ])
      }
    })

    it('requires IDs from the bound list and a single destination Screen', () => {
      expect(navigate({ items: { ...path, name: 'other' } }).refused).toEqual(['unsupported-page'])
      expect(navigate({ index: 'i' }).refused).toEqual(['unsupported-page'])
      expect(navigate({ key: ir.text('constant') }).refused).toEqual(['unsupported-page'])
      expect(navigate({ children: [label()] }).refused).toEqual(['unsupported-page'])
      expect(navigate({}, state('flag', 'boolean')).refused).toEqual(['unsupported-model'])
      expect(
        navigate({}, state('flags', { kind: 'array', element: { kind: 'boolean' } })).refused,
      ).toEqual(['unsupported-model'])
    })
  })

  it('requires a path before accepting destinations', () => {
    expect(resolve(element('Navigation', {}, label())).refused).toEqual(['unsupported-page'])
    expect(resolve(element('Navigation')).refused).toEqual(['unsupported-page'])
    expect(
      resolve(
        element('Navigation', {}, element('Screen', {}, label()), element('Screen', {}, label())),
      ).refused,
    ).toEqual(['unexpected-children'])
    expect(
      resolve(element('Stack', {}, element('Navigation', {}, element('Screen', {}, label()))))
        .refused,
    ).toEqual(['unsupported-page'])
  })
})

describe('a slot', () => {
  const slot = (name: string, ...fallback: Node[]): Node => ({ kind: 'slot', name, fallback, span })

  it('has the room that what holds it gives its children', () => {
    const { view, slots, refused } = resolve(
      element('Stack', {}, element('Stack', { axis: 'horizontal' }, slot('footer', label()))),
    )
    expect(refused).toEqual([])
    expect(slots).toEqual([['footer', { width: 'content', height: 'room' }]])
    expect(view).toMatchObject({
      children: [{ children: [{ kind: 'slot', name: 'footer', fallback: [{ kind: 'text' }] }] }],
    })
  })

  it('is placed under a condition and a loop as the views beside it are', () => {
    const condition: Node = {
      kind: 'when',
      condition: literal(true, 'boolean'),
      then: [slot(ir.DEFAULT_SLOT)],
      else: [],
      span,
    }
    const { slots, refused } = resolve(element('Stack', {}, condition))
    expect(refused).toEqual([])
    expect(slots).toEqual([[ir.DEFAULT_SLOT, { width: 'room', height: 'content' }]])
  })

  it('leaves what a component is given to be laid out where its slot is', () => {
    const card: Node = {
      kind: 'instance',
      shown: show('Card'),
      attributes: [],
      slots: [{ slot: 'footer', children: [label()], span }],
      span,
    }
    const { view, shown, given, refused } = resolve(element('Stack', {}, card))
    expect(refused).toEqual([])
    expect(shown).toEqual([['Card', { width: 'room', height: 'content' }]])
    expect(given).toEqual([['Card', 'footer', []]])
    expect(view).toMatchObject({
      children: [{ kind: 'instance', slots: [{ slot: 'footer', children: [] }] }],
    })
  })
})
