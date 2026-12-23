import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { expr, name, type Context } from './kotlin.js'
import { color } from './view.js'

const isNumber = (value: ir.Expression): value is ir.Literal & { value: number } =>
  value.kind === 'literal' && typeof value.value === 'number'

const float = (value: number) => `${value}f`

function length(value: ir.Expression, ctx: Context): string {
  return isNumber(value) ? float(value.value) : `(${expr(value, ctx)}).toFloat()`
}

function measure({ value, of }: ir.Measure, ctx: Context): string {
  if (!of) return length(value, ctx)
  const share = isNumber(value) ? float(value.value / 100) : `${length(value, ctx)} / 100f`
  return `(${share} * box.${of})`
}

function tint(given: ir.Tint, ctx: Context): string {
  return given.kind === 'color'
    ? `MvInk.Solid(${color(given.color)})`
    : `MvInk.Written(${expr(given.value, ctx)})`
}

function ink(given: ir.Ink | undefined, ctx: Context): string {
  if (!given) return 'null'
  if (given.kind === 'color' || given.kind === 'text') return tint(given, ctx)
  if (given.kind === 'either')
    return `(if (${expr(given.condition, ctx)}) ${ink(given.then, ctx)} else ${ink(given.else, ctx)})`
  const stops = given.stops
    .map(
      (stop) =>
        `MvStop(${float(stop.offset)}, ${tint(stop.color, ctx)}${stop.opacity ? `, ${length(stop.opacity, ctx)}` : ''})`,
    )
    .join(', ')
  const points =
    given.kind === 'linear'
      ? [given.x1, given.y1, given.x2, given.y2]
      : [given.cx, given.cy, given.r]
  const kind = given.kind === 'linear' ? 'Linear' : 'Radial'
  return `MvInk.${kind}(${points.map(float).join(', ')}, listOf(${stops}), ${given.within === 'shape'})`
}

const CAPS = { round: 'StrokeCap.Round', square: 'StrokeCap.Square' }
const JOINS = { round: 'StrokeJoin.Round', bevel: 'StrokeJoin.Bevel' }

function paint(node: ir.Paint, ctx: Context): string {
  const dash = node.dash && (node.dash.length % 2 === 0 ? node.dash : [...node.dash, ...node.dash])
  const parts = [
    node.fill && `fill = ${ink(node.fill, ctx)}`,
    node.stroke && `stroke = ${ink(node.stroke, ctx)}`,
    node.strokeWidth && `width = ${length(node.strokeWidth, ctx)}`,
    node.cap && `cap = androidx.compose.ui.graphics.${CAPS[node.cap]}`,
    node.join && `join = androidx.compose.ui.graphics.${JOINS[node.join]}`,
    dash && `dash = floatArrayOf(${dash.map(float).join(', ')})`,
    node.evenOdd && 'evenOdd = true',
    node.opacity && `opacity = ${length(node.opacity, ctx)}`,
    node.fillOpacity && `fillOpacity = ${length(node.fillOpacity, ctx)}`,
    node.strokeOpacity && `strokeOpacity = ${length(node.strokeOpacity, ctx)}`,
  ].filter((part) => part)
  return `MvPaint(${parts.join(', ')})`
}

/** A drawing as the composable that draws its shapes, with the modifier its style comes to. */
export function vector(node: ir.Vector, modifier: string, out: ir.Writer, ctx: Context): void {
  const { box } = node
  const frame = box
    ? `, box = mvBox(${[box.x, box.y, box.width, box.height].map((side) => length(side, ctx)).join(', ')})`
    : ''
  const fit = node.fit.charAt(0).toUpperCase() + node.fit.slice(1)
  out.block(`MvVector(${modifier}${frame}, fit = MvVectorFit.${fit}) {`, () =>
    drawn(node.drawing, out, ctx),
  )
}

function drawn(drawing: ir.Drawing[], out: ir.Writer, outer: Context): void {
  for (const node of drawing) {
    const ctx = { ...outer, span: node.span }
    const sized = (lengths: Record<string, ir.Measure | undefined>) =>
      Object.entries(lengths)
        .flatMap(([key, value]) => (value ? [`${key} = ${measure(value, ctx)}`] : []))
        .join(', ')
    switch (node.kind) {
      case 'when':
        out.line(`if (${expr(node.condition, ctx)}) {`)
        out.indent(() => drawn(node.then, out, ctx))
        if (node.else.length > 0) {
          out.line('} else {')
          out.indent(() => drawn(node.else, out, ctx))
        }
        out.line('}')
        break
      case 'each': {
        const indexed = node.index !== undefined
        out.block(
          `${expr(node.items, ctx)}.${indexed ? `forEachIndexed { __mvIndex, ${name(node.item)} ->` : `forEach { ${name(node.item)} ->`}`,
          () => {
            if (indexed) out.line(`val ${name(node.index!)} = __mvIndex.toLong()`)
            drawn(node.children, out, ctx)
          },
        )
        break
      }
      case 'group': {
        const parts = [
          node.opacity && `opacity = ${length(node.opacity, ctx)}`,
          node.x && `x = ${length(node.x, ctx)}`,
          node.y && `y = ${length(node.y, ctx)}`,
          node.scale && `scale = ${length(node.scale, ctx)}`,
          node.rotation && `rotation = ${length(node.rotation, ctx)}`,
          node.origin && `originX = ${length(node.origin.x, ctx)}`,
          node.origin && `originY = ${length(node.origin.y, ctx)}`,
        ].filter((part) => part)
        out.block(`group(${parts.join(', ')}) {`, () => drawn(node.children, out, ctx))
        break
      }
      case 'path':
        out.line(`path(${expr(node.data, ctx)}, ${paint(node, ctx)})`)
        break
      case 'rect': {
        const { x, y, width, height, rx, ry } = node
        out.line(`rect(${sized({ x, y, width, height, rx, ry })}, paint = ${paint(node, ctx)})`)
        break
      }
      case 'circle': {
        const { cx, cy, r } = node
        out.line(`circle(${sized({ cx, cy, r })}, paint = ${paint(node, ctx)})`)
        break
      }
      case 'ellipse': {
        const { cx, cy, rx, ry } = node
        out.line(`ellipse(${sized({ cx, cy, rx, ry })}, paint = ${paint(node, ctx)})`)
        break
      }
      case 'line': {
        const { x1, y1, x2, y2 } = node
        out.line(`line(${sized({ x1, y1, x2, y2 })}, paint = ${paint(node, ctx)})`)
        break
      }
    }
  }
}
