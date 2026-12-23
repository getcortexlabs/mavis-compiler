import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { refuse, type Holder, type Site } from '../site.js'
import { escaped } from '../swift.js'
import { shownBy } from './branch.js'
import { expression } from './expression.js'

/** What is written after a view to size it, place it and draw it, one modifier to a line. */
export interface Modifiers {
  /** Up to its edges: for a button, they are the label's, so that all of it can be pressed. */
  inner: string[]
  /** Around its edges. */
  outer: string[]
}

type Placed = { [axis in ir.Axis]?: ir.Placement }

const AXES: ir.Axis[] = ['horizontal', 'vertical']

const EXTENT = { horizontal: 'width', vertical: 'height' } as const

const ACROSS: Record<ir.Axis, ir.Axis> = { horizontal: 'vertical', vertical: 'horizontal' }

const ALIGNMENTS: Record<ir.Placement, Record<ir.Placement, string | undefined>> = {
  start: { start: 'topLeading', center: 'leading', end: 'bottomLeading' },
  center: { start: 'top', center: undefined, end: 'bottom' },
  end: { start: 'topTrailing', center: 'trailing', end: 'bottomTrailing' },
}

const WEIGHTS: Record<ir.FontWeight, string> = {
  100: 'ultraLight',
  200: 'thin',
  300: 'light',
  400: 'regular',
  500: 'medium',
  600: 'semibold',
  700: 'bold',
  800: 'heavy',
  900: 'black',
}

export function isBoxed(node: ir.View): node is ir.Boxed {
  return 'style' in node
}

export function background(paint: ir.Background): string {
  if (!('stops' in paint)) return color(paint)
  const [start, end] = {
    left: ['trailing', 'leading'],
    right: ['leading', 'trailing'],
    top: ['bottom', 'top'],
    bottom: ['top', 'bottom'],
  }[paint.direction]
  const stops = paint.stops.map(
    (stop) => `.init(color: ${color(stop.color)}, location: ${stop.location})`,
  )
  return `SwiftUI.LinearGradient(stops: [${stops.join(', ')}], startPoint: .${start}, endPoint: .${end})`
}

/** What is laid over the box of a stack, written as the modifiers that draw it there. */
export interface Layered {
  /** Behind what the stack holds, over its background. */
  under?: string
  /** Over what the stack holds. */
  over?: string
  /** Whether what is laid over it is cut at its edges. */
  clips?: boolean
}

