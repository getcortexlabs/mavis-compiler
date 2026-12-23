import { AuthoredFile } from '@getcortexlabs/mavis-compiler-typescript'
import { describe, expect, it } from 'vitest'
import { span } from '../../../test/support/ir.js'
import type { Element } from '../src/element.js'
import { cascade, type Ancestor } from '../src/style/cascade.js'
import { readColor } from '../src/style/color.js'
import { readSheet, type Sheet } from '../src/style/sheet.js'
import * as ir from '@getcortexlabs/mavis-compiler-ir'

function sheet(css: string): Sheet {
  const diagnostics: ir.Diagnostic[] = []
  const read = readSheet([{ text: css, offset: 0 }], new AuthoredFile('Card.vue', css), diagnostics)
  expect(diagnostics).toEqual([])
  return read
}

function declared(
  css: string,
  tag: string,
  attributes: Record<string, string> = {},
  ancestors: Ancestor[] = [],
) {
  const element: Element = {
    kind: 'element',
    tag,
    attributes: Object.entries(attributes).map(([name, value]) => ({
      name,
      value: ir.text(value),
      span,
    })),
    events: [],
    model: undefined,
    children: [],
    span,
  }
  const diagnostics: ir.Diagnostic[] = []
  const found = cascade(element, sheet(css), diagnostics, ancestors)
  expect(diagnostics).toEqual([])
  return found.declared
}

describe('colors', () => {
  const steel = { red: 51, green: 102, blue: 153, alpha: 1 }

  it('reads hexadecimal with three, four, six or eight digits, the alpha last', () => {
    expect(readColor('#369')).toEqual(steel)
    expect(readColor('#336699')).toEqual(steel)
    expect(readColor(' #33669980 ')).toEqual({ ...steel, alpha: 0.502 })
    expect(readColor('#3690')).toEqual({ ...steel, alpha: 0 })
  })

  it('reads rgb(), rgba() and the basic names, whatever their case', () => {
    expect(readColor('rgb(51, 102, 153)')).toEqual(steel)
    expect(readColor('RGBA(51,102,153,.5)')).toEqual({ ...steel, alpha: 0.5 })
    expect(readColor('White')).toEqual({ red: 255, green: 255, blue: 255, alpha: 1 })
    expect(readColor('transparent')).toEqual({ red: 0, green: 0, blue: 0, alpha: 0 })
  })

  it('reads nothing else', () => {
    for (const written of [
      '#12345',
      'tomato',
      'rgb(300, 0, 0)',
      'rgba(0, 0, 0, 2)',
      'rgb(1 2 3)',
    ]) {
      expect(readColor(written)).toBeUndefined()
    }
  })
})

describe('a stylesheet', () => {
  it('keeps a rule for each class and each element of a selector, in the order written', () => {
    const { rules } = sheet('.title, Text { font-size: 20 }\n/* later */\n.muted { opacity: 0.5 }')
    expect(rules).toEqual([
      { selector: '.title', declared: { fontSize: 20 } },
      { selector: 'Text', declared: { fontSize: 20 } },
      { selector: '.muted', declared: { opacity: 0.5 } },
    ])
  })

  it('fills in the sides that a margin or a padding leaves out', () => {
    const sides = (written: string) => {
      const [rule] = sheet(`.box { margin: ${written} }`).rules
      const { marginTop, marginRight, marginBottom, marginLeft } = rule!.declared
      return [marginTop, marginRight, marginBottom, marginLeft]
    }
    expect(sides('8')).toEqual([8, 8, 8, 8])
    expect(sides('8 16')).toEqual([8, 16, 8, 16])
    expect(sides('1 2 3')).toEqual([1, 2, 3, 2])
    expect(sides('1 2 3 4.5dip')).toEqual([1, 2, 3, 4.5])
  })

  it('takes the last of two declarations, and one side over the four before it', () => {
    const [rule] = sheet('.box { padding: 8; padding-left: 0; color: red; color: #000 }').rules
    expect(rule?.declared).toEqual({
      paddingTop: 8,
      paddingRight: 8,
      paddingBottom: 8,
      paddingLeft: 0,
      color: { red: 0, green: 0, blue: 0, alpha: 1 },
    })
  })

  it('accepts the supported style attribute names', () => {
    const css =
      '.a { horizontal-align: right; vertical-align: middle; text-align: left; white-space: nowrap; font-weight: bold }'
    expect(sheet(css).rules[0]?.declared).toEqual({
      horizontalAlignment: 'end',
      verticalAlignment: 'center',
      textAlignment: 'start',
      textWrap: false,
      fontWeight: 700,
    })
  })
})

