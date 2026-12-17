import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { readColor } from './color.js'

/** What the styles of an element come to, before it is known what room the element has. */
export interface Declared extends ir.TabBar {
  maxWidth?: number
  width?: number
  height?: number
  horizontalAlignment?: Alignment
  verticalAlignment?: Alignment
  marginTop?: number
  marginRight?: number
  marginBottom?: number
  marginLeft?: number
  paddingTop?: number
  paddingRight?: number
  paddingBottom?: number
  paddingLeft?: number
  backgroundColor?: ir.Background
  fontFamily?: ir.FontFamily
  borderRadius?: number | [number, number, number, number]
  opacity?: number
  scaleX?: number
  scaleY?: number
  color?: ir.Color
  fontSize?: number
  fontWeight?: ir.FontWeight
  textAlignment?: ir.Placement
  textWrap?: boolean
  /** `none` keeps text at its size when the person asks the system for larger text. */
  textSizeAdjust?: 'auto' | 'none'
  tintColor?: ir.Color
  borderTopWidth?: number
  borderRightWidth?: number
  borderBottomWidth?: number
  borderLeftWidth?: number
  borderTopColor?: ir.Color
  borderRightColor?: ir.Color
  borderBottomColor?: ir.Color
  borderLeftColor?: ir.Color
  /** Undefined where `none` takes away the one of another rule. */
  boxShadow?: ir.Shadow
  minWidth?: number
  minHeight?: number
  /** In ems of the size of the text. */
  letterSpacing?: number
  /** The points added between lines, as NativeScript reads it. */
  lineHeight?: number
  placeholderColor?: ir.Color
  textTransform?: 'none' | 'upper' | 'lower'
  textDecoration?: 'none' | 'underline' | 'strikethrough'
}

export type Alignment = ir.Placement | 'stretch'

/** One property, as a stylesheet names it and as an element takes it for an attribute. */
export interface Property {
  css: string
  attribute: string
  /** What its value has to be, for whoever wrote another. */
  takes: string
  read(value: string): Declared | undefined
}

type Reader<T> = (value: string) => T | undefined

const LENGTH = 'a number of points, as in 16'
const COLOR = 'a color, as in #336699, rgb(51, 102, 153) or white'

function length(value: string): number | undefined {
  const [, points] = /^(\d*\.?\d+)(?:dip)?$/.exec(value) ?? []
  return points === undefined ? undefined : Number(points)
}

function within(least: number, most: number): Reader<number> {
  return (value) => {
    const number = /^\d*\.?\d+$/.test(value) ? Number(value) : NaN
    return number >= least && number <= most ? number : undefined
  }
}

function oneOf<T>(values: Record<string, T>): Reader<T> {
  return (value) => (Object.hasOwn(values, value) ? values[value] : undefined)
}

function listed(values: object): string {
  const names = Object.keys(values)
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
}

function property<K extends keyof Declared>(
  css: string,
  field: K,
  takes: string,
  read: Reader<Declared[K]>,
  attribute = css.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()),
): Property {
  return {
    css,
    attribute,
    takes,
    read(value) {
      const found = read(value)
      return found === undefined ? undefined : { [field]: found }
    },
  }
}

type Side = 'Top' | 'Right' | 'Bottom' | 'Left'

const SIDES: Side[] = ['Top', 'Right', 'Bottom', 'Left']

function topMargin(value: string) {
  if (!value.startsWith('-')) return length(value)
  const points = length(value.slice(1))
  return points === undefined ? undefined : -points
}

/** A side and the three others, as CSS fills in the ones that are left out. */
function sides(of: 'margin' | 'padding'): Property[] {
  const all: Property = {
    css: of,
    attribute: of,
    takes: 'one to four numbers of points, as in 8 16',
    read(value) {
      const given = value.split(/\s+/).map(length)
      if (given.length > 4 || given.includes(undefined)) return undefined
      const [top, right = top, bottom = top, left = right] = given
      return Object.fromEntries(
        [top, right, bottom, left].map((points, at) => [`${of}${SIDES[at]}`, points]),
      )
    },
  }
  return [
    all,
    ...SIDES.map((side) =>
      property(
        `${of}-${side.toLowerCase()}`,
        `${of}${side}`,
        LENGTH,
        of === 'margin' && side === 'Top' ? topMargin : length,
      ),
    ),
  ]
}

/** The words of a value, where a color such as rgb(0, 0, 0) is one word. */
function words(value: string): string[] {
  const found: string[] = []
  let depth = 0
  let word = ''
  for (const character of value.trim()) {
    if (character === '(') depth++
    if (character === ')') depth--
    if (/\s/.test(character) && depth === 0) {
      if (word) found.push(word)
      word = ''
    } else word += character
  }
  return word ? [...found, word] : found
}

