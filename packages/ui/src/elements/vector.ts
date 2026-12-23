import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element, Node } from '../element.js'
import type { ElementReader } from './reader.js'

const CODE = 'unsupported-vector'
const STRING = { kind: 'string' } as const
const BLACK: ir.Tint = { kind: 'color', color: { red: 0, green: 0, blue: 0, alpha: 1 } }

/** The tags of a drawing, by what each is. */
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line'])
const GRADIENTS = new Set(['linearGradient', 'radialGradient'])

/**
 * The tags that are parts of a drawing, and nothing outside one. As `flex`, they and `vector` are
 * what another vocabulary is read into, and no element that a template writes.
 */
export const DRAWN: ReadonlySet<string> = new Set([
  ...SHAPES,
  ...GRADIENTS,
  'group',
  'defs',
  'stop',
])

/** What a shape is drawn with unless it says otherwise, which what holds it says. */
interface Inherited extends Omit<ir.Paint, 'opacity'> {
  /** What `currentColor` stands for. */
  color: ir.Tint
}

type Given = Pick<Attribute, 'value' | 'span'> & { name: string }

/** The attributes of an element of a drawing, each taken once. What is left is not supported. */
class Attributes {
  private readonly left: Map<string, Attribute>

  constructor(
    readonly tag: string,
    readonly span: ir.Span,
    attributes: readonly Attribute[],
    private readonly report: (diagnostic: ir.Diagnostic) => void,
  ) {
    this.left = new Map(attributes.map((attribute) => [attribute.name, attribute]))
  }

  take(name: string): Given | undefined {
    const found = this.left.get(name)
    this.left.delete(name)
    return found && { name: found.written ?? name, value: found.value, span: found.span }
  }

  refuse(message: string, span = this.span): void {
    this.report({ code: CODE, message, span })
  }

  finish(): void {
    for (const [name, { span, written }] of this.left)
      this.report({
        code: 'unknown-attribute',
        message: `${written ?? name} is not supported on ${this.tag} yet`,
        span,
      })
  }
}

const isText = (value: ir.Expression): value is ir.Literal & { value: string } =>
  value.kind === 'literal' && typeof value.value === 'string'

const literal = (value: number): ir.Expression => ({
  kind: 'literal',
  value,
  type: { kind: 'double' },
})

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i

/** A number that is written out, as a number or as the text of one. */
function written(value: ir.Expression): number | undefined {
  if (value.kind === 'literal' && typeof value.value === 'number') return value.value
  if (isText(value) && NUMBER.test(value.value.trim())) return Number(value.value)
  return undefined
}

class Drawer {
  private readonly gradients = new Map<string, ir.Gradient>()

  constructor(private readonly report: (diagnostic: ir.Diagnostic) => void) {}

  private attributes(element: Element): Attributes {
    return new Attributes(
      element.written ?? element.tag,
      element.span,
      element.attributes,
      this.report,
    )
  }

  /** A number, or a percentage of the box of the drawing along `axis`. */
  measure(
    given: Given | undefined,
    from: Attributes,
    axis?: ir.Measure['of'],
  ): ir.Measure | undefined {
    if (!given) return undefined
    const { value } = given
    const known = written(value)
    if (known !== undefined) return { value: literal(known) }
    const percent = isText(value) ? /^([-+]?\d*\.?\d+)%$/.exec(value.value.trim())?.[1] : undefined
    if (percent !== undefined && axis) return { value: literal(Number(percent)), of: axis }
    if (ir.isNumeric(value.type)) return { value }
    from.refuse(
      `${given.name} is a number${axis ? ', or a percentage that is written out' : ''}`,
      given.span,
    )
    return undefined
  }

  number(given: Given | undefined, from: Attributes): ir.Expression | undefined {
    return this.measure(given, from)?.value
  }

