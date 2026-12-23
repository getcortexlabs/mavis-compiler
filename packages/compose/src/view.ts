import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { http } from './http.js'
import { socket } from './socket.js'
import {
  assigned,
  changeName,
  reject,
  eventName,
  expr,
  name,
  quote,
  statements,
  type Context,
} from './kotlin.js'
import { slotArguments, slotLocals, slotParameter, slotParent } from './slots.js'
import { vector } from './vector.js'

export type Parent = 'box' | 'column' | 'row' | undefined

const TRANSITIONS: Record<ir.Transition, [enter: string, exit: string]> = {
  fade: ['fadeIn()', 'fadeOut()'],
  slide: ['slideInHorizontally { -it } + fadeIn()', 'slideOutHorizontally { it } + fadeOut()'],
  scale: ['scaleIn() + fadeIn()', 'scaleOut() + fadeOut()'],
}

/** Whether views read a value that a condition narrowed, which is unsafe once it no longer holds. */
function unwraps(views: ir.View[]): boolean {
  let found = false
  ir.visitViews(views, {
    expression(e) {
      if (e.kind === 'unwrap') found = true
    },
  })
  return found
}
function control(value: ir.ControlValue, ctx: Context, limit?: number): string {
  if (limit) ctx.helpers.add('limitedText')
  const edit = (action: string) => (limit ? `mvLimitedText(${limit}, ${action})` : action)
  if (value.kind !== 'binding')
    return `${expr(value, ctx)}, ${edit(`{ ${assigned(value, 'it', ctx)} }`)}`
  const body = new ir.Writer()
  body.indent(() => statements(value.body, body, ctx, 'mvEdit'))
  return `${expr(value.value, ctx)}, ${edit(`mvEdit@{ ${name(value.parameter)} ->\n${body.toString()}}`)}`
}
const horizontal = { start: 'Start', center: 'CenterHorizontally', end: 'End' }
const vertical = { start: 'Top', center: 'CenterVertically', end: 'Bottom' }

export function color(c: ir.Color): string {
  return c.dark ? `(if (isSystemInDarkTheme()) ${shade(c.dark)} else ${shade(c)})` : shade(c)
}

function paint(value: ir.Background): string {
  if (!('stops' in value)) return color(value)
  const reverse = value.direction === 'left' || value.direction === 'top'
  const axis = value.direction === 'top' || value.direction === 'bottom' ? 'vertical' : 'horizontal'
  const stops = value.stops.map(
    ({ color: ink, location }) => `${reverse ? 1 - location : location}f to ${color(ink)}`,
  )
  if (reverse) stops.reverse()
  return `androidx.compose.ui.graphics.Brush.${axis}Gradient(${stops.join(', ')})`
}

function shade(c: ir.Shade): string {
  const hex = [Math.round(c.alpha * 255), c.red, c.green, c.blue]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return `Color(0x${hex.toUpperCase()})`
}
const dp = (n: number) => `${n}.dp`
const pad = (e: ir.Edges) =>
  `.padding(start = ${dp(e.leading)}, top = ${dp(e.top)}, end = ${dp(e.trailing)}, bottom = ${dp(e.bottom)})`

/** Weight and alignment belong to the parent's scope, including at a child component call. */
function inParent(s: ir.Style, parent: Parent): string {
  if (parent === 'row')
    return (
      (s.width === 'fill' && !s.measured?.width ? '.weight(1f)' : '') +
      (s.vertical ? `.align(Alignment.${vertical[s.vertical]})` : '')
    )
  if (parent === 'column')
    return (
      (s.height === 'fill' && !s.measured?.height ? '.weight(1f)' : '') +
      (s.horizontal ? `.align(Alignment.${horizontal[s.horizontal]})` : '')
    )
  if (parent === 'box' && (s.vertical || s.horizontal)) {
    const y = { start: 'Top', center: 'Center', end: 'Bottom' }[s.vertical ?? 'center']
    const x = { start: 'Start', center: 'Center', end: 'End' }[s.horizontal ?? 'center']
    const alignment = y === 'Center' && x === 'Center' ? 'Center' : `${y}${x}`
    return `.align(Alignment.${alignment})`
  }
  return ''
}

/**
 * A value that does not change, made once for the file rather than on every composition, as
 * Compose's guidance on allocations in composition has it.
 */
function constant(ctx: Context, kind: string, code: string): string {
  const made = ctx.constants
  if (!made || code.includes('isSystemInDarkTheme()')) return code
  let named = made.get(code)
  if (!named) {
    named = `mv${kind}${[...made.values()].filter((n) => n.startsWith(`mv${kind}`)).length}`
    made.set(code, named)
  }
  return named
}

/** What holds views, which may fill it in turn. */
const HOLDERS: ReadonlySet<ir.View['kind']> = new Set(['stack', 'layers', 'scroll', 'pressable'])

/**
 * Whether a view looks different stretched across a row than standing in its middle, where the
 * row puts it anyway: a container, or what has something drawn behind it, as SwiftUI has it.
 */
function shows(node: ir.View): boolean {
  if (HOLDERS.has(node.kind)) return true
  return 'style' in node && ir.paintsBehind(node.style)
}

/**
 * A value that the cases of a style change, as a choice made as the app runs: the last case that
 * holds, or else what the style is without them. Undefined when no case changes it.
 */
function chosen<K extends ir.StyleField>(
  s: ir.Style,
  field: K,
  ctx: Context,
  write: (value: NonNullable<ir.Style[K]> | undefined) => string,
): string | undefined {
  const { value, cases } = ir.changes(s, field)
  if (cases.length === 0) return undefined
  return cases.reduce(
    (otherwise, c) => `(if (${expr(c.condition, ctx)}) ${write(c.value)} else ${otherwise})`,
    write(value ?? undefined),
  )
}

const padded = (e: ir.Edges | undefined) =>
  e
    ? `PaddingValues(start = ${dp(e.leading)}, top = ${dp(e.top)}, end = ${dp(e.trailing)}, bottom = ${dp(e.bottom)})`
    : 'PaddingValues(0.dp)'

