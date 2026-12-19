import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  button,
  component,
  input,
  layers,
  literal,
  row,
  scroll,
  show,
  stack,
  state,
  styled,
  symbol,
  text,
  toggle,
  when,
} from '../../../test/support/ir.js'
import { swiftui } from '../src/index.js'

function file(view: ir.View, ...others: ir.Component[]): string[] {
  const { files, diagnostics } = swiftui.emit({
    version: ir.IR_VERSION,
    models: [],
    components: [component({ view }), ...others],
  })
  expect(diagnostics).toEqual([])
  return files[0]!.contents.split('\n')
}

/** The body of a view, next to whatever other components it shows. */
function body(view: ir.View, ...others: ir.Component[]): string[] {
  const lines = file(view, ...others)
  const start = lines.indexOf('    var body: some View {')
  return lines.slice(start + 1, lines.indexOf('    }', start)).map((line) => line.slice(8))
}

/** The modifiers of a view that is one line. */
function modifiers(view: ir.View): string[] {
  return body(view)
    .slice(1)
    .map((line) => line.trim())
}

const hello = text(literal('Hello', 'string'))
const label = (style: ir.Style, parts: Partial<ir.Text> = {}) => ({
  ...styled(hello, style),
  ...parts,
})
const white = { red: 255, green: 255, blue: 255, alpha: 1 }
const steel = { red: 51, green: 102, blue: 153, alpha: 1 }

describe('the size of a view', () => {
  it('fills with a frame that has no end, its text where its lines stand', () => {
    expect(modifiers(label({ width: 'fill' }))).toEqual([
      '.frame(maxWidth: .infinity, alignment: .leading)',
    ])
    expect(modifiers(label({ width: 'fill' }, { alignment: 'center' }))).toEqual([
      '.multilineTextAlignment(.center)',
      '.frame(maxWidth: .infinity)',
    ])
    expect(modifiers(label({ width: 'fill', height: 'fill' }, { alignment: 'end' }))).toEqual([
      '.multilineTextAlignment(.trailing)',
      '.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)',
    ])
  })

  it('is given in points, before the frame that fills the other way', () => {
    expect(modifiers(label({ width: 120, height: 40 }))).toEqual([
      '.frame(width: 120, height: 40, alignment: .leading)',
    ])
    expect(modifiers(label({ width: 120.5, height: 'fill' }, { alignment: 'center' }))).toEqual([
      '.multilineTextAlignment(.center)',
      '.frame(width: 120.5)',
      '.frame(maxHeight: .infinity)',
    ])
  })

  it('holds the children of a stack from where its axis starts', () => {
    const fills: ir.Style = { width: 'fill', height: 'fill' }
    expect(body(styled(stack(hello), fills)).at(-1)).toBe(
      '.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)',
    )
    expect(body(styled(row(hello), fills)).at(-1)).toBe(
      '.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)',
    )
    expect(body(styled(stack(), { width: 40, height: 40 }))).toEqual([
      'VStack(spacing: 0) {}',
      '.frame(width: 40, height: 40, alignment: .top)',
    ])
  })

  it('needs no frame for a text field to be as wide as it can, and one to be only as wide as it needs', () => {
    const draft = state('draft', 'string')
    expect(body(input(draft)).slice(3)).toEqual([])
    expect(body(styled(input(draft), {})).slice(3)).toEqual([
      '.fixedSize(horizontal: true, vertical: false)',
    ])
  })
})