export function modifiers(node: ir.Boxed, site: Site, layered: Layered = {}): Modifiers {
  const { style } = node
  const inside = content(node)
  if (style.glass) site.needs.add('glass')
  const filled = AXES.filter(
    (axis) =>
      (!style.measured?.[EXTENT[axis]] || style.measured[EXTENT[axis]]?.type.kind === 'optional') &&
      fills(node, axis, site.within) &&
      !fillsAlone(node, axis),
  )
  const fixed = AXES.filter(
    (axis) => typeof style[EXTENT[axis]] === 'number' || style.measured?.[EXTENT[axis]],
  )
  const slots = AXES.filter((axis) => stands(node, axis, site.within) !== undefined)
  const changes = (field: ir.StyleField) => ir.changes(style, field).cases.length > 0
  const choose = chooser(style, site)
  const mixed = [
    style.background,
    ...ir.changes(style, 'background').cases.map((c) => c.value),
  ].some((value) => value && 'stops' in value)
  const paint = (value?: ir.Background) => {
    const written = value ? qualified(background(value)) : 'Color.clear'
    return mixed ? `AnyShapeStyle(${written})` : written
  }
  const size = (axis: ir.Axis) => {
    const key = EXTENT[axis]
    const dynamic = style.measured?.[key]
    if (dynamic) {
      const value = expression(dynamic, site)
      return dynamic.type.kind === 'optional'
        ? `(${value}).map { CGFloat(max(0, $0)) }`
        : `CGFloat(max(0, ${value}))`
    }
    return changes(key) ? choose(key, (v) => String(v ?? 0)) : String(style[key])
  }
  const { measured, corners } = style
  const inner = [
    ...fitted(node, site),
    ...text(node, site),
    ...(measured?.paddingBottom
      ? [`.padding(.bottom, CGFloat(max(0, ${expression(measured.paddingBottom, site)})))`]
      : []),
    ...(changes('padding')
      ? [`.padding(${choose('padding', insets)})`]
      : padding(
          measured?.paddingBottom && style.padding
            ? { ...style.padding, bottom: 0 }
            : style.padding,
        )),
    ...frame(
      fixed.map((axis) => `${EXTENT[axis]}: ${size(axis)}`),
      only(inside, fixed),
    ),
    ...frame(filled.map(infinite), only(inside, filled)),
    ...least(style),
    ...(layered.under ? [layered.under] : []),
    ...(changes('background')
      ? [`.background(${choose('background', paint)})`]
      : style.background
        ? [`.background(${background(style.background)})`]
        : []),
    ...(style.glass ? [glass(style.glass)] : []),
    ...(layered.over && layered.clips ? [layered.over] : []),
    ...(corners
      ? [
          `.clipShape(.rect(topLeadingRadius: ${corners[0]}, bottomLeadingRadius: ${corners[3]}, bottomTrailingRadius: ${corners[2]}, topTrailingRadius: ${corners[1]}))`,
        ]
      : changes('cornerRadius')
        ? [`.clipShape(.rect(cornerRadius: ${choose('cornerRadius', (r) => String(r ?? 0))}))`]
        : style.cornerRadius
          ? [`.clipShape(.rect(cornerRadius: ${style.cornerRadius}))`]
          : layered.clips
            ? ['.clipped()']
            : []),
    ...edged(
      style,
      choose,
      changes('cornerRadius')
        ? choose('cornerRadius', (r) => String(r ?? 0))
        : String(style.cornerRadius ?? 0),
    ),
    ...(layered.over && !layered.clips ? [layered.over] : []),
    ...shadowed(style, choose),
    ...(style.scaleX !== undefined || style.scaleY !== undefined
      ? [`.scaleEffect(x: ${style.scaleX ?? 1}, y: ${style.scaleY ?? 1})`]
      : []),
    ...(style.pose ? [posed(style.pose, site)] : []),
  ]
  const outer = [
    ...animations(node, site),
    ...(style.maxWidth === undefined ? [] : [`.modifier(MvMaxWidth(fraction: ${style.maxWidth}))`]),
    ...(changes('opacity')
      ? [`.opacity(${choose('opacity', (o) => String(o ?? 1))})`]
      : style.opacity === undefined
        ? []
        : [`.opacity(${style.opacity})`]),
    ...(measured?.marginTop
      ? [`.padding(.top, CGFloat(${expression(measured.marginTop, site)}))`]
      : []),
    ...(changes('margin')
      ? [`.padding(${choose('margin', insets)})`]
      : padding(measured?.marginTop && style.margin ? { ...style.margin, top: 0 } : style.margin)),
    ...frame(slots.map(infinite), only(style, slots)),
    ...(style.fixedText ? ['.dynamicTypeSize(.large)'] : []),
    ...described(node, site),
  ]
  return { inner, outer }
}

/** A view drawn in a pose, which is worked out where it is drawn. */
function posed(pose: ir.Pose, site: Site): string {
  const parts = (['opacity', 'x', 'y', 'scaleX', 'scaleY', 'rotation'] as const).flatMap((part) => {
    const value = pose[part]
    return value ? [`${part}: ${numeric(value, site)}`] : []
  })
  return `.mvPose { MvPose(${parts.join(', ')}) }`
}

function numeric(value: ir.Expression, site: Site): string {
  const written = expression(value, site)
  return ir.present(value.type).kind === 'integer' && value.kind !== 'literal'
    ? `Double(${written})`
    : written
}

const TRAITS: Record<ir.AccessRole, string> = {
  header: '.isHeader',
  button: '.isButton',
  link: '.isLink',
  image: '.isImage',
}

/** What VoiceOver reads of a view, where it is told more than the view says of itself. */
function described(node: ir.Boxed, site: Site): string[] {
  const { access } = node
  if (!access) return []
  const said = (value: ir.Expression) => `Text(verbatim: ${expression(value, site)})`
  const { label, hint, role, hidden, combined, live } = access
  const read = label ?? (node.kind === 'text' ? node.content : undefined)
  return [
    ...(access.navigationFocus ? ['.modifier(MvNavigationFocus())'] : []),
    ...(access.identifier ? [`.accessibilityIdentifier("${escaped(access.identifier)}")`] : []),
    ...(combined ? ['.accessibilityElement(children: .combine)'] : []),
    ...(label ? [`.accessibilityLabel(${said(label)})`] : []),
    ...(hint ? [`.accessibilityHint(${said(hint)})`] : []),
    ...(role ? [`.accessibilityAddTraits(${TRAITS[role]})`] : []),
    ...(access.selected
      ? [`.accessibilityAddTraits(${expression(access.selected, site)} ? .isSelected : [])`]
      : []),
    ...(hidden ? [`.accessibilityHidden(${expression(hidden, site)})`] : []),
    ...(live && read
      ? [
          `.onChange(of: ${expression(read, site)}) { _, said in AccessibilityNotification.Announcement(said).post() }`,
        ]
      : []),
  ]
}