function modifier(
  s: ir.Style,
  parent: Parent,
  base: string,
  ctx: Context,
  stretches = true,
  horizontalScroll = false,
  clips?: boolean,
): string {
  let m = base + inParent(s, parent)
  const topInset = (edge: ir.Edges | undefined) =>
    s.measured?.marginTop ? 0 : Math.max(0, edge?.top ?? 0)
  const margin = chosen(s, 'margin', ctx, (e) => padded(e && { ...e, top: topInset(e) }))
  if (margin) m += `.padding(${margin})`
  else if (s.margin)
    m += pad({ ...s.margin, top: s.measured?.marginTop ? 0 : Math.max(0, s.margin.top) })
  const negative =
    ir.changes(s, 'margin').cases.some((c) => (c.value?.top ?? 0) < 0) || (s.margin?.top ?? 0) < 0
  if (s.measured?.marginTop || negative) {
    const value = s.measured?.marginTop
      ? `(${expr(s.measured.marginTop, ctx)}).dp`
      : (chosen(s, 'margin', ctx, (e) => dp(Math.min(0, e?.top ?? 0))) ?? dp(s.margin!.top))
    m += `.layout { measurable, constraints -> val inset = (${value}).roundToPx(); val child = measurable.measure(constraints); layout(child.width, (child.height + inset).coerceIn(constraints.minHeight, constraints.maxHeight)) { child.placeRelative(0, inset) } }`
  }
  if (s.maxWidth !== undefined) m += `.mvMaxWidth(${s.maxWidth}f)`
  for (const axis of ['width', 'height'] as const) {
    const dynamic = s.measured?.[axis]
    const extent = s[axis]
    const fixed = chosen(s, axis, ctx, (v) => dp(typeof v === 'number' ? v : 0))
    if (dynamic) {
      const value = expr(dynamic, ctx)
      const fallback = extent === 'fill' ? 'Modifier.fillMaxWidth()' : 'Modifier'
      if (horizontalScroll && axis === 'height')
        m += `.heightIn(min = (${value}).dp.coerceAtLeast(0.dp))`
      else
        m +=
          dynamic.type.kind === 'optional'
            ? `.then((${value})?.let { Modifier.${axis}(it.dp.coerceAtLeast(0.dp)) } ?: ${fallback})`
            : `.${axis}((${value}).dp.coerceAtLeast(0.dp))`
    } else if (typeof extent === 'number') m += `.${axis}(${fixed ?? dp(extent)})`
    else if (extent === 'fill')
      m += axis === 'width' ? '.fillMaxWidth()' : stretches ? '.fillMaxHeight()' : ''
  }
  if (s.scaleX !== undefined || s.scaleY !== undefined)
    m += `.scale(${s.scaleX ?? 1}f, ${s.scaleY ?? 1}f)`
  const opacity = chosen(s, 'opacity', ctx, (o) => `${o ?? 1}f`)
  if (opacity) m += `.alpha(${opacity})`
  else if (s.opacity !== undefined) m += `.alpha(${s.opacity}f)`
  if (s.pose) {
    ctx.helpers.add('motion')
    const parts = (['opacity', 'x', 'y', 'scaleX', 'scaleY', 'rotation'] as const).flatMap(
      (part) => {
        const value = s.pose![part]
        if (!value) return []
        const written = expr(value, ctx)
        const isWhole = ir.present(value.type).kind === 'integer'
        return [`${part} = ${isWhole ? `(${written}).toDouble()` : written}`]
      },
    )
    m += `.mvPose { MvPose(${parts.join(', ')}) }`
  }
  const corners = chosen(s, 'cornerRadius', ctx, (r) => dp(r ?? 0))
  const shape = s.corners
    ? `RoundedCornerShape(${s.corners.map(dp).join(', ')})`
    : s.glass
      ? s.glass.cornerRadius === undefined
        ? 'CircleShape'
        : constant(ctx, 'Shape', `RoundedCornerShape(${dp(s.glass.cornerRadius)})`)
      : corners
        ? `RoundedCornerShape(${corners})`
        : s.cornerRadius !== undefined
          ? constant(ctx, 'Shape', `RoundedCornerShape(${dp(s.cornerRadius)})`)
          : 'androidx.compose.ui.graphics.RectangleShape'
  m += shadowed(s, ctx, shape)
  if (s.glass) {
    const surface = s.glass.tint
      ? color(s.glass.tint)
      : s.glass.variant === 'clear'
        ? 'MvGlass.copy(alpha = 0.66f)'
        : 'MvGlass.copy(alpha = 0.90f)'
    m +=
      clips === false
        ? `.background(${surface}, ${shape})`
        : `.clip(${shape}).background(${surface})`
  } else {
    const rounded = s.corners || corners || s.cornerRadius !== undefined
    const within = clips === false && rounded ? `, ${shape}` : ''
    if (clips ?? rounded) m += `.clip(${shape})`
    const mixed = [s.background, ...ir.changes(s, 'background').cases.map((c) => c.value)].some(
      (value) => value && 'stops' in value,
    )
    const behind = chosen(s, 'background', ctx, (c) => {
      if (c && 'stops' in c) return paint(c)
      const ink = c ? color(c) : 'Color.Transparent'
      return mixed ? `androidx.compose.ui.graphics.SolidColor(${ink})` : ink
    })
    if (behind) m += `.background(${behind}${within})`
    else if (s.background) m += `.background(${paint(s.background)}${within})`
  }
  m += edged(s, ctx, shape)
  if (s.minWidth || s.minHeight)
    m += `.defaultMinSize(${[
      ...(s.minWidth ? [`minWidth = ${dp(s.minWidth)}`] : []),
      ...(s.minHeight ? [`minHeight = ${dp(s.minHeight)}`] : []),
    ].join(', ')})`
  const padding = chosen(s, 'padding', ctx, padded)
  if (padding) m += `.padding(${padding})`
  else if (s.padding) m += pad(s.measured?.paddingBottom ? { ...s.padding, bottom: 0 } : s.padding)
  if (s.measured?.paddingBottom)
    m += `.padding(bottom = (${expr(s.measured.paddingBottom, ctx)}).dp.coerceAtLeast(0.dp))`
  return m
}

const EDGES = ['top', 'trailing', 'bottom', 'leading'] as const

/** The one value that every case writes, where they all write the same. */
function alike(written: string[]): string | undefined {
  return written.every((each) => each === written[0]) ? written[0] : undefined
}

/** A text in capitals or in small letters, where its style asks for them. */
function cased(text: string, { textCase }: ir.Style): string {
  return textCase ? `(${text}).${textCase === 'upper' ? 'uppercase' : 'lowercase'}()` : text
}

/** The one line on every side of a border, where its sides are all alike. */
function around(border: ir.Border): ir.Line | undefined {
  const [first, ...others] = EDGES.map((edge) => border[edge])
  const same = (line: ir.Line | undefined) =>
    line?.width === first?.width && JSON.stringify(line?.color) === JSON.stringify(first?.color)
  return first && others.every(same) ? first : undefined
}

/**
 * The lines along the edges: the same line on every side follows the corners, and a side of its
 * own is a line along that edge, over the background.
 */
function edged(s: ir.Style, ctx: Context, shape: string): string {
  const variants = [s.border, ...ir.changes(s, 'border').cases.map(({ value }) => value)]
  const bare = (border: ir.Border | undefined) => !border || EDGES.every((edge) => !border[edge])
  if (variants.every(bare)) return ''
  const pick = (write: (border: ir.Border | undefined) => string) =>
    alike(variants.map(write)) ?? chosen(s, 'border', ctx, write) ?? write(s.border)
  const ink = (line: ir.Line | undefined) => (line ? color(line.color) : 'Color.Transparent')
  if (variants.every((border) => bare(border) || around(border!))) {
    const line = (border: ir.Border | undefined) => (border ? around(border) : undefined)
    return `.border(${pick((border) => dp(line(border)?.width ?? 0))}, ${pick((border) => ink(line(border)))}, ${shape})`
  }
  const sides = { top: 'top', trailing: 'end', bottom: 'bottom', leading: 'start' } as const
  const given = EDGES.flatMap((edge) => [
    `${sides[edge]} = ${pick((border) => dp(border?.[edge]?.width ?? 0))}`,
    `${sides[edge]}Color = ${pick((border) => ink(border?.[edge]))}`,
  ])
  return `.mvEdges(${given.join(', ')})`
}