describe('the styles of an element', () => {
  const css = `
    .loud { font-size: 30; color: red }
    Text { font-size: 12; opacity: 0.5 }
    .quiet { font-size: 10 }
  `

  it('puts its classes over its tag and its own attributes over both', () => {
    expect(declared(css, 'Text')).toEqual({ fontSize: 12, opacity: 0.5 })
    expect(declared(css, 'Text', { class: 'loud' })).toMatchObject({ fontSize: 30, opacity: 0.5 })
    expect(declared(css, 'Text', { class: 'loud', fontSize: '14' }).fontSize).toBe(14)
    expect(declared(css, 'Button', { class: 'loud' })).toEqual({
      fontSize: 30,
      color: { red: 255, green: 0, blue: 0, alpha: 1 },
    })
  })

  it('goes by where the rules are, not by the order of the classes', () => {
    expect(declared(css, 'Text', { class: 'quiet loud' }).fontSize).toBe(10)
    expect(declared(css, 'Text', { class: ' loud  quiet ' }).fontSize).toBe(10)
  })

  it('takes a size back with auto, and a boolean for whether text wraps', () => {
    const sized = '.wide { width: 200 }'
    expect(declared(sized, 'Text', { class: 'wide' })).toEqual({ width: 200 })
    expect(declared(sized, 'Text', { class: 'wide', width: 'auto' }).width).toBeUndefined()
    expect(declared('', 'Text', { textWrap: 'true' })).toEqual({ textWrap: true })
  })
  const card: Ancestor = { tag: 'Column', classes: [{ name: 'card' }] }
  const page: Ancestor = { tag: 'Page', written: 'Page', classes: [] }

  it('styles an element inside others, however deep, over the rules for its tag and classes', () => {
    const nested = `
      .card .title { font-size: 20 }
      .title { font-size: 12; opacity: 0.5 }
      Page Text { color: red }
      .card Text.title { font-weight: bold }
    `
    expect(declared(nested, 'Text', { class: 'title' })).toEqual({ fontSize: 12, opacity: 0.5 })
    expect(declared(nested, 'Text', { class: 'title' }, [page, card])).toEqual({
      fontSize: 20,
      opacity: 0.5,
      color: { red: 255, green: 0, blue: 0, alpha: 1 },
      fontWeight: 700,
    })
    expect(declared(nested, 'Text', { class: 'title' }, [card, page])).toMatchObject({
      fontSize: 20,
    })
    expect(declared(nested, 'Image', {}, [page, card])).toEqual({})
  })

  it('takes a rule for classes together only where the element has them all', () => {
    const both = '.choice { padding: 4 } .choice.selected { opacity: 0.5 } .selected { width: 9 }'
    expect(declared(both, 'Text', { class: 'choice' })).toEqual({
      paddingTop: 4,
      paddingRight: 4,
      paddingBottom: 4,
      paddingLeft: 4,
    })
    expect(declared(both, 'Text', { class: 'choice selected' })).toMatchObject({
      opacity: 0.5,
      width: 9,
    })
  })

  it('makes a case of a rule for an element inside one whose class holds only while a condition does', () => {
    const diagnostics: ir.Diagnostic[] = []
    const compact: ir.Expression = { kind: 'state', name: 'compact', type: { kind: 'boolean' } }
    const element: Element = {
      kind: 'element',
      tag: 'Text',
      attributes: [{ name: 'class', value: ir.text('title'), span }],
      events: [],
      model: undefined,
      children: [],
      span,
    }
    const found = cascade(
      element,
      sheet('.title { opacity: 1 } .compact .title { opacity: 0.5 }'),
      diagnostics,
      [{ tag: 'Column', classes: [{ name: 'compact', condition: compact }] }],
    )
    expect(diagnostics).toEqual([])
    expect(found.declared).toEqual({ opacity: 1 })
    expect(found.cases).toEqual([
      expect.objectContaining({ condition: compact, declared: { opacity: 0.5 } }),
    ])
  })
})