/**
 * Whether a view is as large as the room it is given along an axis. In a row, what has nothing
 * drawn behind it looks the same stretched as it does in the middle, where the row puts it anyway.
 * What holds views is as large as told, since they may fill it in turn.
 */
function fills(node: ir.Boxed, axis: ir.Axis, within: Holder | undefined): boolean {
  if (node.style[EXTENT[axis]] !== 'fill') return false
  const holds =
    node.kind === 'stack' ||
    node.kind === 'layers' ||
    node.kind === 'scroll' ||
    node.kind === 'pressable'
  const shows = holds || ir.paintsBehind(node.style)
  return shows || within !== 'horizontal' || axis !== 'vertical'
}

/** A text field is as wide as it is let be, and a scroll view as large, with no frame. */
function fillsAlone(node: ir.Boxed, axis: ir.Axis): boolean {
  return node.kind === 'scroll' || (node.kind === 'input' && axis === 'horizontal')
}

/** What holds a condition with a transition animates how its other views move as it changes. */
function animations(node: ir.Boxed, site: Site): string[] {
  const held =
    'children' in node && Array.isArray(node.children) ? (node.children as ir.View[]) : []
  return held.flatMap((child) =>
    child.kind === 'when' && child.transition
      ? [`.animation(.default, value: ${shownBy(child, site)})`]
      : [],
  )
}

/** Where a view is told to stand, unless what holds it puts it there: in the middle. */
function stands(
  node: ir.Boxed,
  axis: ir.Axis,
  within: Holder | undefined,
): ir.Placement | undefined {
  const placement = node.style[axis]
  const isCentered = within === 'layers' || (within !== undefined && ACROSS[within] === axis)
  return placement === 'center' && isCentered ? undefined : placement
}

/** The views that take up room where a view is written, with what holds each. */
function placed(node: ir.View, site: Site): [ir.Boxed, Holder | undefined][] {
  const all = (nodes: ir.View[], inside = site) => nodes.flatMap((child) => placed(child, inside))
  switch (node.kind) {
    case 'when':
      return all([...node.then, ...node.else])
    case 'each':
      return all(node.children)
    case 'listItem':
      return all([node.content])
    case 'tabs':
    case 'deck':
      return all(node.items.map((t) => t.content))
    case 'cover':
      return []
    case 'navigation':
      return all([node.root])
    case 'screen':
      return all([node.content])
    case 'instance': {
      const shown = site.components.get(node.component)
      return shown ? all([shown.view], { ...site, within: undefined }) : []
    }
    case 'slot':
      return []
    default:
      return [[node, site.within]]
  }
}

/**
 * The one view in layers, as it is written: where the layers are only as large as it is, there is
 * nothing for it to fill and nowhere else to stand.
 */
export function alone(node: ir.Layers): ir.Boxed | undefined {
  const [child, ...others] = node.children
  if (!child || others.length > 0 || !isBoxed(child)) return undefined
  const style = { ...child.style }
  for (const axis of AXES) {
    if (node.style[EXTENT[axis]] !== undefined || node.style.measured?.[EXTENT[axis]]) continue
    if (style[EXTENT[axis]] === 'fill') delete style[EXTENT[axis]]
    delete style[axis]
  }
  return { ...child, style }
}

/**
 * What holds views and is only as large as they are, with some that take all they are offered:
 * they are to fill what the largest of them needs, and SwiftUI would give them all there is. So
 * with a text field or a scroll view that is not to be as large as it is let be.
 */