/** A shadow as CSS writes one, its offsets, its blur and its color, outside the view's shape. */
function shadowed(s: ir.Style, ctx: Context, shape: string): string {
  if (!s.shadow && ir.changes(s, 'shadow').cases.length === 0) return ''
  const variants = [s.shadow, ...ir.changes(s, 'shadow').cases.map(({ value }) => value)]
  const of = (write: (shadow: ir.Shadow) => string, none: string) => {
    const each = (shadow: ir.Shadow | undefined) => (shadow ? write(shadow) : none)
    return alike(variants.map(each)) ?? chosen(s, 'shadow', ctx, each) ?? each(s.shadow)
  }
  const x = of(({ x }) => `${x}f`, '0f')
  const y = of(({ y }) => `${y}f`, '0f')
  const blur = of(({ blur }) => `${blur}f`, '0f')
  const shade = of(({ color: given }) => color(given), 'Color.Transparent')
  return `.mvShadow(${x}, ${y}, ${blur}, ${shade}, ${shape})`
}

/**
 * What TalkBack reads of a view, where it is told more than the view says of itself. A Pressable
 * takes its label, and a Pressable and a Button their hint, as what pressing them does.
 */
function described(node: ir.Boxed, read: (value: ir.Expression) => string): string {
  const { access } = node
  if (!access) return ''
  const pressed = node.kind === 'pressable' || node.kind === 'button'
  const { label, hint, role, hidden, combined, live } = access
  const given = [
    ...(label && node.kind !== 'pressable' ? [`label = ${read(label)}`] : []),
    ...(hint && !pressed ? [`hint = ${read(hint)}`] : []),
    ...(role ? [`role = ${quote(role)}`] : []),
    ...(combined ? ['merge = true'] : []),
    ...(live ? ['live = true'] : []),
  ]
  const id = access.identifier ? `.testTag(${quote(access.identifier)})` : ''
  const told =
    id +
    (access.navigationFocus ? '.mvNavigationFocus()' : '') +
    (access.selected ? `.semantics { this.selected = ${read(access.selected)} }` : '') +
    (given.length ? `.mvAccess(${given.join(', ')})` : '')
  if (!hidden) return told
  if (hidden.kind === 'literal') return hidden.value === true ? '.mvAccess(hidden = true)' : told
  return `${told}.mvAccess(hidden = ${read(hidden)})`
}

/** Whether the text of a view, or of what it holds, has a color or a font of its own. */
function inks(s: ir.Style): boolean {
  return (
    s.color !== undefined ||
    s.fontFamily !== undefined ||
    s.fontSize !== undefined ||
    s.fontWeight !== undefined ||
    s.letterSpacing !== undefined ||
    s.lineSpacing !== undefined ||
    s.decoration !== undefined ||
    (s.when ?? []).some(
      ({ style }) =>
        style.color !== undefined || style.fontSize !== undefined || style.fontWeight !== undefined,
    )
  )
}
function textStyle(s: ir.Style, ctx: Context, alignment?: ir.Placement): string {
  const props: string[] = []
  const ink = chosen(s, 'color', ctx, (c) => (c ? color(c) : 'Color.Unspecified'))
  const size = chosen(s, 'fontSize', ctx, (points) =>
    points === undefined ? 'TextUnit.Unspecified' : `${points}.sp`,
  )
  const weight = chosen(s, 'fontWeight', ctx, (w) => (w ? `FontWeight(${w})` : 'null'))
  if (s.fontFamily) {
    const file = ctx.assets?.get(s.fontFamily)
    if (!file) reject(ctx, 'invalid-font', 'Missing bundled font asset')
    else props.push(`fontFamily = mvBundledFont(${quote(file.path)})`)
  }
  if (ink) props.push(`color = ${ink}`)
  else if (s.color) props.push(`color = ${color(s.color)}`)
  if (size) props.push(`fontSize = ${size}`)
  else if (s.fontSize !== undefined) props.push(`fontSize = ${s.fontSize}.sp`)
  if (weight) props.push(`fontWeight = ${weight}`)
  else if (s.fontWeight) props.push(`fontWeight = FontWeight(${s.fontWeight})`)
  if (s.letterSpacing) props.push(`letterSpacing = ${s.letterSpacing}.em`)
  const line =
    s.lineSpacing === undefined
      ? undefined
      : size || s.fontSize === undefined
        ? `mvLineHeight(${size ?? 'TextUnit.Unspecified'}, ${s.lineSpacing}f)`
        : `${Math.round((s.fontSize * 1.2 + s.lineSpacing) * 100) / 100}.sp`
  if (line) props.push(`lineHeight = ${line}`)
  if (s.decoration)
    props.push(
      `textDecoration = TextDecoration.${s.decoration === 'underline' ? 'Underline' : 'LineThrough'}`,
    )
  if (alignment)
    props.push(
      `textAlign = TextAlign.${{ start: 'Start', center: 'Center', end: 'End' }[alignment]}`,
    )
  if (!props.length) return 'MvTextStyle.current'
  const made = `TextStyle(${props.join(', ')})`
  const runs = s.fontFamily || ink || size || weight || line?.startsWith('mvLineHeight')
  return `MvTextStyle.current.merge(${runs ? made : constant(ctx, 'TextStyle', made)})`
}

interface Scope extends Context {
  components: Map<string, ir.Component>
}
/**
 * Whether views laid out in a layout use its scope: a weight or an alignment of their own there.
 * What a slot is given runs in that scope when any of it does.
 */
export function scoped(views: ir.View[], parent: Parent, components: Scope['components']): boolean {
  return views.some((child): boolean => {
    if ('style' in child) return inParent(child.style, parent) !== ''
    if (child.kind === 'when') return scoped([...child.then, ...child.else], parent, components)
    if (child.kind === 'each') return scoped(child.children, parent, components)
    if (child.kind === 'instance') {
      const root = components.get(child.component)?.view
      return !!root && 'style' in root && inParent(root.style, parent) !== ''
    }
    return false
  })
}

const SPREADS = { between: 'SpaceBetween', around: 'SpaceAround', evenly: 'SpaceEvenly' } as const

/** Where the children of a stack stand along it, and how far apart. */
function arrangement({ axis, spacing, distribution }: ir.Stack): string {
  if (distribution === undefined) return `Arrangement.spacedBy(${dp(spacing)})`
  if (distribution !== 'center' && distribution !== 'end')
    return `Arrangement.${SPREADS[distribution]}`
  const stands = {
    vertical: { center: 'CenterVertically', end: 'Bottom' },
    horizontal: { center: 'CenterHorizontally', end: 'End' },
  }[axis][distribution]
  return `Arrangement.spacedBy(${dp(spacing)}, Alignment.${stands})`
}