describe('where a view stands', () => {
  it('is the alignment of a frame as large as its room', () => {
    expect(modifiers(label({ horizontal: 'end' }))).toEqual([
      '.frame(maxWidth: .infinity, alignment: .trailing)',
    ])
    expect(modifiers(label({ horizontal: 'center', vertical: 'end' }))).toEqual([
      '.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)',
    ])
    expect(modifiers(label({ width: 120, horizontal: 'start' }, { alignment: 'end' }))).toEqual([
      '.multilineTextAlignment(.trailing)',
      '.frame(width: 120, alignment: .trailing)',
      '.frame(maxWidth: .infinity, alignment: .leading)',
    ])
  })

  it('is left to a stack, which puts in its middle what is smaller than it', () => {
    const centered = label({ horizontal: 'center' })
    expect(modifiers(centered)).toEqual(['.frame(maxWidth: .infinity)'])
    expect(body(stack(centered, label({ horizontal: 'end' })))).toEqual([
      'VStack(spacing: 0) {',
      '    Text(verbatim: "Hello")',
      '    Text(verbatim: "Hello")',
      '        .frame(maxWidth: .infinity, alignment: .trailing)',
      '}',
      '.fixedSize(horizontal: true, vertical: false)',
    ])
    expect(body(row(label({ vertical: 'center' }), label({ horizontal: 'center' })))).toEqual([
      'HStack(spacing: 0) {',
      '    Text(verbatim: "Hello")',
      '    Text(verbatim: "Hello")',
      '        .frame(maxWidth: .infinity)',
      '}',
    ])
  })
})

describe('a stack that is only as large as what it holds', () => {
  const tall: ir.Style = { height: 'fill' }

  it('leaves in the middle of a row what would look the same stretched', () => {
    const on = state('on', 'boolean')
    expect(
      body(row(label(tall), styled(button('Go'), tall), styled(toggle(on), tall))).at(-1),
    ).toBe('}')
  })

  it('has what shows its height fill the tallest, and no more', () => {
    expect(body(row(label({ ...tall, background: white }), styled(stack(hello), tall)))).toEqual([
      'HStack(spacing: 0) {',
      '    Text(verbatim: "Hello")',
      '        .frame(maxHeight: .infinity)',
      '        .background(.white)',
      '    VStack(spacing: 0) {',
      '        Text(verbatim: "Hello")',
      '    }',
      '    .frame(maxHeight: .infinity, alignment: .top)',
      '}',
      '.fixedSize(horizontal: false, vertical: true)',
    ])
  })

  it('lets them have all of a height it is given', () => {
    const filled = styled(row(styled(stack(), tall)), { height: 'fill' })
    expect(body(filled).filter((line) => line.includes('fixedSize'))).toEqual([])
    expect(body(styled(row(styled(stack(), tall)), { height: 80 })).at(-1)).toBe(
      '.frame(height: 80)',
    )
  })

  it('looks under a condition and into a component for what fills', () => {
    const wide = label({ width: 'fill' })
    const under = stack(when(literal(true, 'boolean'), [wide]))
    expect(body(under).at(-1)).toBe('.fixedSize(horizontal: true, vertical: false)')
    const badge = component({ name: 'Badge', view: wide })
    expect(body(stack(show('Badge')), badge).at(-1)).toBe(
      '.fixedSize(horizontal: true, vertical: false)',
    )
    expect(body(styled(stack(show('Badge')), { width: 'fill' }), badge).at(-1)).toBe(
      '.frame(maxWidth: .infinity)',
    )
  })
})