function fitted(node: ir.Boxed, site: Site): string[] {
  const hugs = (axis: ir.Axis) =>
    node.style[EXTENT[axis]] === undefined && !node.style.measured?.[EXTENT[axis]]
  const fixed = (requested: ir.Axis[]) => {
    const axes = requested.filter(
      (axis) => axis !== 'horizontal' || node.style.maxWidth === undefined,
    )
    if (axes.length === 0) return []
    const flags = AXES.map((axis) => `${axis}: ${axes.includes(axis)}`)
    return [axes.length === AXES.length ? '.fixedSize()' : `.fixedSize(${flags.join(', ')})`]
  }
  if (node.kind === 'input')
    return fixed(AXES.filter((axis) => fillsAlone(node, axis) && hugs(axis)))
  if (node.kind === 'scroll') return fixed([ACROSS[node.axis]].filter(hugs))
  if (node.kind !== 'stack' && node.kind !== 'layers') return []
  if (node.kind === 'layers' && alone(node)) return []
  const within = node.kind === 'stack' ? node.axis : 'layers'
  const across = node.kind === 'stack' ? [ACROSS[node.axis]] : AXES
  const grows = (axis: ir.Axis) => (views: ir.View[]) =>
    views
      .flatMap((child) => placed(child, { ...site, within }))
      .some(([view, holder]) => fills(view, axis, holder) || stands(view, axis, holder))
  const held = across.filter((axis) => hugs(axis) && slotted(node, grows(axis), site))
  const isColumn = node.kind === 'stack' && node.align && node.axis === 'vertical'
  return isColumn && held.length > 0 ? ['.modifier(MvHug())'] : fixed(held)
}

/**
 * What a test says of the children of a view, which has to be the same for whatever its slots
 * show: the view is written once for every place that shows its component.
 */
function slotted(node: ir.Stack | ir.Layers, test: (views: ir.View[]) => boolean, site: Site) {
  const owner = site.component
  if (owner === undefined) return test(node.children)
  const answers = ir.viewAnswers(site.components, owner, node.children, test)
  if (answers.size > 1) {
    refuse(
      site,
      'unsupported-slot',
      'This is only as large as what it holds, and only some of what its slots are given fills it, which is not supported yet',
    )
  }
  return answers.has(true)
}

/** Where what a view holds stands when the view is larger than it. */
function content(node: ir.Boxed): Placed {
  switch (node.kind) {
    case 'text':
      return { horizontal: node.alignment }
    case 'toggle':
      return { horizontal: 'start' }
    case 'stack':
      return {
        ...(node.align && { [ACROSS[node.axis]]: node.align }),
        [node.axis]:
          node.distribution === 'center' || node.distribution === 'end'
            ? node.distribution
            : 'start',
      }
    default:
      return {}
  }
}

/** The side that the children of a stack stand at, as the stacks of SwiftUI name it. */
export function side({ axis, align }: ir.Stack): string | undefined {
  if (!align || align === 'center') return undefined
  const sides = {
    vertical: { start: 'leading', end: 'trailing' },
    horizontal: { start: 'top', end: 'bottom' },
  }
  return sides[axis][align]
}

function only(from: Placed, axes: ir.Axis[]): Placed {
  return Object.fromEntries(axes.map((axis) => [axis, from[axis]]))
}

function infinite(axis: ir.Axis): string {
  return `max${axis === 'horizontal' ? 'Width' : 'Height'}: .infinity`
}

function frame(sizes: string[], { horizontal = 'center', vertical = 'center' }: Placed): string[] {
  if (sizes.length === 0) return []
  const aligned = ALIGNMENTS[horizontal][vertical]
  return [`.frame(${[...sizes, ...(aligned ? [`alignment: .${aligned}`] : [])].join(', ')})`]
}

const EDGES = ['top', 'trailing', 'bottom', 'leading'] as const

type Choose = ReturnType<typeof chooser>

/** A choice between what the style is and what its cases make it, written once where all alike. */
function settled<K extends ir.StyleField>(style: ir.Style, choose: Choose, field: K) {
  const variants = [style[field], ...ir.changes(style, field).cases.map(({ value }) => value)]
  return (write: (value: NonNullable<ir.Style[K]> | undefined) => string): string => {
    const written = variants.map((value) => write(value ?? undefined))
    return written.every((each) => each === written[0]) ? written[0]! : choose(field, write)
  }
}

/** The one line on every side of a border, where its sides are all alike. */
export function around(border: ir.Border): ir.Line | undefined {
  const [first, ...others] = EDGES.map((edge) => border[edge])
  const same = (line: ir.Line | undefined) =>
    line?.width === first?.width && JSON.stringify(line?.color) === JSON.stringify(first?.color)
  return first && others.every(same) ? first : undefined
}

/**
 * The lines along the edges: the same line on every side follows the corners, and a side of its
 * own is a line along that edge. A border that a case changes keeps its shape, with no line where
 * a side has none.
 */