/** A wrapping container constrains filling children to the space its content actually needs. */
function intrinsic(node: ir.Stack | ir.Layers, ctx: Scope): string {
  const { components } = ctx
  const row = node.kind === 'stack' && node.axis === 'horizontal'
  const fills = (child: ir.View, extent: 'width' | 'height', placed = true): boolean => {
    const across = placed && row && extent === 'height'
    if ('style' in child) return child.style[extent] === 'fill' && (!across || shows(child))
    if (child.kind === 'when')
      return [...child.then, ...child.else].some((v) => fills(v, extent, placed))
    if (child.kind === 'each') return child.children.some((v) => fills(v, extent, placed))
    if (child.kind === 'instance') {
      const shown = components.get(child.component)
      return !!shown && fills(shown.view, extent, false)
    }
    return false
  }
  const wrap = (extent: 'width' | 'height') => {
    if (node.style[extent] !== undefined || node.style.measured?.[extent]) return false
    const test = (views: ir.View[]) => views.some((c) => fills(c, extent))
    const answers = ir.viewAnswers(components, ctx.component.name, node.children, test)
    if (answers.size > 1)
      reject(
        ctx,
        'unsupported-slot',
        `This is only as ${extent === 'width' ? 'wide' : 'tall'} as what it holds, and only some of what its slots are given fills it, which is not supported yet`,
      )
    return answers.has(true)
  }
  let size = ''
  if ((node.kind === 'layers' || node.axis === 'horizontal') && wrap('height'))
    size += '.height(IntrinsicSize.Min)'
  if ((node.kind === 'layers' || node.axis === 'vertical') && wrap('width'))
    size += '.width(IntrinsicSize.Max)'
  return size
}
interface BackAction {
  name: string
  optional?: boolean
}

/** How far from the sides of its stack a view stands, as what lays it there is told. */
function pinned(pin: ir.Pin, ctx: Context): string {
  const inset = ({ share, points, measured }: ir.Inset): string => {
    const lengths = [
      ...(measured ? [`(${expr(measured, ctx)}).dp`] : []),
      ...(points !== undefined && (points !== 0 || !measured) ? [`(${points}).dp`] : []),
    ]
    return `MvInset(${[
      ...(lengths.length > 0 ? [`points = ${lengths.join(' + ')}`] : []),
      ...(share ? [`share = ${share}f`] : []),
    ].join(', ')})`
  }
  const sides = { top: 'top', bottom: 'bottom', leading: 'start', trailing: 'end' } as const
  const stands = { center: '0.5f', end: '1f' }
  return [
    ...(Object.keys(sides) as (keyof typeof sides)[]).flatMap((side) =>
      pin[side] ? [`${sides[side]} = ${inset(pin[side])}`] : [],
    ),
    ...(pin.horizontal ? [`horizontal = ${stands[pin.horizontal]}`] : []),
    ...(pin.vertical ? [`vertical = ${stands[pin.vertical]}`] : []),
  ].join(', ')
}