describe('what a view is drawn with', () => {
  it('goes from its text out to its margin', () => {
    const style: ir.Style = {
      width: 'fill',
      horizontal: undefined,
      padding: { top: 8, trailing: 8, bottom: 8, leading: 8 },
      margin: { top: 0, trailing: 16, bottom: 0, leading: 16 },
      background: steel,
      cornerRadius: 12,
      opacity: 0.5,
      color: white,
      fontSize: 20,
      fontWeight: 700,
    }
    expect(modifiers(label(style, { wraps: false }))).toEqual([
      '.modifier(MvFont(size: 20, weight: .bold))',
      '.foregroundStyle(.white)',
      '.lineLimit(1)',
      '.padding(8)',
      '.frame(maxWidth: .infinity, alignment: .leading)',
      '.background(Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255))',
      '.clipShape(.rect(cornerRadius: 12))',
      '.opacity(0.5)',
      '.padding(.horizontal, 16)',
    ])
  })

  it('puts on the label of a button what goes up to its edges, so that all of it is pressed', () => {
    const style: ir.Style = {
      width: 'fill',
      padding: { top: 12, trailing: 0, bottom: 12, leading: 0 },
      margin: { top: 8, trailing: 0, bottom: 0, leading: 0 },
      background: steel,
      color: white,
    }
    expect(body(styled(button('Go'), style))).toEqual([
      'Button {',
      '} label: {',
      '    Text(verbatim: "Go")',
      '        .foregroundStyle(.white)',
      '        .padding(.vertical, 12)',
      '        .frame(maxWidth: .infinity)',
      '        .background(Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255))',
      '        .frame(minWidth: 44, minHeight: 44)',
      '        .contentShape(Rectangle())',
      '}',
      '.padding(.top, 8)',
    ])
  })

  it('writes a padding with as little as says it', () => {
    const padded = (top: number, trailing: number, bottom: number, leading: number) =>
      modifiers(label({ padding: { top, trailing, bottom, leading } }))
    expect(padded(8, 8, 8, 8)).toEqual(['.padding(8)'])
    expect(padded(4, 16, 4, 16)).toEqual(['.padding(.horizontal, 16)', '.padding(.vertical, 4)'])
    expect(padded(0, 0, 12, 0)).toEqual(['.padding(.bottom, 12)'])
    expect(padded(1, 2, 3, 4)).toEqual([
      '.padding(EdgeInsets(top: 1, leading: 4, bottom: 3, trailing: 2))',
    ])
  })

  it('writes a color by its channels, and by name the ones SwiftUI has as they are', () => {
    const drawn = (color: ir.Color) => modifiers(label({ background: color }))[0]
    expect(drawn({ red: 0, green: 122, blue: 255, alpha: 1 })).toBe(
      '.background(Color(red: 0, green: 122 / 255, blue: 1))',
    )
    expect(drawn({ red: 0, green: 0, blue: 0, alpha: 1 })).toBe('.background(.black)')
    expect(drawn({ ...white, alpha: 0.5 })).toBe('.background(.white.opacity(0.5))')
    expect(drawn({ ...steel, alpha: 0 })).toBe('.background(.clear)')
  })

  it('writes a font with what it was given of it', () => {
    expect(modifiers(label({ fontSize: 17 }))).toEqual(['.modifier(MvFont(size: 17))'])
    expect(modifiers(label({ fontWeight: 600 }))).toEqual(['.fontWeight(.semibold)'])
    expect(modifiers(label({ fontSize: 17, fontWeight: 300 }))).toEqual([
      '.modifier(MvFont(size: 17, weight: .light))',
    ])
  })

  it('lines up the lines of a text that takes more than one', () => {
    expect(modifiers(label({}, { alignment: 'center' }))).toEqual([
      '.multilineTextAlignment(.center)',
    ])
    expect(modifiers(label({}, { alignment: 'end', wraps: false }))).toEqual(['.lineLimit(1)'])
  })
})

describe('views one over another', () => {
  const whole: ir.Style = { width: 'fill', height: 'fill' }

  it('are put in the middle by what holds them, and by a frame anywhere else', () => {
    const over = styled(
      layers(
        label({ horizontal: 'center', vertical: 'center' }),
        label({ horizontal: 'end', vertical: 'end' }),
      ),
      whole,
    )
    expect(body(over)).toEqual([
      'ZStack {',
      '    Text(verbatim: "Hello")',
      '    Text(verbatim: "Hello")',
      '        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)',
      '}',
      '.frame(maxWidth: .infinity, maxHeight: .infinity)',
    ])
  })

  it('fill what the largest of them needs when that is all there is to fill', () => {
    expect(body(layers(label(whole), label({}))).at(-1)).toBe('.fixedSize()')
    expect(body(styled(layers(label(whole), label({})), { width: 'fill' })).slice(-2)).toEqual([
      '.fixedSize(horizontal: false, vertical: true)',
      '.frame(maxWidth: .infinity)',
    ])
    expect(body(styled(layers(label(whole)), whole)).at(-1)).toBe(
      '.frame(maxWidth: .infinity, maxHeight: .infinity)',
    )
  })

  it('are as large as the one of them there is, which has nothing to fill then', () => {
    expect(body(layers(label({ ...whole, vertical: 'end' })))).toEqual([
      'ZStack {',
      '    Text(verbatim: "Hello")',
      '}',
    ])
    expect(body(styled(layers(label(whole)), { width: 'fill' }))).toEqual([
      'ZStack {',
      '    Text(verbatim: "Hello")',
      '        .frame(maxWidth: .infinity, alignment: .leading)',
      '}',
      '.frame(maxWidth: .infinity)',
    ])
  })
})

