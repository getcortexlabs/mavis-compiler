import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { at, binding, type Site } from '../site.js'
import { local } from '../swift.js'
import { expression, range } from './expression.js'
import { color } from './style.js'

/** The name of what draws the shapes inside the closure of a drawing or of a group. */
const PEN = 'mvPen'

const isNumber = (value: ir.Expression): value is ir.Literal & { value: number } =>
  value.kind === 'literal' && typeof value.value === 'number'

/** A drawing as the view that draws its shapes, without what its style says of it. */
export function vector(node: ir.Vector, out: Writer, site: Site): void {
  const { box } = node
  const frame = box
    ? `box: CGRect(x: ${length(box.x, site)}, y: ${length(box.y, site)}, width: ${length(box.width, site)}, height: ${length(box.height, site)}), `
    : ''
  out.block(`MvVector(${frame}fit: .${node.fit}) { ${PEN} in`, () => drawn(node.drawing, out, site))
}

function length(value: ir.Expression, site: Site): string {
  return isNumber(value) ? String(value.value) : `CGFloat(${expression(value, site)})`
}

function share(value: ir.Expression, site: Site): string {
  return isNumber(value) ? String(value.value) : `Double(${expression(value, site)})`
}

function measure({ value, of }: ir.Measure, site: Site): string {
  if (!of) return length(value, site)
  const share = isNumber(value) ? String(value.value / 100) : `${length(value, site)} / 100`
  return `(${share} * ${PEN}.box.${of})`
}

function tint(given: ir.Tint, site: Site): string {
  return given.kind === 'color'
    ? `.color(${color(given.color)})`
    : `.text(${expression(given.value, site)})`
}

function ink(given: ir.Ink | undefined, site: Site): string {
  if (!given) return 'nil'
  if (given.kind === 'color' || given.kind === 'text') return tint(given, site)
  if (given.kind === 'either')
    return `(${expression(given.condition, site)} ? ${ink(given.then, site)} : ${ink(given.else, site)})`
  const stops = given.stops
    .map(
      (stop) =>
        `MvStop(offset: ${stop.offset}, color: ${tint(stop.color, site)}${stop.opacity ? `, opacity: ${share(stop.opacity, site)}` : ''})`,
    )
    .join(', ')
  const points =
    given.kind === 'linear'
      ? `x1: ${given.x1}, y1: ${given.y1}, x2: ${given.x2}, y2: ${given.y2}`
      : `cx: ${given.cx}, cy: ${given.cy}, r: ${given.r}`
  return `.${given.kind}(${points}, stops: [${stops}], inShape: ${given.within === 'shape'})`
}

function paint(node: ir.Paint, site: Site): string {
  const parts = [
    node.fill && `fill: ${ink(node.fill, site)}`,
    node.stroke && `stroke: ${ink(node.stroke, site)}`,
    node.strokeWidth && `width: ${length(node.strokeWidth, site)}`,
    node.cap && `cap: .${node.cap}`,
    node.join && `join: .${node.join}`,
    node.dash && `dash: [${node.dash.join(', ')}]`,
    node.evenOdd && 'evenOdd: true',
    node.opacity && `opacity: ${share(node.opacity, site)}`,
    node.fillOpacity && `fillOpacity: ${share(node.fillOpacity, site)}`,
    node.strokeOpacity && `strokeOpacity: ${share(node.strokeOpacity, site)}`,
  ].filter((part) => part)
  return `MvPaint(${parts.join(', ')})`
}

function drawn(drawing: ir.Drawing[], out: Writer, outer: Site): void {
  for (const node of drawing) {
    const site = at(outer, node.span)
    const sized = (lengths: Record<string, ir.Measure | undefined>) =>
      Object.entries(lengths)
        .flatMap(([name, value]) => (value ? [`${name}: ${measure(value, site)}`] : []))
        .join(', ')
    switch (node.kind) {
      case 'when':
        out.line(`if ${expression(node.condition, site)} {`)
        out.indent(() => drawn(node.then, out, site))
        if (node.else.length > 0) {
          out.line('} else {')
          out.indent(() => drawn(node.else, out, site))
        }
        out.line('}')
        break
      case 'each': {
        const inside = binding(site, [node.item, node.index])
        const items =
          node.items.kind === 'sequence' ? range(node.items, site) : expression(node.items, site)
        const item = local(node.item, inside)
        out.block(
          node.index === undefined
            ? `for ${item} in ${items} {`
            : `for (${local(node.index, inside)}, ${item}) in (${items}).enumerated() {`,
          () => drawn(node.children, out, inside),
        )
        break
      }
      case 'group': {
        const parts = [
          node.opacity && `opacity: ${share(node.opacity, site)}`,
          node.x && `x: ${length(node.x, site)}`,
          node.y && `y: ${length(node.y, site)}`,
          node.scale && `scale: ${length(node.scale, site)}`,
          node.rotation && `rotation: ${share(node.rotation, site)}`,
          node.origin && `originX: ${length(node.origin.x, site)}`,
          node.origin && `originY: ${length(node.origin.y, site)}`,
        ].filter((part) => part)
        out.block(`${PEN}.group(${parts.join(', ')}) { ${PEN} in`, () =>
          drawn(node.children, out, site),
        )
        break
      }
      case 'path':
        out.line(`${PEN}.path(${expression(node.data, site)}, ${paint(node, site)})`)
        break
      case 'rect': {
        const { x, y, width, height, rx, ry } = node
        out.line(`${PEN}.rect(${sized({ x, y, width, height, rx, ry })}, ${paint(node, site)})`)
        break
      }
      case 'circle': {
        const { cx, cy, r } = node
        out.line(`${PEN}.circle(${sized({ cx, cy, r })}, ${paint(node, site)})`)
        break
      }
      case 'ellipse': {
        const { cx, cy, rx, ry } = node
        out.line(`${PEN}.ellipse(${sized({ cx, cy, rx, ry })}, ${paint(node, site)})`)
        break
      }
      case 'line': {
        const { x1, y1, x2, y2 } = node
        out.line(`${PEN}.line(${sized({ x1, y1, x2, y2 })}, ${paint(node, site)})`)
        break
      }
    }
  }
}