function edged(style: ir.Style, choose: Choose, radius: string): string[] {
  const variants = [style.border, ...ir.changes(style, 'border').cases.map(({ value }) => value)]
  const bare = (border: ir.Border | undefined) => !border || EDGES.every((edge) => !border[edge])
  if (variants.every(bare)) return []
  const pick = settled(style, choose, 'border')
  const ink = (line: ir.Line | undefined) => (line ? qualified(color(line.color)) : 'Color.clear')
  if (variants.every((border) => bare(border) || around(border!))) {
    const line = (border: ir.Border | undefined) => (border ? around(border) : undefined)
    const width = pick((border) => String(line(border)?.width ?? 0))
    const shade = pick((border) => ink(line(border)))
    return [
      `.overlay(RoundedRectangle(cornerRadius: ${radius}).strokeBorder(${shade}, lineWidth: ${width}))`,
    ]
  }
  return EDGES.flatMap((edge) => {
    if (!variants.some((border) => border?.[edge])) return []
    const width = pick((border) => String(border?.[edge]?.width ?? 0))
    const shade = pick((border) => ink(border?.[edge]))
    const extent = edge === 'top' || edge === 'bottom' ? 'height' : 'width'
    return [
      `.overlay(alignment: .${edge}) { Rectangle().fill(${shade}).frame(${extent}: ${width}) }`,
    ]
  })
}

/**
 * A shadow as CSS writes one, of the view as a whole and not of each thing it draws: SwiftUI's
 * radius is half of the blur.
 */
function shadowed(style: ir.Style, choose: Choose): string[] {
  const cases = ir.changes(style, 'shadow').cases
  if (!style.shadow && cases.length === 0) return []
  const of = (write: (shadow: ir.Shadow) => string, none: string) =>
    settled(style, choose, 'shadow')((shadow) => (shadow ? write(shadow) : none))
  const shade = of(({ color: given }) => qualified(color(given)), 'Color.clear')
  const radius = of(({ blur }) => String(blur / 2), '0')
  const x = of(({ x }) => String(x), '0')
  const y = of(({ y }) => String(y), '0')
  return [`.compositingGroup().shadow(color: ${shade}, radius: ${radius}, x: ${x}, y: ${y})`]
}

/** The least room a view takes, whatever it holds. */
function least({ minWidth, minHeight }: ir.Style): string[] {
  const sizes = [
    ...(minWidth ? [`minWidth: ${minWidth}`] : []),
    ...(minHeight ? [`minHeight: ${minHeight}`] : []),
  ]
  return sizes.length > 0 ? [`.frame(${sizes.join(', ')})`] : []
}

/** The size that the ems of letter spacing are of: the text's own, or the body's, 17 points. */
const BODY = 17

function glass({ variant, tint, isInteractive, cornerRadius }: ir.Glass): string {
  const given = [
    ...(cornerRadius === undefined ? [] : [`cornerRadius: ${cornerRadius}`]),
    ...(tint ? [`tint: ${color(tint)}`] : []),
    ...(variant === 'clear' ? ['isClear: true'] : []),
    ...(isInteractive ? ['isInteractive: true'] : []),
  ]
  return `.glass(${given.join(', ')})`
}

/**
 * A value that the cases of a style change, as a choice that SwiftUI makes as the app runs: the
 * last case that holds, or else what the style is without them.
 */
function chooser(style: ir.Style, site: Site) {
  return <K extends ir.StyleField>(
    field: K,
    write: (value: NonNullable<ir.Style[K]> | undefined) => string,
  ): string => {
    const { value, cases } = ir.changes(style, field)
    return cases.reduce(
      (otherwise, { condition, value }) =>
        `(${expression(condition, site)} ? ${write(value)} : ${otherwise})`,
      write(value ?? undefined),
    )
  }
}

/** A color where Swift has no type to infer it from, as in a choice. */
function qualified(written: string): string {
  return written.startsWith('.') ? `Color${written}` : written
}

function insets(edges: ir.Edges | undefined): string {
  if (!edges) return 'EdgeInsets()'
  const { top, leading, bottom, trailing } = edges
  return `EdgeInsets(top: ${top}, leading: ${leading}, bottom: ${bottom}, trailing: ${trailing})`
}