/** One to four values, one for each side, as CSS fills in the sides that are left out. */
function eachSide<T>(value: string, read: Reader<T>): [T, T, T, T] | undefined {
  const given = words(value).map(read)
  if (given.length === 0 || given.length > 4 || given.includes(undefined)) return undefined
  const [top, right = top, bottom = top, left = right] = given as T[]
  return [top!, right!, bottom!, left!]
}

/** The width and the color of the border of every side, and of each. */
function borders(): Property[] {
  const all = (part: 'Width' | 'Color', takes: string, read: Reader<number | ir.Color>) => ({
    css: `border-${part.toLowerCase()}`,
    attribute: `border${part}`,
    takes,
    read(value: string): Declared | undefined {
      const found = eachSide(value, read)
      return (
        found && Object.fromEntries(SIDES.map((side, at) => [`border${side}${part}`, found[at]]))
      )
    },
  })
  return [
    all('Width', 'one to four numbers of points, as in 1 or 1 0', length),
    all('Color', 'one to four colors, as in #dddddd', readColor),
    ...SIDES.flatMap((side) => [
      property(`border-${side.toLowerCase()}-width`, `border${side}Width`, LENGTH, length),
      property(`border-${side.toLowerCase()}-color`, `border${side}Color`, COLOR, readColor),
    ]),
  ]
}

/** `0 2 3 rgba(0, 0, 0, 0.15)`: offsets, blur and color, as NativeScript writes one shadow. */
function shadow(value: string): Declared | undefined {
  if (value === 'none') return { boxShadow: undefined }
  const parts = words(value)
  const color = readColor(parts.at(-1) ?? '')
  const offsets = parts
    .slice(0, -1)
    .map((part) => (/^-?\d*\.?\d+(?:px|dip)?$/.test(part) ? parseFloat(part) : NaN))
  if (!color || offsets.length < 2 || offsets.length > 3 || offsets.some(Number.isNaN))
    return undefined
  const [x = 0, y = 0, blur = 0] = offsets
  return blur < 0 ? undefined : { boxShadow: { x, y, blur, color } }
}

const HORIZONTAL: Record<string, Alignment> = {
  left: 'start',
  start: 'start',
  center: 'center',
  right: 'end',
  end: 'end',
  stretch: 'stretch',
}

const VERTICAL: Record<string, Alignment> = {
  top: 'start',
  middle: 'center',
  center: 'center',
  bottom: 'end',
  stretch: 'stretch',
}

const TEXT: Record<string, ir.Placement> = { left: 'start', center: 'center', right: 'end' }

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const

function weight(value: string): ir.FontWeight | undefined {
  const named = { normal: 400, bold: 700 }[value] ?? Number(value)
  return WEIGHTS.find((weight) => weight === named)
}

/** `auto` is what a size is until it is given, so it takes the size back. */
function size(css: 'width' | 'height'): Property {
  return {
    css,
    attribute: css,
    takes: `${LENGTH}, or auto`,
    read(value) {
      const points = value === 'auto' ? 'auto' : length(value)
      return points === undefined ? undefined : { [css]: points === 'auto' ? undefined : points }
    },
  }
}

function family(value: string): ir.FontFamily | undefined {
  const families: string[] = []
  for (const part of value.split(',')) {
    const match = /^(?:"([^"]+)"|'([^']+)'|([\p{L}\p{N}_ .-]+))$/u.exec(part.trim())
    const name = (match?.[1] ?? match?.[2] ?? match?.[3])?.trim()
    if (!name || /[\\/\0]/.test(name)) return undefined
    families.push(name)
  }
  return { families }
}

/** Separate stops outside rgb()/rgba(), then distribute runs of unspecified positions. */
function background(value: string): ir.Background | undefined {
  const body = /^linear-gradient\((.*)\)$/is.exec(value)?.[1]
  if (!body) return readColor(value)
  const parts = body.split(/,(?![^()]*\))/).map((part) => part.trim())
  const direction = /^to\s+(top|right|bottom|left)$/i.exec(parts[0] ?? '')?.[1]
  if (direction) parts.shift()
  if (parts.length < 2) return undefined
  const stops: ir.LinearGradient['stops'] = []
  let anchor = 0
  for (const [index, part] of parts.entries()) {
    const percent = /\s+(\d*\.?\d+)%$/.exec(part)
    const color = readColor(percent ? part.slice(0, percent.index) : part)
    if (!color) return undefined
    const location = percent ? Number(percent[1]) / 100 : index === parts.length - 1 ? 1 : 0
    stops.push({ color, location })
    if (location > 1) return undefined
    if (index && (percent || index === parts.length - 1)) {
      const start = stops[anchor]!.location
      if (location < start) return undefined
      for (let i = anchor + 1; i < index; i++)
        stops[i]!.location = start + ((location - start) * (i - anchor)) / (index - anchor)
      anchor = index
    }
  }
  return {
    direction: (direction?.toLowerCase() ?? 'bottom') as ir.LinearGradient['direction'],
    stops,
  }
}

