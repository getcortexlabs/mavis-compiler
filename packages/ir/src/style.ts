import type { Expression } from './expression.js'

/**
 * How a view is sized, placed and drawn. Lengths are in points.
 *
 * What holds a view has room for it. Along an axis, the view is as large as that room when it
 * fills it. Otherwise it is as large as it is told, or as what it holds needs, and stands at one
 * end of the room or in its middle.
 */
/**
 * How far a view that is laid over the box of a stack stands from the sides of that box. Along an
 * axis with both sides, it is as large as what they leave. Along one with neither, it stands at
 * the start, or where `horizontal` and `vertical` say.
 */
export interface Pin {
  top?: Inset
  bottom?: Inset
  leading?: Inset
  trailing?: Inset
  horizontal?: 'center' | 'end'
  vertical?: 'center' | 'end'
}

/**
 * How far from a side: a share of that side of the box, where 1 is all of it, and points, which
 * may be less than none, added up.
 */
export interface Inset {
  share?: number
  points?: number
  /** Points worked out as the app runs. */
  measured?: Expression
}

/** The lengths of a pin that are worked out as the app runs. */
export function pinnedLengths(pin: Pin | undefined): Expression[] {
  if (!pin) return []
  return [pin.top, pin.bottom, pin.leading, pin.trailing].flatMap((inset) => inset?.measured ?? [])
}

/** A pin with each of the lengths that are worked out as the app runs given by `change`. */
export function repinned(pin: Pin, change: (length: Expression) => Expression): Pin {
  const side = (inset: Inset | undefined): Inset | undefined =>
    inset?.measured ? { ...inset, measured: change(inset.measured) } : inset
  const { top, bottom, leading, trailing } = pin
  return {
    ...pin,
    ...(top && { top: side(top) }),
    ...(bottom && { bottom: side(bottom) }),
    ...(leading && { leading: side(leading) }),
    ...(trailing && { trailing: side(trailing) }),
  }
}

/**
 * How a view is drawn apart from where it is laid, worked out as the app runs: how much of it is
 * seen, from 0 to 1, how far it is moved, in points, how much larger it is, and how far it is
 * turned, in degrees, about its middle. It is scaled, then turned, then moved, and what is around
 * it stays where it is.
 */
export interface Pose {
  opacity?: Expression
  x?: Expression
  y?: Expression
  scaleX?: Expression
  scaleY?: Expression
  rotation?: Expression
}

/** What a pose works out as the app runs. */
export function posed(pose: Pose | undefined): Expression[] {
  if (!pose) return []
  const { opacity, x, y, scaleX, scaleY, rotation } = pose
  return [opacity, x, y, scaleX, scaleY, rotation].flatMap((value) => value ?? [])
}

/** A pose with each of what it works out given by `change`. */
export function reposed(pose: Pose, change: (value: Expression) => Expression): Pose {
  return Object.fromEntries(
    Object.entries(pose).map(([name, value]) => [name, value && change(value as Expression)]),
  )
}

export interface Style {
  /** A fraction of the available width. */
  maxWidth?: number
  /** Explicit sizes and vertical insets calculated at render time, in points. */
  measured?: Partial<Record<'width' | 'height' | 'marginTop' | 'paddingBottom', Expression>>
  corners?: [number, number, number, number]
  width?: Extent
  height?: Extent
  /** Where it stands along an axis that it does not fill. Absent where the room is its own size. */
  horizontal?: Placement
  vertical?: Placement
  /** Between its edges and what it holds. Its width and its height count it in. */
  padding?: Edges
  /** Around it, taken out of the room it is given. */
  margin?: Edges
  /** Where it stands over the stack that holds it, out of the flow of what the stack holds. */
  pin?: Pin
  background?: Background
  /** Rounds its corners and cuts what it holds at them. */
  cornerRadius?: number
  /** From 0, which is not seen, to 1. */
  opacity?: number
  scaleX?: number
  scaleY?: number
  /** How it is drawn apart from where it is laid, as the app runs. */
  pose?: Pose
  /** Lines along its edges, inside them, each side with its own. */
  border?: Border
  /** What it casts on what is behind it. */
  shadow?: Shadow
  /** It is at least as large as these, whatever it holds. */
  minWidth?: number
  minHeight?: number
  /** The material behind what it holds, in place of a background. */
  glass?: Glass
  /** How near two pieces of glass inside it come before they join into one. */
  glassSpacing?: number
  /** The color and the font of its text, and of the text inside it that is given no other. */
  color?: Color
  fontFamily?: FontFamily
  fontSize?: number
  fontWeight?: FontWeight
  /** Room between the letters of its text, and of the text inside it, in ems of their size. */
  letterSpacing?: number
  /** Room added between the lines of its text, and of the text inside it, in points. */
  lineSpacing?: number
  /** A line under its text, and the text inside it, or through it. */
  decoration?: 'underline' | 'strikethrough'
  /** Its text written in capitals, or in small letters. */
  textCase?: 'upper' | 'lower'
  /**
   * Its text, and the text inside it, stays the size it is written at when the person asks the
   * system for larger text. It grows with that setting otherwise.
   */
  fixedText?: true
  /** What it changes to while a condition holds, each case over the ones before it. */
  when?: StyleCase[]
}

