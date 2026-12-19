import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { readColor } from '../style/color.js'
import { gridLayout } from './grid-layout.js'
import type { ElementReader } from './reader.js'

const CODE = 'unsupported-glass'

const POINTS = /^\d*\.?\d+$/

/** Jolt's `Glass`: a `Grid` with Liquid Glass for a background. */
export function glassView(element: ElementReader): ir.Stack | ir.Layers | undefined {
  const variant = element.constant('variant', ['regular', 'clear']) ?? 'regular'
  const isInteractive = element.boolean('interactive') ?? false
  const radius = element.written('radius') ?? 'capsule'
  element.constant('fallback', ['blur'])
  const tinted = element.written('tint')
  const tint = tinted === undefined ? undefined : readColor(tinted)
  if (element.declares('backgroundColor') || element.declares('borderRadius')) {
    element.refuse(CODE, 'Use tint and radius to style a Glass surface')
  }
  if (tinted !== undefined && !tint) {
    element.refuse(CODE, 'tint takes a color, as in #336699, rgb(51, 102, 153) or white')
  }
  if (radius !== 'capsule' && !POINTS.test(radius)) {
    element.refuse(CODE, 'radius takes capsule or a number of points')
  }
  const glass: ir.Glass = {
    variant,
    isInteractive,
    ...(tint && { tint }),
    ...(radius !== 'capsule' && { cornerRadius: Number(radius) }),
  }
  const view = gridLayout(element)
  return view && { ...view, style: { ...view.style, glass } }
}

/** Jolt's `GlassGroup`: a `Grid` whose glass joins when it comes close. */
export function glassContainer(element: ElementReader): ir.Stack | ir.Layers | undefined {
  const written = element.written('spacing') ?? '16'
  const spacing = POINTS.test(written) ? Number(written) : NaN
  if (!(spacing <= 200)) {
    element.refuse(CODE, 'spacing takes a number of points from 0 to 200')
  }
  const view = gridLayout(element)
  return view && { ...view, style: { ...view.style, glassSpacing: spacing } }
}