export const PROPERTIES: Property[] = [
  size('width'),
  property('max-width', 'maxWidth', 'a percentage from 0% to 100%', (value) => {
    if (!value.endsWith('%')) return undefined
    const percent = within(0, 100)(value.slice(0, -1))
    return percent === undefined ? undefined : percent / 100
  }),
  size('height'),
  property(
    'horizontal-align',
    'horizontalAlignment',
    listed(HORIZONTAL),
    oneOf(HORIZONTAL),
    'horizontalAlignment',
  ),
  property(
    'vertical-align',
    'verticalAlignment',
    listed(VERTICAL),
    oneOf(VERTICAL),
    'verticalAlignment',
  ),
  ...sides('margin'),
  ...sides('padding'),
  property('background-color', 'backgroundColor', COLOR, readColor),
  property(
    'background',
    'backgroundColor',
    `${COLOR} or a linear gradient, as in linear-gradient(to right, red, blue)`,
    background,
    'background',
  ),
  ...borders(),
  {
    css: 'box-shadow',
    attribute: 'boxShadow',
    takes: 'its offsets, its blur and its color, as in 0 2 3 rgba(0, 0, 0, 0.15), or none',
    read: shadow,
  },
  property('min-width', 'minWidth', LENGTH, length),
  property('min-height', 'minHeight', LENGTH, length),
  {
    css: 'android-elevation',
    attribute: 'androidElevation',
    takes:
      '0, for now: Mavis Compiler draws no elevation under a view, and box-shadow casts a shadow',
    read: (value) => (value === '0' ? {} : undefined),
  },
  property('border-radius', 'borderRadius', LENGTH, (value) => {
    const parts = value.split(/\s+/).map(length)
    const [a, b = a, c = a, d = b] = parts
    if (
      parts.length > 4 ||
      a === undefined ||
      b === undefined ||
      c === undefined ||
      d === undefined
    )
      return
    return parts.length === 1 ? a : [a, b, c, d]
  }),
  ...(['X', 'Y'] as const).map((axis) =>
    property(
      `scale-${axis.toLowerCase()}`,
      `scale${axis}` as const,
      'a scale factor such as 1 or -1',
      (value) =>
        /^-?\d*\.?\d+$/.test(value) && Number.isFinite(Number(value)) ? Number(value) : undefined,
    ),
  ),
  property('opacity', 'opacity', 'a number from 0 to 1', within(0, 1)),
  property('color', 'color', COLOR, readColor),
  property('tint-color', 'tintColor', COLOR, readColor),
  property(
    'font-family',
    'fontFamily',
    'one or more bundled font names separated by commas',
    family,
  ),
  property('tab-background-color', 'tabBackgroundColor', COLOR, readColor),
  property('tab-text-color', 'tabTextColor', COLOR, readColor),
  property('selected-tab-text-color', 'selectedTabTextColor', COLOR, readColor),
  property('tab-text-font-size', 'tabTextFontSize', LENGTH, length),
  property('font-size', 'fontSize', LENGTH, length),
  property('font-weight', 'fontWeight', 'normal, bold or a hundred from 100 to 900', weight),
  property('letter-spacing', 'letterSpacing', 'a number of ems, as in 0.05 or -0.02', (value) =>
    /^-?\d*\.?\d+(?:em)?$/.test(value) ? parseFloat(value) : undefined,
  ),
  property(
    'line-height',
    'lineHeight',
    'a number of points added between the lines, as in 4',
    length,
  ),
  property('placeholder-color', 'placeholderColor', COLOR, readColor),
  property(
    'text-transform',
    'textTransform',
    'none, uppercase or lowercase',
    oneOf({ none: 'none' as const, uppercase: 'upper' as const, lowercase: 'lower' as const }),
  ),
  property(
    'text-decoration',
    'textDecoration',
    'none, underline or line-through',
    oneOf({
      none: 'none' as const,
      underline: 'underline' as const,
      'line-through': 'strikethrough' as const,
    }),
  ),
  property('text-align', 'textAlignment', listed(TEXT), oneOf(TEXT), 'textAlignment'),
  property(
    'text-size-adjust',
    'textSizeAdjust',
    'auto, which grows with the text size the person chose, or none',
    oneOf({ auto: 'auto' as const, none: 'none' as const }),
  ),
  {
    css: 'white-space',
    attribute: 'textWrap',
    takes: 'normal, wrap or nowrap in a stylesheet, and true or false on an element',
    read: (value) => {
      const wraps = { normal: true, wrap: true, true: true, nowrap: false, false: false }[value]
      return wraps === undefined ? undefined : { textWrap: wraps }
    },
  },
]

/** The property that an element declared, to name it where it was not taken. */
export function propertyOf(field: keyof Declared): Property {
  const css = field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
  const found = PROPERTIES.find((property) => property.css === css || property.attribute === field)
  if (!found) throw new Error(`${field} is not a property`)
  return found
}