function text(node: ir.Boxed, site: Site): string[] {
  if (node.kind === 'image') {
    const ink = node.tint ? color(node.tint) : '.tint'
    return ['.resizable()', '.scaledToFit()', `.foregroundStyle(${ink})`]
  }
  const { fontSize, fontWeight, color: ink } = node.style
  const weight = fontWeight && `.${WEIGHTS[fontWeight]}`
  const lines: string[] = []
  const choose = chooser(node.style, site)
  const changes = (field: ir.StyleField) => ir.changes(node.style, field).cases.length > 0
  if (node.style.fontFamily) {
    const file = site.assets?.get(node.style.fontFamily)
    if (!file) refuse(site, 'invalid-font', 'Missing bundled font asset')
    else {
      const size = choose('fontSize', (points) => String(points ?? BODY))
      const weight = choose('fontWeight', (w) => (w ? `Font.Weight.${WEIGHTS[w]}` : 'nil'))
      lines.push(
        `.font(MvBundledFont.font("${escaped(file.path)}", size: ${size}, weight: ${weight}))`,
      )
    }
  } else if (changes('fontSize') || changes('fontWeight')) {
    const size = choose('fontSize', (points) => (points === undefined ? 'nil' : String(points)))
    const weighs = choose('fontWeight', (weight) =>
      weight === undefined ? 'nil' : `Font.Weight.${WEIGHTS[weight]}`,
    )
    if (size !== 'nil')
      lines.push(`.modifier(MvFont(size: ${size}${weighs !== 'nil' ? `, weight: ${weighs}` : ''}))`)
    else if (weighs !== 'nil') lines.push(`.fontWeight(${weighs})`)
  } else if (fontSize !== undefined) {
    lines.push(`.modifier(MvFont(size: ${fontSize}${weight ? `, weight: ${weight}` : ''}))`)
  } else if (weight) {
    lines.push(`.fontWeight(${weight})`)
  }
  if (changes('color')) {
    const plain = ink !== undefined
    const inked = choose('color', (shade) =>
      shade === undefined
        ? 'AnyShapeStyle(.foreground)'
        : plain
          ? qualified(color(shade))
          : `AnyShapeStyle(${qualified(color(shade))})`,
    )
    lines.push(`.foregroundStyle(${inked})`)
  } else if (ink) lines.push(`.foregroundStyle(${color(ink)})`)
  const { letterSpacing, lineSpacing, decoration, textCase } = node.style
  if (letterSpacing)
    lines.push(`.tracking(${Math.round(letterSpacing * (fontSize ?? BODY) * 1000) / 1000})`)
  if (lineSpacing) lines.push(`.lineSpacing(${lineSpacing})`)
  if (decoration) lines.push(`.${decoration}()`)
  if (textCase) lines.push(`.textCase(.${textCase}case)`)
  if (node.kind !== 'text') return lines
  if (!node.wraps) lines.push('.lineLimit(1)')
  else if (node.lines) lines.push(`.lineLimit(${node.lines})`)
  if (node.wraps && node.alignment !== 'start') {
    lines.push(`.multilineTextAlignment(.${node.alignment === 'center' ? 'center' : 'trailing'})`)
  }
  return lines
}

export function padding(edges: ir.Edges | undefined): string[] {
  if (!edges) return []
  const { top, trailing, bottom, leading } = edges
  if (top === bottom && leading === trailing) {
    if (top === leading) return [`.padding(${top})`]
    return [
      ...(leading > 0 ? [`.padding(.horizontal, ${leading})`] : []),
      ...(top > 0 ? [`.padding(.vertical, ${top})`] : []),
    ]
  }
  const sides = Object.entries({ top, leading, bottom, trailing }).filter(
    ([, points]) => points !== 0,
  )
  const [side] = sides
  if (side && sides.length === 1) return [`.padding(.${side[0]}, ${side[1]})`]
  return [
    `.padding(EdgeInsets(top: ${top}, leading: ${leading}, bottom: ${bottom}, trailing: ${trailing}))`,
  ]
}

export function color(given: ir.Color): string {
  return given.dark ? `Color(light: ${shade(given)}, dark: ${shade(given.dark)})` : shade(given)
}

function shade({ red, green, blue, alpha }: ir.Shade): string {
  if (alpha === 0) return '.clear'
  const channels = [red, green, blue]
  const channel = (value: number) => (value % 255 === 0 ? String(value / 255) : `${value} / 255`)
  const opaque = channels.every((value) => value === 255)
    ? '.white'
    : channels.every((value) => value === 0)
      ? '.black'
      : `Color(red: ${channel(red)}, green: ${channel(green)}, blue: ${channel(blue)})`
  return alpha === 1 ? opaque : `${opaque}.opacity(${alpha})`
}