/** What of a style changes as the app runs. */
export type Changing = Pick<Style, StyleField>

export type StyleField = (typeof CHANGING)[number]

export const CHANGING = [
  'width',
  'height',
  'background',
  'color',
  'opacity',
  'fontSize',
  'fontWeight',
  'cornerRadius',
  'padding',
  'margin',
  'border',
  'shadow',
] as const satisfies (keyof Style)[]

export interface StyleCase {
  condition: Expression
  style: Changing
}

/** A style's value with the cases that change it, the last of them over the others. */
export function changes<K extends StyleField>(
  style: Style,
  field: K,
): { value: Style[K]; cases: { condition: Expression; value: NonNullable<Style[K]> }[] } {
  const cases = (style.when ?? []).flatMap(({ condition, style: changed }) => {
    const value = changed[field]
    return value === undefined ? [] : [{ condition, value: value as NonNullable<Style[K]> }]
  })
  return { value: style[field], cases }
}

/** Whether something is drawn behind a view, always or while a condition holds. */
export function paintsBehind(style: Style): boolean {
  return (
    style.background !== undefined ||
    style.glass !== undefined ||
    style.border !== undefined ||
    style.shadow !== undefined ||
    (style.when ?? []).some((c) => c.style.background !== undefined)
  )
}

/** The lines along the edges of a view: a side has one only where it is given one. */
export interface Border {
  top?: Line
  trailing?: Line
  bottom?: Line
  leading?: Line
}

export interface Line {
  width: number
  color: Color
}

/** A shadow, as far from the view as its offsets and as soft as its blur, in points. */
export interface Shadow {
  x: number
  y: number
  blur: number
  color: Color
}

export type Extent = number | 'fill'

export type Placement = 'start' | 'center' | 'end'

export interface Edges {
  top: number
  trailing: number
  bottom: number
  leading: number
}

export interface FontFamily {
  /** Family, PostScript or file names, in order of preference. */
  families: string[]
  /**
   * The file of the font, from the folder of the file that names it, where the font is one of a
   * package and not of the fonts folder of the app.
   */
  file?: string
}

export type Background = Color | LinearGradient

export interface LinearGradient {
  direction: 'top' | 'right' | 'bottom' | 'left'
  stops: { color: Color; location: number }[]
}

/** In sRGB. The channels go from 0 to 255 and `alpha` from 0, which is clear, to 1. */
export interface Color extends Shade {
  /** The color when the system is dark, where it is another one. */
  dark?: Shade
}

/** A color in sRGB: channels from 0 to 255, and how opaque it is from 0 to 1. */
export interface Shade {
  red: number
  green: number
  blue: number
  alpha: number
}

/**
 * A translucent material that bends what is behind it, as Apple's Liquid Glass does. A target
 * that has none draws the nearest thing it has.
 */
export interface Glass {
  /** `clear` lets more of what is behind it through. */
  variant: 'regular' | 'clear'
  tint?: Color
  /** Whether it answers to being touched, by itself. */
  isInteractive: boolean
  /** The radius of its corners. A capsule, with ends that are half circles, when absent. */
  cornerRadius?: number
}

export type FontWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900