  tint(given: Given, from: Attributes, inherited: Inherited): ir.Tint | 'none' | undefined {
    const { value } = given
    if (isText(value)) {
      const text = value.value.trim()
      if (text === 'none') return 'none'
      if (text === 'currentColor') return inherited.color
      const color = ir.readColor(text)
      if (color) return { kind: 'color', color }
      from.refuse(`${text} is not a color that ${given.name} reads`, given.span)
      return undefined
    }
    if (value.type.kind === 'string') {
      if (isRead(value)) return { kind: 'text', value }
      from.refuse(
        `${given.name} names a gradient or currentColor alone, or as one of the two sides of a condition`,
        given.span,
      )
      return undefined
    }
    from.refuse(`${given.name} is a color, written out or as text`, given.span)
    return undefined
  }

  /** What fills or outlines a shape: absent where the attribute is, and `none` where it says so. */
  ink(
    given: Given | undefined,
    from: Attributes,
    inherited: Inherited,
    otherwise: ir.Ink | undefined,
  ): ir.Ink | undefined {
    if (!given) return otherwise
    const { value } = given
    if (value.kind === 'conditional') {
      const side = (of: ir.Expression) =>
        this.ink({ ...given, value: of }, from, inherited, otherwise)
      const then = side(value.then)
      const other = side(value.else)
      if (!then && !other) return undefined
      return {
        kind: 'either',
        condition: value.condition,
        ...(then && { then }),
        ...(other && { else: other }),
      }
    }
    const named = isText(value) ? /^url\(#(.+)\)$/.exec(value.value.trim())?.[1] : undefined
    if (named !== undefined) {
      const gradient = this.gradients.get(named)
      if (!gradient) from.refuse(`No gradient of the drawing has the id ${named}`, given.span)
      return gradient
    }
    if (value.type.kind === 'optional' && value.type.of.kind === 'string') {
      const fallback = textOf(otherwise)
      if (!fallback) {
        from.refuse(
          `${given.name} may be missing, where the gradient that is inherited cannot take its place: give it a color`,
          given.span,
        )
        return undefined
      }
      return { kind: 'text', value: { kind: 'coalesce', value, fallback, type: STRING } }
    }
    const tint = this.tint(given, from, inherited)
    return tint === 'none' ? undefined : tint
  }

  /** What a shape or a group says of how shapes are drawn, over what holds it says. */
  paint(from: Attributes, inherited: Inherited): Inherited {
    const color = from.take('color')
    const current = color ? this.tint(color, from, inherited) : undefined
    const own: Inherited = {
      ...inherited,
      ...(current && current !== 'none' && { color: current }),
    }
    const fill = this.ink(from.take('fill'), from, own, inherited.fill)
    const stroke = this.ink(from.take('stroke'), from, own, inherited.stroke)
    const strokeWidth = this.number(from.take('strokeWidth'), from) ?? inherited.strokeWidth
    const fillOpacity = this.number(from.take('fillOpacity'), from) ?? inherited.fillOpacity
    const strokeOpacity = this.number(from.take('strokeOpacity'), from) ?? inherited.strokeOpacity
    const chosen = <T extends string>(name: string, values: readonly T[], usual: string) => {
      const given = from.take(name)
      if (!given) return undefined
      const text = isText(given.value) ? given.value.value : undefined
      if (text === usual) return 'usual' as const
      const found = values.find((each) => each === text)
      if (!found) from.refuse(`${given.name} is ${[usual, ...values].join(', ')}`, given.span)
      return found
    }
    const cap = chosen('strokeLinecap', ['round', 'square'] as const, 'butt')
    const join = chosen('strokeLinejoin', ['round', 'bevel'] as const, 'miter')
    const rule = chosen('fillRule', ['evenodd'] as const, 'nonzero')
    const dashes = from.take('strokeDasharray')
    const dash = dashes && this.dashes(dashes, from)
    from.take('clipRule')
    from.take('id')
    const limit = from.take('strokeMiterlimit')
    if (limit && written(limit.value) !== 4)
      from.refuse('strokeMiterlimit is 4, which is what it is when it is not given', limit.span)
    const kept = <K extends keyof Inherited>(key: K, value: Inherited[K] | 'usual' | undefined) =>
      value === 'usual' ? {} : value === undefined ? pick(inherited, key) : { [key]: value }
    return {
      color: own.color,
      ...(fill && { fill }),
      ...(stroke && { stroke }),
      ...(strokeWidth && { strokeWidth }),
      ...(fillOpacity && { fillOpacity }),
      ...(strokeOpacity && { strokeOpacity }),
      ...kept('cap', cap),
      ...kept('join', join),
      ...(rule === 'usual'
        ? {}
        : rule === 'evenodd'
          ? { evenOdd: true }
          : pick(inherited, 'evenOdd')),
      ...(dash === undefined ? pick(inherited, 'dash') : dash.length > 0 ? { dash } : {}),
    }
  }

  private dashes(given: Given, from: Attributes): number[] | undefined {
    const { value } = given
    const parts =
      value.kind === 'array'
        ? value.elements.map(written)
        : isText(value)
          ? value.value.trim() === 'none'
            ? []
            : value.value
                .trim()
                .split(/[\s,]+/)
                .map((part) => (NUMBER.test(part) ? Number(part) : undefined))
          : [written(value)]
    if (parts.some((part) => part === undefined || part < 0)) {
      from.refuse(`${given.name} is lengths that are written out, as in "4 2"`, given.span)
      return undefined
    }
    return parts as number[]
  }

  /** The gradients that the drawing declares, wherever in it, by their ids. */
  declare(nodes: readonly Node[], inherited: Inherited, defining = false): void {
    for (const node of nodes) {
      if (node.kind === 'when') {
        this.declare(node.then, inherited, defining)
        this.declare(node.else, inherited, defining)
      } else if (node.kind === 'each') this.declare(node.children, inherited, defining)
      else if (node.kind !== 'element') {
        if (defining)
          this.report({
            code: CODE,
            message: 'The Defs of a drawing hold its gradients, each written out',
            span: node.span,
          })
      } else if (GRADIENTS.has(node.tag)) this.gradient(node, inherited)
      else if (node.tag === 'defs') this.declare(node.children, inherited, true)
      else if (defining)
        this.report({
          code: CODE,
          message: `<${node.written ?? node.tag}> is not supported in the Defs of a drawing yet`,
          span: node.span,
        })
      else this.declare(node.children, inherited)
    }
  }

  private gradient(element: Element, inherited: Inherited): void {
    const from = this.attributes(element)
    const id = from.take('id')
    const units = from.take('gradientUnits')
    const within =
      units && isText(units.value) && units.value.value === 'userSpaceOnUse' ? 'drawing' : 'shape'
    /** A point of a gradient: a fraction of the shape, or a length of the drawing. */
    const read = (given: Given): number | undefined => {
      const text = isText(given.value) ? given.value.value.trim() : undefined
      const percent = text === undefined ? undefined : /^([-+]?\d*\.?\d+)%$/.exec(text)?.[1]
      return percent !== undefined && within === 'shape'
        ? Number(percent) / 100
        : written(given.value)
    }
    const point = (name: string, usual: number): number => {
      const given = from.take(name)
      if (!given) return usual
      const known = read(given)
      if (known === undefined)
        from.refuse(`${given.name} of a gradient is a number that is written out`, given.span)
      return known ?? usual
    }
    const stops = element.children.flatMap((child): ir.GradientStop[] => {
      if (child.kind !== 'element' || child.tag !== 'stop') {
        this.report({
          code: CODE,
          message: 'A gradient holds its stops, each written out',
          span: child.span,
        })
        return []
      }
      const stop = this.attributes(child)
      const offset = stop.take('offset')
      const text = offset && isText(offset.value) ? offset.value.value.trim() : undefined
      const percent = text === undefined ? undefined : /^([-+]?\d*\.?\d+)%$/.exec(text)?.[1]
      const at = percent !== undefined ? Number(percent) / 100 : offset && written(offset.value)
      if (offset && at === undefined)
        stop.refuse('offset is a number from 0 to 1 or a percentage, written out', offset.span)
      const colored = stop.take('stopColor')
      const color = colored ? this.tint(colored, stop, inherited) : BLACK
      const opacity = this.number(stop.take('stopOpacity'), stop)
      stop.finish()
      if (!color) return []
      return [
        {
          offset: Math.min(1, Math.max(0, at ?? 0)),
          color: color === 'none' ? { kind: 'color', color: ir.readColor('transparent')! } : color,
          ...(opacity && { opacity }),
        },
      ]
    })
    let gradient: ir.Gradient
    if (element.tag === 'linearGradient')
      gradient = {
        kind: 'linear',
        x1: point('x1', 0),
        y1: point('y1', 0),
        x2: point('x2', within === 'shape' ? 1 : 0),
        y2: point('y2', 0),
        stops,
        within,
      }
    else {
      const middle = within === 'shape' ? 0.5 : 0
      const cx = point('cx', middle)
      const cy = point('cy', middle)
      const across = from.take('rx')
      const down = from.take('ry')
      const sides = [across, down].flatMap((side) => (side ? [side] : []))
      const [rx, ry] = sides.map(read)
      if (sides.length > 0 && (rx === undefined || (ry !== undefined && rx !== ry)))
        from.refuse('A radial gradient is as wide as it is tall, in the units it is written in')
      const r = point('r', rx ?? middle)
      for (const [name, center] of [
        ['fx', cx],
        ['fy', cy],
      ] as const) {
        const focus = from.take(name)
        if (focus && read(focus) !== center)
          from.refuse('A radial gradient starts from its center', focus.span)
      }
      gradient = { kind: 'radial', cx, cy, r, stops, within }
    }
    from.finish()
    if (!id || !isText(id.value))
      return from.refuse('A gradient has an id that is written out, which a shape names it by')
    this.gradients.set(id.value.value, gradient)
  }

  draw(nodes: readonly Node[], inherited: Inherited): ir.Drawing[] {
    return nodes.flatMap((node): ir.Drawing[] => {
      switch (node.kind) {
        case 'when':
          return [
            {
              kind: 'when',
              condition: node.condition,
              then: this.draw(node.then, inherited),
              else: this.draw(node.else, inherited),
              span: node.span,
            },
          ]
        case 'each':
          return [
            {
              kind: 'each',
              items: node.items,
              item: node.item,
              index: node.index,
              children: this.draw(node.children, inherited),
              span: node.span,
            },
          ]
        case 'element':
          return this.element(node, inherited)
        default:
          this.report({
            code: CODE,
            message:
              'A drawing holds shapes, groups and gradients: write the shapes of a component in the drawing that shows them',
            span: node.span,
          })
          return []
      }
    })
  }

  private element(element: Element, inherited: Inherited): ir.Drawing[] {
    const { tag, span } = element
    if (tag === 'defs' || GRADIENTS.has(tag)) return []
    const from = this.attributes(element)
    if (tag === 'group') {
      const opacity = this.number(from.take('opacity'), from)
      const x = this.number(from.take('x'), from)
      const y = this.number(from.take('y'), from)
      const scale = this.number(from.take('scale'), from)
      const rotation = this.number(from.take('rotation'), from)
      const originX = this.number(from.take('originX'), from)
      const originY = this.number(from.take('originY'), from)
      const own = this.paint(from, inherited)
      from.finish()
      const children = this.draw(element.children, own)
      if (![opacity, x, y, scale, rotation].some((value) => value !== undefined)) return children
      return [
        {
          kind: 'group',
          ...(opacity && { opacity }),
          ...(x && { x }),
          ...(y && { y }),
          ...(scale && { scale }),
          ...(rotation && { rotation }),
          ...((originX || originY) && {
            origin: { x: originX ?? literal(0), y: originY ?? literal(0) },
          }),
          children,
          span,
        },
      ]
    }
    if (!SHAPES.has(tag)) {
      this.report({
        code: CODE,
        message: `<${element.written ?? tag}> is not supported in a drawing yet`,
        span,
      })
      return []
    }
    const zero: ir.Measure = { value: literal(0) }
    const across = (name: string) => this.measure(from.take(name), from, 'width')
    const down = (name: string) => this.measure(from.take(name), from, 'height')
    const needed = (name: string, value: ir.Measure | undefined) => {
      if (!value) from.refuse(`${element.written ?? tag} needs ${name}`)
      return value ?? zero
    }
    let shape: ir.Shape | undefined
    if (tag === 'path') {
      const data = from.take('d')
      if (!data || data.value.type.kind !== 'string')
        from.refuse('A Path needs d, the text of its outline', data?.span)
      else shape = { kind: 'path', data: data.value, span }
    } else if (tag === 'rect') {
      const rx = across('rx')
      const ry = down('ry')
      shape = {
        kind: 'rect',
        x: across('x') ?? zero,
        y: down('y') ?? zero,
        width: needed('width', across('width')),
        height: needed('height', down('height')),
        ...(rx && { rx }),
        ...(ry && { ry }),
        span,
      }
    } else if (tag === 'circle')
      shape = {
        kind: 'circle',
        cx: across('cx') ?? zero,
        cy: down('cy') ?? zero,
        r: needed('r', this.measure(from.take('r'), from)),
        span,
      }
    else if (tag === 'ellipse')
      shape = {
        kind: 'ellipse',
        cx: across('cx') ?? zero,
        cy: down('cy') ?? zero,
        rx: needed('rx', across('rx')),
        ry: needed('ry', down('ry')),
        span,
      }
    else
      shape = {
        kind: 'line',
        x1: across('x1') ?? zero,
        y1: down('y1') ?? zero,
        x2: across('x2') ?? zero,
        y2: down('y2') ?? zero,
        span,
      }
    const opacity = this.number(from.take('opacity'), from)
    const { color: _, ...paint } = this.paint(from, inherited)
    from.finish()
    for (const child of element.children)
      this.report({
        code: 'unexpected-children',
        message: `${element.written ?? tag} cannot have children`,
        span: child.span,
      })
    return shape ? [{ ...shape, ...paint, ...(opacity && { opacity }) }] : []
  }
}

function pick<K extends keyof Inherited>(from: Inherited, key: K): Partial<Inherited> {
  return from[key] === undefined ? {} : { [key]: from[key] }
}

/** Whether every text written out in a color is one that the targets read as the app runs. */
function isRead(value: ir.Expression): boolean {
  if (isText(value)) return value.value.trim() === 'none' || ir.readColor(value.value) !== undefined
  if (value.kind === 'conditional') return isRead(value.then) && isRead(value.else)
  if (value.kind === 'coalesce') return isRead(value.value) && isRead(value.fallback)
  return true
}

/** A color that is known as the text the targets read it from. */
function textOf(ink: ir.Ink | undefined): ir.Expression | undefined {
  if (!ink) return ir.text('none')
  if (ink.kind === 'text') return ink.value
  if (ink.kind !== 'color') return undefined
  const { red, green, blue, alpha } = ink.color
  return ir.text(`rgba(${red}, ${green}, ${blue}, ${alpha})`)
}

/**
 * A drawing, as an `<Svg>` of React Native is: the shapes it holds, the gradients they are drawn
 * with, and what it says of all of them.
 */
export function vector(element: ElementReader): ir.Vector | undefined {
  const report = (diagnostic: ir.Diagnostic) => element.report(diagnostic)
  const drawer = new Drawer(report)
  const root = new Attributes(
    element.writtenTag,
    element.span,
    ['color', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'strokeDasharray']
      .concat(['fillOpacity', 'strokeOpacity', 'fillRule', 'strokeMiterlimit'])
      .flatMap((name) => {
        const value = element.attribute(name)
        return value ? [{ name, value, span: element.span }] : []
      }),
    report,
  )
  const inherited = drawer.paint(root, { color: BLACK, fill: BLACK })
  const sides = ['boxX', 'boxY', 'boxWidth', 'boxHeight'].map((name) => element.attribute(name))
  const [x, y, width, height] = sides
  const numeric = sides.every((side) => side === undefined || ir.isNumeric(side.type))
  if (!numeric) element.refuse(CODE, 'viewBox is four numbers')
  const fit = element.constant('fit', ['meet', 'slice', 'stretch'] as const) ?? 'meet'
  const nodes = element.nodes()
  drawer.declare(nodes, inherited)
  const style = element.box()
  return {
    kind: 'vector',
    ...(x && y && width && height && numeric && { box: { x, y, width, height } }),
    fit,
    drawing: drawer.draw(nodes, inherited),
    style,
    span: element.span,
  }
}