describe('a scroll view', () => {
  it('is as large as it is let be with no frame, and moves what it holds along its axis', () => {
    expect(body(scroll(styled(stack(hello), { width: 'fill' })))).toEqual([
      'ScrollView {',
      '    VStack(spacing: 0) {',
      '        Text(verbatim: "Hello")',
      '    }',
      '    .frame(maxWidth: .infinity)',
      '}',
    ])
    expect(body(scroll(hello, 'horizontal'))[0]).toBe('ScrollView(.horizontal) {')
  })

  it('has the size it is given, and across its axis only that of what it holds when it is to', () => {
    expect(body(styled(scroll(hello), { width: 'fill', height: 200 })).at(-1)).toBe(
      '.frame(height: 200)',
    )
    expect(body(styled(scroll(hello), { height: 'fill' })).at(-1)).toBe(
      '.fixedSize(horizontal: true, vertical: false)',
    )
  })

  it('is drawn over its background', () => {
    expect(
      body(styled(scroll(hello), { width: 'fill', height: 'fill', background: white })).at(-1),
    ).toBe('.background(.white)')
  })
})

describe('an image', () => {
  it('is a symbol that fits the size it is given, in the color of the app or its own', () => {
    expect(body(styled(symbol('star'), { width: 24, height: 24 }))).toEqual([
      'Image(systemName: "star.fill")',
      '    .resizable()',
      '    .scaledToFit()',
      '    .foregroundStyle(.tint)',
      '    .frame(width: 24, height: 24)',
    ])
    expect(modifiers(symbol('star', steel))).toContain(
      '.foregroundStyle(Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255))',
    )
  })
})

describe('glass', () => {
  const glass: ir.Glass = { variant: 'regular', isInteractive: false }
  const padded = { top: 12, trailing: 12, bottom: 12, leading: 12 }

  it('is behind a view as large as the view is, where a background would be', () => {
    expect(body(styled(layers(hello), { width: 'fill', padding: padded, glass }))).toEqual([
      'ZStack {',
      '    Text(verbatim: "Hello")',
      '}',
      '.padding(12)',
      '.frame(maxWidth: .infinity)',
      '.glass()',
    ])
  })

  it('is told only what is not a capsule of plain glass that is not touched', () => {
    const told: ir.Glass = { variant: 'clear', isInteractive: true, tint: steel, cornerRadius: 16 }
    expect(body(styled(layers(hello), { glass: told })).at(-1)).toBe(
      '.glass(cornerRadius: 16, tint: Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255), isClear: true, isInteractive: true)',
    )
  })

  it('brings along what gives it where the system has it, and a blur where it has not', () => {
    const lines = file(styled(layers(hello), { glass }))
    const helper = lines.slice(lines.indexOf('private extension View {'))
    expect(helper).toContain('        if #available(iOS 26.0, macOS 26.0, *) {')
    expect(helper.join('\n')).toContain('glassEffect(')
    expect(helper).toContain('            background(.regularMaterial, in: shape)')
    expect(file(hello)).not.toContain('private extension View {')
  })

  it('joins other glass that comes near it in a group around the view', () => {
    const lines = file(
      styled(row(styled(layers(hello), { glass })), { width: 'fill', glassSpacing: 8 }),
    )
    const start = lines.indexOf('    var body: some View {')
    expect(lines.slice(start + 1, start + 9).map((line) => line.slice(8))).toEqual([
      'GlassGroup(spacing: 8) {',
      '    HStack(spacing: 0) {',
      '        ZStack {',
      '            Text(verbatim: "Hello")',
      '        }',
      '        .glass()',
      '    }',
      '    .frame(maxWidth: .infinity, alignment: .leading)',
    ])
    expect(lines).toContain('private struct GlassGroup<Content: View>: View {')
    expect(lines).toContain('            GlassEffectContainer(spacing: spacing) { content }')
  })
})