export function view(
  node: ir.View,
  out: ir.Writer,
  scope: Scope,
  parent?: Parent,
  base = 'Modifier',
  back?: BackAction,
): void {
  if ('style' in node && node.style.pin) {
    const { pin, ...style } = node.style
    const covers = style.background || style.glass ? ', covers = true' : ''
    out.block(`MvPinned(MvPin(${pinned(pin, { ...scope, span: node.span })})${covers}) {`, () =>
      view({ ...node, style } as ir.View, out, scope, 'box', base, back),
    )
    return
  }
  const ctx = { ...scope, span: node.span }
  const read = (e: ir.Expression) => expr(e, ctx)
  const children = (list: ir.View[], inside: Parent, backAction?: BackAction) =>
    list.forEach((child) => view(child, out, ctx, inside, 'Modifier', backAction))
  /** What a list runs when its last row is composed, which is once for each length it has. */
  const reached = (list: ir.NativeList, rows: string) => {
    if (!list.endReached) return
    out.block(
      `if (__mvIndex == ${rows}.lastIndex) androidx.compose.runtime.LaunchedEffect(${rows}.size) {`,
      () => statements(list.endReached!, out, ctx, 'LaunchedEffect'),
    )
  }
  /**
   * The views of a branch that comes and goes animated, laid out as they would be without it. The
   * views of a branch that is leaving are drawn until it has left, so what was narrowed for them is
   * checked again.
   */
  const shown = (list: ir.View[], guard: ir.Expression | undefined) => {
    const draw = () => {
      if (list.length > 1 && (parent === 'row' || parent === 'column'))
        out.block(`${parent === 'row' ? 'Row' : 'Column'} {`, () => children(list, parent, back))
      else children(list, parent, back)
    }
    if (guard && unwraps(list)) out.block(`if (${read(guard)}) {`, draw)
    else draw()
  }
  /** `<Transition>` around a condition: AnimatedVisibility, or AnimatedContent with an else. */
  const animated = (node: ir.When, transition: ir.Transition) => {
    const [enter, exit] = TRANSITIONS[transition]
    if (!node.else.length) {
      const axis = parent === 'row' ? 'Horizontally' : parent === 'column' ? 'Vertically' : ''
      const [appear, leave] = axis
        ? [`${enter} + expand${axis}()`, `${exit} + shrink${axis}()`]
        : [enter, exit]
      out.block(
        `AnimatedVisibility(visible = ${read(node.condition)}, enter = ${appear}, exit = ${leave}) {`,
        () => shown(node.then, node.condition),
      )
      return
    }
    const branches: { condition?: ir.Expression; views: ir.View[] }[] = []
    for (let branch: ir.When | undefined = node; branch;) {
      branches.push({ condition: branch.condition, views: branch.then })
      const only: ir.View | undefined = branch.else[0]
      const next: ir.When | undefined =
        only?.kind === 'when' && branch.else.length === 1 ? only : undefined
      if (!next) branches.push({ views: branch.else })
      branch = next
    }
    out.line('AnimatedContent(')
    out.indent(() => {
      out.line('targetState = when {')
      out.indent(() =>
        branches.forEach(({ condition }, index) =>
          out.line(`${condition ? read(condition) : 'else'} -> ${index}`),
        ),
      )
      out.line('},')
      out.line(`transitionSpec = { (${enter}) togetherWith (${exit}) },`)
      out.line('label = "when",')
    })
    out.block(') { __mvShown ->', () =>
      out.block('when (__mvShown) {', () =>
        branches.forEach(({ condition, views }, index) =>
          out.block(`${condition ? index : 'else'} -> {`, () => shown(views, condition)),
        ),
      ),
    )
  }
  /** A native composable takes a modifier, as a composable should, after what it is given. */
  const nativeView = (node: ir.Instance, native: ir.NativeView, modifier: string) => {
    out.line(`${name(native.name)}(`)
    out.indent(() => {
      for (const prop of native.props) {
        const given = node.props.find((argument) => argument.name === prop.name)
        if (given) out.line(`${name(prop.name)} = ${read(given.value)},`)
      }
      for (const event of native.events) {
        const handler = node.handlers.find((candidate) => candidate.event === event.name)
        if (!handler) continue
        const args = event.parameters.map((_, i) =>
          handler.parameters[i] ? name(handler.parameters[i]!) : '_',
        )
        out.line(
          `${name(eventName(event.name))} = mvHandler@{${args.length ? ' ' + args.join(', ') + ' ->' : ''}`,
        )
        out.indent(() => statements(handler.body, out, ctx, 'mvHandler'))
        out.line('},')
      }
      for (const slot of native.slots ?? []) {
        const filled = node.slots?.find((given) => given.slot === slot.name)
        if (!filled?.children.length) {
          out.line(`${slotParameter(slot.name)} = {},`)
          continue
        }
        out.line(`${slotParameter(slot.name)} = {`)
        out.indent(() => children(filled.children, undefined))
        out.line('},')
      }
      out.line(`modifier = ${modifier},`)
    })
    out.line(')')
  }
  if ('style' in node && node.style.fixedText) {
    const style = { ...node.style, fixedText: undefined }
    out.block('MvFixedText {', () =>
      view({ ...node, style } as ir.View, out, scope, parent, base, back),
    )
    return
  }
  const natural = node.kind === 'stack' || node.kind === 'layers' ? intrinsic(node, ctx) : ''
  const m =
    'style' in node
      ? modifier(
          node.style,
          parent,
          base,
          ctx,
          parent !== 'row' || shows(node),
          node.kind === 'scroll' && node.axis === 'horizontal',
          node.kind === 'stack' && (node.under || node.over) ? node.clips === true : undefined,
        ) +
        natural +
        described(node, read)
      : base
  switch (node.kind) {
    case 'progress':
      out.line(`MvProgress(${read(node.label)}, ${m})`)
      break
    case 'form':
    case 'section': {
      const open =
        node.kind === 'form' ? `MvForm(${m}) {` : `MvSection(${read(node.title)}, ${m}) {`
      out.block(open, () => children(node.children, 'column'))
      break
    }
    case 'tabs': {
      const tabs = node.items.map((t) => {
        const extra: string[] = []
        if (t.badge) extra.push(`badge = mvTabBadge(${read(t.badge)})`)
        if (t.androidIcon) extra.push(`drawable = ${quote(t.androidIcon.slice(6))}`)
        const patterns = node.routed?.visibility
          .map(({ pattern, hidden }) => `${quote(pattern)} to ${hidden}`)
          .join(', ')
        const path = t.content.kind === 'navigation' && t.content.destination?.path
        if (patterns && path)
          extra.push(
            `hidden = listOf(${patterns}).firstOrNull { routeMatches(${read(ir.controlRead(path))}.lastOrNull() ?: ${quote(t.initial ?? '/')}, it.first) }?.second ?: false`,
          )
        return `MvTab(${[quote(t.id), read(t.title), t.icon ? quote(t.icon) : 'null', ...extra].join(', ')})`
      })
      let selection = node.selection ? control(node.selection, ctx) : 'null, null'
      let appearance = ''
      if (node.indexed || node.routed) {
        const initial = node.indexed?.initial ?? 0
        const bar = (node.indexed ?? node.routed!).bar
        if (node.indexed && node.selection && node.selection.kind !== 'binding') {
          const integer = node.selection.type.kind === 'integer'
          const toNumber = integer ? 'it.toLong()' : 'it.toDouble()'
          // Match only whole indices. Truncating a fraction would select an unrelated tab.
          const id =
            read(node.selection) + (integer ? '.toString()' : '.toString().removeSuffix(".0")')
          selection = `${id}, { ${assigned(node.selection, toNumber, ctx)} }`
        }
        const args = [
          `initial = ${initial}`,
          ...(node.routed ? [`rail = ${node.routed.rail}.dp`] : []),
          ...(bar.selectedTabTextColor ? [`selected = ${color(bar.selectedTabTextColor)}`] : []),
          ...(bar.tabTextColor ? [`normal = ${color(bar.tabTextColor)}`] : []),
          ...(bar.tabBackgroundColor ? [`background = ${color(bar.tabBackgroundColor)}`] : []),
          ...(bar.tabTextFontSize !== undefined ? [`size = ${bar.tabTextFontSize}.sp`] : []),
        ]
        appearance = `, MvTabBar(${args.join(', ')})`
      }
      out.block(
        `MvTabs(listOf(${tabs.join(', ')}), ${selection}, ${base}${appearance}) { __mvTab ->`,
        () => {
          out.block('when (__mvTab) {', () => {
            for (const tab of node.items)
              out.block(`${quote(tab.id)} -> {`, () => view(tab.content, out, ctx))
            out.line('else -> Unit')
          })
        },
      )
      if (node.intentAlert) {
        out.block('RouterStore.mvMessage?.let { message ->', () => {
          out.line(
            `androidx.compose.material3.AlertDialog(onDismissRequest = { RouterStore.mvDismiss() }, title = { androidx.compose.material3.Text(${quote(node.intentAlert!.title)}) }, text = { androidx.compose.material3.Text(message) }, confirmButton = { androidx.compose.material3.TextButton(onClick = { RouterStore.mvDismiss() }) { androidx.compose.material3.Text(${quote(node.intentAlert!.ok)}) } })`,
          )
        })
      }
      break
    }
    case 'picture': {
      const asset =
        node.source.kind === 'asset'
          ? (ctx.assets?.get(node.source) ?? ctx.assets?.get(node))
          : undefined
      if (
        (node.source.kind === 'asset' && !asset) ||
        (node.source.kind === 'assets' && node.source.choices.some((c) => !ctx.assets?.has(c)))
      )
        reject(ctx, 'invalid-image', 'The bundled image was not resolved')
      const src =
        node.source.kind === 'asset'
          ? quote(asset?.path ?? '')
          : node.source.kind === 'assets'
            ? `when (${read(node.source.value)}) { ${node.source.choices.map((c) => `${quote(c.path)} -> ${quote(ctx.assets?.get(c)?.path ?? '')}`).join('; ')}; else -> "" }`
            : read(node.source.value)
      out.line(
        `MvPicture(${src}, ${node.source.kind !== 'uri'}, ${read(node.alt)}, ${node.fit === 'cover'}, ${m}${node.transitionTag ? `.mvSharedImage(${read(node.transitionTag)}, ${node.zoomRoute ? read(node.zoomRoute) : 'null'})` : ''})`,
      )
      break
    }
    case 'datePicker':
      out.line(
        `${node.time ? 'MvTimePicker' : 'MvDatePicker'}(${control(node.value, ctx)}, ${read(node.label)}, ${m})`,
      )
      break
    case 'slider': {
      const number = (value: ir.Expression) => `(${read(value)}).toDouble()`
      out.line(
        `MvSlider(${control(node.value, ctx)}, ${number(node.min)}, ${number(node.max)}, ${node.step ? number(node.step) : '0.0'}, ${m})`,
      )
      break
    }
    case 'menu': {
      const { names, parameter, body } = node.actions
      out.line(`MvMenu(${read(node.label)}, ${read(names)}, mvAction@{ ${name(parameter)} ->`)
      out.indent(() => statements(body, out, ctx, 'mvAction'))
      out.line(`}, ${m})`)
      break
    }
    case 'web':
      out.line(`MvWebView(${read(node.source)}, ${m})`)
      break
    case 'video':
      out.line(`MvVideo(${read(node.source)}, ${m})`)
      break
    case 'map': {
      const number = (value: ir.Expression) => `(${read(value)}).toDouble()`
      out.line(
        `MvMapView(${number(node.latitude)}, ${number(node.longitude)}, ${node.zoom ? number(node.zoom) : '14.0'}, ${node.title ? read(node.title) : 'null'}, ${m})`,
      )
      break
    }
    case 'navigation': {
      const route = node.destination
      if (!route) view(node.root, out, ctx, parent, base)
      else {
        const stored = read(ir.controlRead(route.path))
        if (node.routeModals) {
          const routes = node.routeModals.map(
            ({ pattern, modal }) =>
              `${quote(pattern)} to ${modal ? quote(modal.sheet ? 'sheet' : 'dialog') : 'null'}`,
          )
          out.block(
            `MvRouteHost(${stored}, { ${stored} = it }, ${base}, listOf(${routes.join(', ')})) { ${name(route.item)}, __mvRouteBack, ${node.routeFrame || node.formFrame ? '__mvDepth' : '_'} ->`,
            () => {
              if (node.formFrame)
                for (const field of node.formFrame.fields)
                  out.line(
                    `val ${name(field)} = RouterStore.${name(field)}.read(${quote(node.formFrame.name)}, __mvDepth)`,
                  )
              if (node.routeFrame)
                out.line(
                  `val mvPageKey = MvSavedStacks.key(${quote(node.routeFrame)}, __mvDepth, ${name(route.item)})`,
                )
              view(route.screen, out, ctx, undefined, 'Modifier', {
                name: '__mvRouteBack',
                optional: true,
              })
            },
          )
          break
        }
        const path = node.includesRoot
          ? `${stored}.drop(1), { ${stored} = ${stored}.take(1) + it }`
          : control(route.path, ctx)
        out.line(`MvNavigation(${path}, ${base}, root = {`)
        out.indent(() => {
          if (!node.includesRoot) return view(node.root, out, ctx)
          const entry = name(route.item)
          out.line(`val ${entry} = ${stored}.first()`)
          out.block(`key(${entry}) {`, () => view(route.screen, out, ctx))
        })
        const backName = route.item === '__mvBack' ? '__mvGoBack' : '__mvBack'
        out.block(`}) { ${name(route.item)}, ${backName} ->`, () =>
          view(route.screen, out, ctx, undefined, 'Modifier', { name: backName }),
        )
      }
      break
    }
    case 'screen': {
      for (const r of node.requests ?? []) http(r, out, ctx)
      for (const s of node.sockets ?? []) socket(s, out, ctx)
      const background = node.background ? paint(node.background) : 'MvBackground'
      out.block(`Column(${base}.fillMaxSize().background(${background})) {`, () => {
        const bar = node.bar
        if (bar || (back && !node.backButtonHidden)) {
          out.block(
            'Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {',
            () => {
              if (back && !node.backButtonHidden)
                out.line(
                  back.optional
                    ? `${back.name}?.let { MvAction("Back", null, it) }`
                    : `MvAction("Back", null, ${back.name})`,
                )
              if (!bar) return
              barItems(bar.items, 'leading', out, ctx)
              if (!bar.isLarge)
                out.line(
                  `BasicText(${read(bar.title)}, Modifier.weight(1f), style = MvTextStyle.current.copy(fontSize = 20.sp, fontWeight = FontWeight.SemiBold))`,
                )
              else out.line('Spacer(Modifier.weight(1f))')
              barItems(bar.items, 'trailing', out, ctx)
            },
          )
          if (bar?.isLarge)
            out.line(
              `BasicText(${read(bar.title)}, Modifier.padding(16.dp), style = MvTextStyle.current.copy(fontSize = 30.sp, fontWeight = FontWeight.Bold))`,
            )
        }
        if (node.search)
          out.line(`MvSearch(${control(node.search.text, ctx)}, ${read(node.search.hint)})`)
        const content = () =>
          out.block('Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {', () =>
            view(node.content, out, ctx, 'box'),
          )
        if (node.requests?.some((r) => r.refreshable))
          out.block('MvRefresh(__mvRefresh) {', content)
        else content()
      })
      for (const modal of node.presentations ?? []) {
        const open = control(modal.open, ctx)
        if (modal.kind === 'sheet')
          out.block(`MvSheet(${open}) {`, () => view(modal.content, out, ctx))
        else
          out.block(
            `MvAlert(${open}, ${read(modal.title)}, ${read(modal.message)}, ${read(modal.confirmText)}, ${read(modal.cancelText)}) mvConfirm@{`,
            () => statements(modal.confirm, out, ctx, 'mvConfirm'),
          )
      }
      break
    }
    case 'list': {
      const rows = node.rows
      const item = name(rows.item)
      if (node.initialAnchor || node.followEnd || node.scrollTo) {
        const key = rows.key!
        let target = node.scrollTo ? read(node.scrollTo) : 'null'
        if (node.scrollTo && node.scrollTo.type.kind !== key.type.kind) {
          target =
            key.type.kind === 'integer'
              ? `(${target}).let { if (it.isFinite() && it.toLong().toDouble() == it) it.toLong() else null }`
              : `(${target}).toDouble()`
        }
        const index = rows.index || node.endReached ? '__mvIndex' : '_'
        out.block(
          `MvAnchoredList(${read(rows.items)}, { ${item} -> ${read(key)} }, ${m}, ${node.initialAnchor === 'end'}, ${!!node.followEnd}, ${target}, ${quote(node.scrollAlign ?? 'start')}, ${node.scrollTrigger ? `(${read(node.scrollTrigger)}).toDouble()` : '0.0'}) { ${index}, ${item} ->`,
          () => {
            if (rows.index) out.line(`val ${name(rows.index)} = __mvIndex.toLong()`)
            children(rows.children, undefined)
            reached(node, read(rows.items))
          },
        )
        break
      }
      const open = node.reorder
        ? `MvReorderList(${m}, { __mvFrom, __mvTo -> ${assigned(node.reorder, `${read(node.reorder)}.mvMove(__mvFrom, __mvTo)`, ctx)} }) { __mvReorder ->`
        : `androidx.compose.foundation.lazy.LazyColumn(${m}${node.plain ? `, contentPadding = ${padded(node.plain.padding)}, verticalArrangement = Arrangement.spacedBy(${dp(node.plain.spacing)})` : ''}) {`
      if (node.reorder) ctx.helpers.add('listItems')
      out.block(open, () => {
        const items = read(rows.items)
        out.line(`val __mvRows = ${items}`)
        out.block(`items(count = __mvRows.size, key = { __mvIndex ->`, () => {
          out.line(`val ${item} = __mvRows[__mvIndex]`)
          if (rows.index) out.line(`val ${name(rows.index)} = __mvIndex.toLong()`)
          out.line(read(rows.key!))
        })
        out.block(') { __mvIndex ->', () => {
          out.line(`val ${item} = __mvRows[__mvIndex]`)
          if (rows.index) out.line(`val ${name(rows.index)} = __mvIndex.toLong()`)
          if (node.reorder)
            out.block(
              `androidx.compose.foundation.layout.Box(Modifier.mvReorderable(__mvReorder, ${read(rows.key!)})) {`,
              () => children(rows.children, undefined),
            )
          else children(rows.children, undefined)
          reached(node, '__mvRows')
        })
      })
      break
    }
    case 'listItem': {
      ctx.helpers.add('listItems')
      const deletes = node.delete
        ? (() => {
            const body = new ir.Writer()
            body.indent(() => statements(node.delete!, body, ctx, 'mvDelete'))
            return `mvDelete@{\n${body.toString()}}`
          })()
        : 'null'
      const actions = node.actions
      const names = actions ? read(actions.names) : 'emptyList()'
      out.line(
        `MvListItem(${deletes}, ${names}, mvAction@{ ${actions ? name(actions.parameter) : '_'} ->`,
      )
      if (actions) out.indent(() => statements(actions.body, out, ctx, 'mvAction'))
      out.block('}) {', () => children([node.content], undefined))
      break
    }
    case 'picker':
      out.line(
        `MvPicker(${control(node.selection, ctx)}, ${read(node.options)}, ${read(node.label)}, ${m})`,
      )
      break
    case 'layers':
    case 'stack':
    case 'scroll': {
      const body = () => {
        if (node.kind === 'scroll') {
          if (node.pageScroll || node.indicators) {
            const restore = node.pageScroll
              ? `, entry = mvRouteEntry, read = { RouterStore.history.readOffset(mvRouteEntry, ${quote(node.pageScroll)}) }, write = { RouterStore.history.writeOffset(mvRouteEntry, ${quote(node.pageScroll)}, it) }, persist = { RouterStore.persist() }`
              : ''
            out.block(
              `MvScroll(${m}, vertical = ${node.axis === 'vertical'}, indicators = ${!!node.indicators}${restore}${node.statusBoundary ? ', statusBoundary = (' + read(node.statusBoundary) + ').toDouble()' : ''}) {`,
              () => view(node.content, out, ctx, 'box'),
            )
            return
          }
          const scroll = node.axis === 'vertical' ? 'verticalScroll' : 'horizontalScroll'
          out.block(`Box(${m}.${scroll}(rememberScrollState())) {`, () =>
            view(node.content, out, ctx, 'box'),
          )
        } else if (node.kind === 'layers') {
          out.block(`Box(${m}, contentAlignment = Alignment.Center) {`, () =>
            children(node.children, 'box'),
          )
        } else {
          const column = node.axis === 'vertical'
          const container = column ? 'Column' : 'Row'
          const stands = {
            vertical: { start: 'Start', center: 'CenterHorizontally', end: 'End' },
            horizontal: { start: 'Top', center: 'CenterVertically', end: 'Bottom' },
          }[node.axis][node.align ?? 'center']
          const align = `${column ? 'horizontal' : 'vertical'}Alignment = Alignment.${stands}`
          const space = column ? 'verticalArrangement' : 'horizontalArrangement'
          const flow = (held: string) =>
            out.block(`${container}(${held}, ${align}, ${space} = ${arrangement(node)}) {`, () =>
              node.children.forEach((child, index) => {
                const weight = node.weights?.[index]
                if (!weight) view(child, out, ctx, column ? 'column' : 'row')
                else
                  out.block(
                    `Box(Modifier.weight(${weight}f), contentAlignment = Alignment.Center) {`,
                    () => view(child, out, ctx, 'box'),
                  )
              }),
            )
          if (!node.under && !node.over) flow(m)
          else {
            const { padding } = node.style
            out.block(
              `MvOverlaid(${m}${padding ? `, padding = ${padded(padding)}` : ''}) {`,
              () => {
                children(node.under ?? [], undefined)
                flow('Modifier')
                children(node.over ?? [], undefined)
              },
            )
          }
        }
      }
      if (inks(node.style))
        out.block(
          `CompositionLocalProvider(MvTextStyle provides ${textStyle(node.style, ctx)}) {`,
          body,
        )
      else body()
      break
    }
    case 'text':
      out.line(
        `BasicText(${cased(read(node.content), node.style)}, modifier = ${m}, style = ${textStyle(node.style, ctx, node.alignment)}, maxLines = ${node.wraps ? (node.lines ?? 'Int.MAX_VALUE') : '1'}, overflow = TextOverflow.Ellipsis)`,
      )
      break
    case 'vector':
      vector(node, m, out, ctx)
      break
    case 'cover':
      out.line(
        `MvCover(${read(node.open)}, clear = ${node.clear}, arrives = ${quote(node.arrives)}, dismiss = mvDismiss@{`,
      )
      out.indent(() => statements(node.dismiss, out, ctx, 'mvDismiss'))
      out.block('}) {', () =>
        out.block(
          'Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {',
          () => children(node.children, 'column'),
        ),
      )
      break
    case 'deck':
      out.block(
        `MvDeck(${read(node.shown)}, ${m}.fillMaxSize(), listOf(${node.items.map((item) => quote(item.id)).join(', ')})) { mvShown ->`,
        () =>
          out.block('when (mvShown) {', () => {
            for (const item of node.items)
              out.block(`${quote(item.id)} -> {`, () => view(item.content, out, ctx, 'box'))
          }),
      )
      break
    case 'image':
      out.line(
        `MvIcon(${quote(node.source.name)}, ${m}, ${node.tint ? color(node.tint) : 'MvAccent'}, ${quote(node.source.name)})`,
      )
      break
    case 'pressable': {
      const { padding, ...style } = node.style
      const { label, hint } = node.access ?? {}
      if (node.menu) {
        const p = node.preparation,
          menu = node.menu
        const route = p ? read(p.route) : '""'
        out.line(
          `MvRouteCard(${modifier(style, parent, base, ctx)}, ${route}, ${p?.threshold ?? 0}.toDouble(), ${p?.delay ?? 0}L, ${read(menu.title)}, ${quote(menu.open)}, ${menu.width}, ${menu.height},`,
        )
        out.line('start = {')
        if (p) out.indent(() => statements(p.start, out, ctx, 'MvRouteCard'))
        out.line(`}, release = { ${p ? 'routeRelease(' + route + ')' : ''} }, navigate = {`)
        out.indent(() => statements(node.action, out, ctx, 'MvRouteCard'))
        out.line('}, runAction = {')
        out.indent(() => statements(menu.action, out, ctx, 'MvRouteCard'))
        out.line('}, preview = {')
        out.indent(() => view(menu.preview, out, ctx))
        out.block('}) {', () => children(node.children, 'column'))
        break
      }
      out.line(
        `MvPressable(${modifier(style, parent, base, ctx, parent !== 'row' || shows(node))}${described(node, read)}, ${label ? read(label) : 'null'}, ${hint ? read(hint) : 'null'}, ${node.disabled ? `!(${read(node.disabled)})` : 'true'}, Modifier${padding ? pad(padding) : ''}, mvClick@{`,
      )
      out.indent(() => statements(node.action, out, ctx, 'mvClick'))
      out.block(node.disabled && node.undimmed ? '}, dims = false) {' : '}) {', () =>
        children(node.children, 'column'),
      )
      break
    }
    case 'button':
      if (node.history) {
        const h = node.history
        const rules = h.rules.map(
          (r) => `Triple(${r.match === 'suffix'}, ${quote(r.value)}, ${quote(r.label)})`,
        )
        const labels = h.catalog?.entries.map(([k, v]) => `${quote(k)} to ${quote(v)}`) ?? []
        out.line(
          `MvHistoryButton(${cased(read(node.label), node.style)}, ${m}, ${textStyle(node.style, ctx)}, ${node.disabled ? `!(${read(node.disabled)})` : 'true'}, ${node.access?.hint ? read(node.access.hint) : 'null'}, ${h.hold}, ${quote(h.title)}, ${quote(h.cancel)}, listOf(${rules.join(', ')}), ${quote(h.catalog?.param ?? '')}, listOf(${labels.join(', ')}), ${quote(h.fallback)}, RouterStore.mvStack, RouterStore.mvPatterns) { RouterStore.mvStack = it }`,
        )
        break
      }
      out.block(
        `MvButton(${cased(read(node.label), node.style)}, ${m}, ${textStyle(node.style, ctx)}${node.disabled ? `, enabled = !(${read(node.disabled)})` : ''}${node.access?.hint ? `, hint = ${read(node.access.hint)}` : ''}) mvClick@{`,
        () => statements(node.action, out, ctx, 'mvClick'),
      )
      break
    case 'input': {
      let fieldModifier = m
      if (node.focused || node.focus || node.blur) {
        const callback = (body: ir.Statement[], label: string) => {
          const w = new ir.Writer()
          statements(body, w, ctx, label)
          return `${label}@{\n${w.toString()}}`
        }
        fieldModifier += `.mvFocus(${node.focused ? read(node.focused) : 'null'}, ${callback(node.focus ?? [], 'mvFocus')}, ${callback(node.blur ?? [], 'mvBlur')})`
      }
      if (
        !node.multiline &&
        (node.secure || node.keyboard || node.submit || node.submitLabel || node.error)
      ) {
        const keyboard = { text: 'Text', email: 'Email', number: 'Number', decimal: 'Decimal' }[
          node.keyboard ?? 'text'
        ]
        const ime = node.submitLabel ?? 'done'
        const submit = node.submit ? 'mvSubmit@{' : 'null)'
        out.line(
          `MvFormInput(${control(node.text, ctx, node.maxLength)}, ${read(node.hint)}, ${fieldModifier}, ${textStyle(node.style, ctx)}, ${!!node.secure}, androidx.compose.ui.text.input.KeyboardType.${node.secure && keyboard === 'Text' ? 'Password' : node.secure && keyboard === 'Number' ? 'NumberPassword' : keyboard}, androidx.compose.ui.text.input.ImeAction.${ime[0]!.toUpperCase() + ime.slice(1)}, ${node.error ? read(node.error) : '""'}, ${node.hintColor ? color(node.hintColor) : 'Color.Unspecified'}, ${!!(node.style.border || node.bare) && !node.error}, ${submit}`,
        )
        if (node.submit) {
          out.indent(() => statements(node.submit!, out, ctx, 'mvSubmit'))
          out.line('})')
        }
        break
      }
      out.line(
        `MvInput(${control(node.text, ctx, node.maxLength)}, ${read(node.hint)}, ${fieldModifier}, ${textStyle(node.style, ctx)}${node.multiline ? ', multiline = true' : ''}${node.submitLabel === 'done' ? ', dismissOnDone = true' : ''}${node.minLines || node.maxLines ? `, minLines = ${node.minLines ?? 1}, maxLines = ${node.maxLines ?? 'Int.MAX_VALUE'}` : ''}${node.hintColor ? `, hintColor = ${color(node.hintColor)}` : ''}${node.bare ? ', bare = true' : ''})`,
      )
      break
    }
    case 'toggle':
      out.line(`MvToggle(${control(node.on, ctx)}, ${m})`)
      break
    case 'slot': {
      const slot = slotParameter(node.name)
      const declared = ctx.component.slots?.find((each) => each.name === node.name)
      const values = slotArguments(node, declared, read)
      if (node.fallback.length > 0) {
        out.block(`if (${slot} != null) {`, () => out.line(`${slot}${values}`))
        out.block('else {', () => children(node.fallback, parent))
      } else if (declared?.fallback) out.line(`if (${slot} != null) ${slot}${values}`)
      else out.line(`${slot}${values}`)
      break
    }
    case 'when':
      if (node.transition) {
        animated(node, node.transition)
        break
      }
      out.block(`if (${read(node.condition)}) {`, () => children(node.then, parent, back))
      if (node.else.length) out.block('else {', () => children(node.else, parent, back))
      break
    case 'each': {
      const indexed = node.index !== undefined
      const lambda = indexed
        ? `forEachIndexed { __mvIndex, ${name(node.item)} ->`
        : `forEach { ${name(node.item)} ->`
      out.block(`${read(node.items)}.${lambda}`, () => {
        if (indexed) out.line(`val ${name(node.index!)} = __mvIndex.toLong()`)
        if (node.key) out.block(`key(${read(node.key)}) {`, () => children(node.children, parent))
        else children(node.children, parent)
      })
      break
    }
    case 'instance': {
      if (node.identity) {
        out.block(`key(${read(node.identity)}) {`, () =>
          view({ ...node, identity: undefined }, out, scope, parent, base, back),
        )
        break
      }
      const native = scope.natives?.get(node.component)
      if (native?.kind === 'view') {
        nativeView(node, native, base)
        break
      }
      const target = scope.components.get(node.component)!
      const root = target.view
      const parentModifier = 'style' in root ? base + inParent(root.style, parent) : base
      const content = (filled: ir.SlotContent) =>
        children(filled.children, slotParent(scope.components, node.component, filled.slot, ctx))
      const declared = (filled: ir.SlotContent) =>
        target.slots?.find((slot) => slot.name === filled.slot)
      out.line(`${name(node.component)}(`)
      out.indent(() => {
        out.line(`__mvModifier = ${parentModifier},`)
        if (back) out.line(`__mvBack = ${back.name},`)
        for (const arg of node.props) out.line(`${name(arg.name)} = ${read(arg.value)},`)
        for (const arg of node.bound ?? []) {
          out.line(`${name(arg.name)} = ${read(arg.place)},`)
          out.line(`${name(changeName(arg.name))} = { ${assigned(arg.place, 'it', ctx)} },`)
        }
        for (const handler of node.handlers) {
          const event = target.events.find((e) => e.name === handler.event)!
          const args = event.parameters.map((_, i) =>
            handler.parameters[i] ? name(handler.parameters[i]!) : '_',
          )
          out.line(
            `${name(eventName(handler.event))} = mvHandler@{${args.length ? ' ' + args.join(', ') + ' ->' : ''}`,
          )
          out.indent(() => statements(handler.body, out, ctx, 'mvHandler'))
          out.line('},')
        }
        for (const filled of node.slots ?? []) {
          if (filled.slot === ir.DEFAULT_SLOT) continue
          out.line(`${slotParameter(filled.slot)} = {${slotLocals(declared(filled), filled)}`)
          out.indent(() => content(filled))
          out.line('},')
        }
      })
      const trailing = node.slots?.find((filled) => filled.slot === ir.DEFAULT_SLOT)
      if (trailing)
        out.block(`) {${slotLocals(declared(trailing), trailing)}`, () => content(trailing))
      else out.line(')')
      break
    }
  }
}
function barItems(
  entries: ir.BarEntry[],
  side: ir.BarItem['placement'],
  out: ir.Writer,
  ctx: Scope,
): void {
  const matches = (item: ir.BarEntry): boolean =>
    item.kind === 'item' ? item.placement === side : [...item.then, ...item.else].some(matches)
  for (const item of entries.filter(matches)) {
    if (item.kind === 'when') {
      out.block(`if (${expr(item.condition, ctx)}) {`, () => barItems(item.then, side, out, ctx))
      if (item.else.some(matches)) out.block('else {', () => barItems(item.else, side, out, ctx))
      continue
    }
    const icon = item.icon?.kind === 'symbol' ? item.icon.name : item.icon?.action
    const label = item.label
      ? expr(item.label, ctx)
      : quote(icon ? icon[0]!.toUpperCase() + icon.slice(1) : '')
    out.block(
      `MvAction(${label}, ${icon ? quote(icon) : 'null'}${item.disabled ? `, enabled = !(${expr(item.disabled, ctx)})` : ''}) mvClick@{`,
      () => statements(item.action, out, ctx, 'mvClick'),
    )
  }
}