describe('borders, shadows and text', () => {
  it('fills in the sides of a border as a margin does, and takes a side of its own', () => {
    expect(sheet('.a { border-width: 1 2; border-top-color: red }').rules[0]?.declared).toEqual({
      borderTopWidth: 1,
      borderRightWidth: 2,
      borderBottomWidth: 1,
      borderLeftWidth: 2,
      borderTopColor: { red: 255, green: 0, blue: 0, alpha: 1 },
    })
  })

  it('reads one shadow as NativeScript writes it, and a color for background', () => {
    expect(
      sheet('.a { box-shadow: 0 2 3 rgba(0, 0, 0, 0.5); background: #fff }').rules[0]?.declared,
    ).toEqual({
      boxShadow: { x: 0, y: 2, blur: 3, color: { red: 0, green: 0, blue: 0, alpha: 0.5 } },
      backgroundColor: { red: 255, green: 255, blue: 255, alpha: 1 },
    })
  })

  it('reads letter spacing in ems, line height as the points it adds, and the case and lines of text', () => {
    expect(
      sheet(
        '.a { letter-spacing: -0.025; line-height: 6; text-transform: uppercase; text-decoration: line-through; min-height: 0; android-elevation: 0 }',
      ).rules[0]?.declared,
    ).toEqual({
      letterSpacing: -0.025,
      lineHeight: 6,
      textTransform: 'upper',
      textDecoration: 'strikethrough',
      minHeight: 0,
    })
  })
})

describe('styles that change with a condition', () => {
  const on = (name: string): ir.Expression => ({ kind: 'state', name, type: { kind: 'boolean' } })
  const cases = (given: [name: string, condition: ir.Expression, value: string][]) => {
    const element: Element = {
      kind: 'element',
      tag: 'Column',
      attributes: given.map(([name, condition, value]) => ({
        name,
        value: {
          kind: 'conditional',
          condition,
          then: ir.text(value),
          else: { kind: 'nothing', type: { kind: 'optional', of: { kind: 'string' } } },
          type: { kind: 'string' },
        },
        span,
      })),
      events: [],
      model: undefined,
      children: [],
      span,
    }
    return cascade(element, sheet(''), []).cases.map(({ condition, declared }) => ({
      condition,
      declared,
    }))
  }

  it('are one case under one condition', () => {
    expect(
      cases([
        ['paddingTop', on('a'), '4'],
        ['opacity', on('a'), '0.5'],
      ]),
    ).toEqual([{ condition: on('a'), declared: { paddingTop: 4, opacity: 0.5 } }])
  })

  it('keep the sides that each of two conditions changes while both hold', () => {
    expect(
      cases([
        ['paddingTop', on('a'), '4'],
        ['paddingBottom', on('b'), '6'],
      ]),
    ).toEqual([
      { condition: on('a'), declared: { paddingTop: 4 } },
      { condition: on('b'), declared: { paddingBottom: 6 } },
      {
        condition: {
          kind: 'logical',
          operator: '&&',
          left: on('a'),
          right: on('b'),
          type: { kind: 'boolean' },
        },
        declared: { paddingTop: 4, paddingBottom: 6 },
      },
    ])
  })

  it('are never put together when one is there only without the other', () => {
    const off: ir.Expression = { kind: 'not', operand: on('a'), type: { kind: 'boolean' } }
    expect(
      cases([
        ['paddingTop', on('a'), '4'],
        ['paddingBottom', off, '6'],
      ]),
    ).toHaveLength(2)
  })
})
