import type { Color } from './style.js'

/** The colors that are known by a name, as CSS writes them in hexadecimal. */
export const NAMED_COLORS: Readonly<Record<string, string>> = {
  black: '#000000',
  silver: '#c0c0c0',
  gray: '#808080',
  grey: '#808080',
  white: '#ffffff',
  maroon: '#800000',
  red: '#ff0000',
  purple: '#800080',
  fuchsia: '#ff00ff',
  green: '#008000',
  lime: '#00ff00',
  olive: '#808000',
  yellow: '#ffff00',
  navy: '#000080',
  blue: '#0000ff',
  teal: '#008080',
  aqua: '#00ffff',
  orange: '#ffa500',
  transparent: '#00000000',
}

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/
const FUNCTION = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/

/**
 * A CSS color in hexadecimal, rgb/rgba notation or a named color. The targets read the same
 * colors from a text as the app runs.
 */
export function readColor(written: string): Color | undefined {
  const value = written.trim().toLowerCase()
  const hex = HEX.exec(NAMED_COLORS[value] ?? value)?.[1]
  if (hex !== undefined) {
    const digits = hex.length < 6 ? [...hex].map((digit) => digit + digit).join('') : hex
    const channel = (at: number) => parseInt(digits.slice(at, at + 2), 16)
    const alpha = digits.length === 8 ? Math.round((channel(6) / 255) * 1000) / 1000 : 1
    return { red: channel(0), green: channel(2), blue: channel(4), alpha }
  }
  const [, red, green, blue, alpha = '1'] = FUNCTION.exec(value) ?? []
  const channels = [red, green, blue].map(Number)
  if (red === undefined || channels.some((channel) => channel > 255) || Number(alpha) > 1) {
    return undefined
  }
  return { red: channels[0]!, green: channels[1]!, blue: channels[2]!, alpha: Number(alpha) }
}
