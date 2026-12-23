import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  lowerCondition,
  lowerExpression,
  type Context,
} from '@getcortexlabs/mavis-compiler-typescript'
import type { Attribute } from '@getcortexlabs/mavis-compiler-ui'
import ts from 'typescript'
import { imported, type ReactBindings } from '../bindings.js'
import { AT_REST, settledPose, writtenPose } from './animated.js'
import { REACT_NATIVE } from './project.js'
import { evaluate, initializerOf, propertyName, selected, unwrapped, type Data } from './static.js'

const CODE = 'unsupported-style'

/** One property of a style, under what has to hold for it to be there. */
interface Layer {
  name: string
  value: Data | ir.Expression
  condition?: ir.Expression
  /** What a `transform` that is worked out as the app runs comes to. */
  pose?: ir.Pose
  span: ir.Span
}

const BOOLEAN = { kind: 'boolean' } as const
const NOTHING: ir.Expression = {
  kind: 'nothing',
  type: { kind: 'optional', of: { kind: 'string' } },
}

const isExpression = (value: Layer['value']): value is ir.Expression =>
  typeof value === 'object' && value !== null && 'kind' in value

const both = (left: ir.Expression | undefined, right: ir.Expression): ir.Expression =>
  left ? { kind: 'logical', operator: '&&', left, right, type: BOOLEAN } : right

const not = (operand: ir.Expression): ir.Expression => ({ kind: 'not', operand, type: BOOLEAN })

/** `StyleSheet.create({ … })`, whose styles are read by their names. */
export function createsStyles(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
  const origin = imported(node.expression.expression, checker)
  return (
    origin?.from === REACT_NATIVE &&
    origin.name === 'StyleSheet' &&
    node.expression.name.text === 'create'
  )
}

/** The properties a `style` comes to, in the order they are written. */
class StyleReader {
  readonly layers: Layer[] = []
  /** The props of the component that the style hands on, which whoever shows it lays around it. */
  readonly handed: { name: string; node: ts.Node }[] = []

  constructor(
    private readonly context: Context,
    /** The value of the prop, for what is said of a style that is written in another file. */
    private readonly written: ts.Expression,
    /** What a Pressable calls being pressed, which the native button shows by itself. */
    private readonly pressed: ts.Symbol | undefined,
  ) {}

  refuse(node: ts.Node, message: string): void {
    this.context.diagnostics.push({ code: CODE, message, span: this.span(node) })
  }

  private span(node: ts.Node): ir.Span {
    const isHere = node.getSourceFile() === this.written.getSourceFile()
    return this.context.span(isHere ? node : this.written)
  }

  /** What has to hold, or whether it does where that is known: nothing is ever told it is pressed. */
  private holds(node: ts.Expression): ir.Expression | boolean {
    const symbol = this.context.checker.getSymbolAtLocation(unwrapped(node))
    if (symbol !== undefined && symbol === this.pressed) return false
    const condition = lowerCondition(node, this.context)
    return condition.kind === 'literal' ? condition.value === true : condition
  }

  read(expression: ts.Expression, condition?: ir.Expression, depth = 0): void {
    const node = unwrapped(expression)
    if (depth > 32) return this.refuse(node, 'This style refers to itself')
    const chosen = selected(node)
    if (chosen) return this.read(chosen, condition, depth + 1)
    const next = (each: ts.Expression, under = condition) => this.read(each, under, depth + 1)
    if (ts.isArrayLiteralExpression(node)) return node.elements.forEach((each) => next(each))
    if (ts.isObjectLiteralExpression(node)) return this.object(node, condition, depth)
    if (
      node.kind === ts.SyntaxKind.NullKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword ||
      (ts.isIdentifier(node) && node.text === 'undefined')
    )
      return
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const holds = this.holds(node.left)
      if (typeof holds === 'boolean') return holds ? next(node.right) : undefined
      return next(node.right, both(condition, holds))
    }
    if (ts.isConditionalExpression(node)) {
      const holds = this.holds(node.condition)
      if (typeof holds === 'boolean') return next(holds ? node.whenTrue : node.whenFalse)
      next(node.whenTrue, both(condition, holds))
      return next(node.whenFalse, both(condition, not(holds)))
    }
    const handed = (this.context.bindings as Partial<Pick<ReactBindings, 'box'>>).box?.(node)
    if (handed) {
      if (condition)
        return this.refuse(node, `${handed} is given to the root of the component whatever holds`)
      this.handed.push({ name: handed, node })
      return
    }
    if (this.fillsOver(node)) {
      const span = this.span(node)
      const layer = (name: string, value: Data) =>
        this.layers.push({ name, value, ...(condition && { condition }), span })
      layer('position', 'absolute')
      for (const side of ['top', 'right', 'bottom', 'left']) layer(side, 0)
      return
    }
    const named = this.named(node)
    if (named) return next(named)
    this.refuse(
      node,
      'A style is an object, a style of StyleSheet.create, or an array of them, each there always or while a condition holds',
    )
  }

  /** `StyleSheet.absoluteFill` and `StyleSheet.absoluteFillObject`, which lay a view over all of another. */
  private fillsOver(node: ts.Expression): boolean {
    if (!ts.isPropertyAccessExpression(node)) return false
    if (!['absoluteFill', 'absoluteFillObject'].includes(node.name.text)) return false
    const origin = imported(node.expression, this.context.checker)
    return origin?.from === REACT_NATIVE && origin.name === 'StyleSheet'
  }

  /** What `styles.card` or a constant that holds a style stands for. */
  private named(node: ts.Expression): ts.Expression | undefined {
    const { checker } = this.context
    if (ts.isIdentifier(node)) return initializerOf(node, checker)
    if (!ts.isPropertyAccessExpression(node)) return undefined
    const holder = initializerOf(node.expression, checker)
    if (!holder) return undefined
    const [created] = createsStyles(holder, checker) ? (holder as ts.CallExpression).arguments : []
    const styles = unwrapped(created ?? holder)
    if (!ts.isObjectLiteralExpression(styles)) return undefined
    for (const property of styles.properties)
      if (ts.isPropertyAssignment(property) && propertyName(property.name) === node.name.text)
        return property.initializer
    return undefined
  }

  private object(
    node: ts.ObjectLiteralExpression,
    condition: ir.Expression | undefined,
    depth: number,
  ): void {
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        this.read(property.expression, condition, depth + 1)
        continue
      }
      const name = property.name && propertyName(property.name)
      const value = ts.isPropertyAssignment(property)
        ? property.initializer
        : ts.isShorthandPropertyAssignment(property)
          ? property.name
          : undefined
      if (name === undefined || !value) {
        this.refuse(property, 'Write each style property by its name')
        continue
      }
      this.property(name, value, condition)
    }
  }

  property(name: string, value: ts.Expression, condition?: ir.Expression): void {
    const node = unwrapped(value)
    if (ts.isIdentifier(node) && node.text === 'undefined') return
    const span = this.span(value)
    const known = evaluate(node, this.context.checker)
    if (known !== undefined) {
      this.layers.push({ name, value: known, ...(condition && { condition }), span })
      return
    }
    if (ts.isConditionalExpression(node)) {
      const holds = this.holds(node.condition)
      if (typeof holds === 'boolean')
        return this.property(name, holds ? node.whenTrue : node.whenFalse, condition)
      this.property(name, node.whenTrue, both(condition, holds))
      this.property(name, node.whenFalse, both(condition, not(holds)))
      return
    }
    if (value.getSourceFile() !== this.written.getSourceFile())
      return this.refuse(value, `${name} has to be worked out from constants in a shared style`)
    if (name === 'transform') {
      const pose = writtenPose(value, this.context.bindings as ReactBindings, this.context)
      this.layers.push({ name, value: null, pose, ...(condition && { condition }), span })
      return
    }
    const lowered = lowerExpression(value, this.context)
    this.layers.push({ name, value: lowered, ...(condition && { condition }), span })
  }
}

const ALIGNMENTS: Record<string, string> = {
  'flex-start': 'start',
  start: 'start',
  center: 'center',
  'flex-end': 'end',
  end: 'end',
  stretch: 'stretch',
}

const JUSTIFIED: Record<string, string | undefined> = {
  center: 'center',
  'flex-end': 'end',
  end: 'end',
  'space-between': 'between',
  'space-around': 'around',
  'space-evenly': 'evenly',
}

/** Properties that say what a native view does anyway, by the values that say so. */
const USUAL: Record<string, readonly Data[] | undefined> = {
  alignSelf: ['auto'],
  borderStyle: ['solid'],
  display: ['flex'],
  flexBasis: ['auto', 0],
  flexWrap: ['nowrap'],
  fontStyle: ['normal'],
  height: ['auto'],
  position: ['relative'],
  textAlign: ['auto'],
  width: ['auto'],
}

/** Properties that only tune how React Native draws or measures. */
const TUNING = new Set(['borderCurve', 'flexShrink', 'includeFontPadding', 'textAlignVertical'])

/** Properties that go by the same name, whose values the styles of Mavis Compiler read. */
const SAME = new Set([
  'backgroundColor',
  'color',
  'fontFamily',
  'fontSize',
  'height',
  'maxWidth',
  'minHeight',
  'minWidth',
  'opacity',
  'placeholderColor',
  'textTransform',
  'textWrap',
  'width',
])

const WEIGHTS: Record<string, string> = {
  thin: '100',
  ultralight: '200',
  light: '300',
  regular: '400',
  medium: '500',
  semibold: '600',
  heavy: '800',
  black: '900',
}

const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const
const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const
type Side = (typeof SIDES)[number]

/** The names that give one side its value, from the most general. The last one there wins. */
const NAMES: Record<Side, readonly string[]> = {
  Top: ['', 'Vertical', 'Top'],
  Right: ['', 'Horizontal', 'Right', 'End'],
  Bottom: ['', 'Vertical', 'Bottom'],
  Left: ['', 'Horizontal', 'Left', 'Start'],
}

/** The side that `start` and `end` name, where text is read from left to right. */
const INLINE: Partial<Record<Side, string>> = { Left: 'start', Right: 'end' }

const SHADOW = new Set(['shadowColor', 'shadowOffset', 'shadowOpacity', 'shadowRadius'])

export interface Defaults {
  [name: string]: string | number | boolean
}

/**
 * The style of an element of React Native as attributes of an element of Mavis Compiler. What an
 * element is unless its style says otherwise is given as `defaults`, and what its other props say
 * of it that its style may say otherwise, as the `size` of an icon, as `given`.
 */
/** Whether a JSX tag is the view that its component returns, and not one inside it. */
function isRootOfComponent(tag: ts.Node): boolean {
  let node: ts.Node = ts.isJsxOpeningElement(tag) ? tag.parent : tag
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent
  const { parent } = node
  return ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === node)
}

export function readStyle(
  styles: readonly (ts.Expression | undefined)[],
  context: Context,
  at: ts.Node,
  defaults: Defaults = {},
  given: Readonly<Record<string, ts.Expression | undefined>> = {},
): Attribute[] {
  const layers: Layer[] = Object.entries(defaults).map(([name, value]) => ({
    name,
    value,
    span: context.span(at),
  }))
  const refuse = (message: string, span: ir.Span) =>
    void context.diagnostics.push({ code: CODE, message, span })
  for (const [name, value] of Object.entries(given)) {
    if (!value) continue
    const reader = new StyleReader(context, value, undefined)
    reader.property(name, value)
    layers.push(...reader.layers)
  }
  for (const style of styles) {
    if (!style) continue
    const written = unwrapped(style)
    const isPressing = ts.isArrowFunction(written) && !ts.isBlock(written.body)
    const reader = new StyleReader(
      context,
      written,
      isPressing ? pressedName(written, context.checker) : undefined,
    )
    reader.read(isPressing ? (written.body as ts.Expression) : written)
    layers.push(...reader.layers)
    for (const { name, node } of reader.handed) {
      if (!isRootOfComponent(at))
        reader.refuse(
          node,
          `${name} is the style that whoever shows the component gives its root: only the view that the component returns takes it, for now`,
        )
    }
  }

  /** The layers of a property that are seen: the last that is always there, and those after it. */
  const of = (name: string): Layer[] => {
    const all = layers.filter((layer) => layer.name === name)
    return all.slice(
      Math.max(
        0,
        all.findLastIndex(({ condition }) => !condition),
      ),
    )
  }
  const settled = (name: string): Data | undefined => {
    const [first, ...others] = of(name)
    if (!first) return undefined
    if (others.length || first.condition || isExpression(first.value)) {
      refuse(`${name} is the same whatever holds, for now`, (others[0] ?? first).span)
      return undefined
    }
    return first.value
  }
  const attributes: Attribute[] = []
  const read = new Set<string>()
  const take = (name: string) => {
    read.add(name)
    return settled(name)
  }
  const give = (
    name: string,
    { value, condition, span }: Omit<Layer, 'name'>,
    written = name,
  ): void => {
    if (typeof value === 'object' && !isExpression(value))
      return refuse(`${written} takes one value`, span)
    const text = isExpression(value) ? value : ir.text(String(value))
    attributes.push({
      name,
      value: condition
        ? { kind: 'conditional', condition, then: text, else: NOTHING, type: NOTHING.type }
        : text,
      span,
      written,
    })
  }
  const span = (name: string) => of(name)[0]?.span ?? context.span(at)
  const chosen = (name: string, values: Record<string, string | undefined>, as: string) => {
    const value = take(name)
    if (value === undefined || USUAL[name]?.includes(value)) return undefined
    const found = values[String(value)]
    if (found) give(as, { value: found, span: span(name) }, name)
    else if (!(name === 'justifyContent' && ['flex-start', 'start'].includes(String(value))))
      refuse(`${name}: '${String(value)}' is not supported yet`, span(name))
    return found
  }

  const position = take('position')
  const isPinned = position === 'absolute'
  if (isPinned) {
    give('pinned', { value: true, span: span('position') }, 'position')
    for (const side of SIDES) {
      const names = ['inset', side.toLowerCase(), ...(INLINE[side] ? [INLINE[side]] : [])]
      for (const name of names) read.add(name)
      const told = names.flatMap(of)
      const last = told.at(-1)
      if (!last) continue
      if (told.some(({ condition }) => condition))
        refuse(`${last.name} is the same whatever holds, for now`, last.span)
      else give(`pin${side}`, last, last.name)
    }
    const order = take('zIndex')
    if (order !== undefined) give('zIndex', { value: order, span: span('zIndex') })
  } else if (position !== undefined && position !== 'relative')
    refuse(`position: '${String(position)}' is not supported yet`, span('position'))
  const overflow = take('overflow')
  if (overflow === 'hidden') give('clips', { value: true, span: span('overflow') }, 'overflow')
  else if (overflow !== undefined && overflow !== 'visible')
    refuse(`overflow: '${String(overflow)}' is not supported yet`, span('overflow'))

  const direction = chosen('flexDirection', { row: 'horizontal', column: 'vertical' }, 'direction')
  chosen('alignItems', ALIGNMENTS, 'align')
  chosen('alignSelf', ALIGNMENTS, 'alignSelf')
  chosen('justifyContent', JUSTIFIED, 'justify')

  const gaps = [direction === 'horizontal' ? 'columnGap' : 'rowGap', 'gap']
  const gap = gaps.find((name) => of(name).length > 0)
  if (gap) give('gap', { value: settled(gap) ?? 0, span: span(gap) }, gap)
  for (const name of ['gap', 'rowGap', 'columnGap']) read.add(name)

  const flex = take('flex')
  const grow = take('flexGrow')
  const share = Number(flex ?? grow ?? 0)
  if (share > 0) {
    if (share !== 1)
      refuse('What grows takes an equal share for now, as with flex: 1', span('flex'))
    give('grows', { value: true, span: span('flex') }, 'flex')
  }

  const whole = (['width', 'height'] as const).filter((name) => {
    const [first, ...others] = of(name)
    return first?.value === '100%' && !first.condition && others.length === 0
  })
  if (whole.length > 0)
    give('whole', { value: whole.join(' '), span: span(whole[0]!) }, whole.join(' and '))
  for (const name of whole) read.add(name)

  const edges = (prefix: string, suffix = '', as = prefix): void => {
    for (const side of SIDES) {
      const found: Layer[] = []
      for (const part of NAMES[side]) {
        const name = `${prefix}${part}${suffix}`
        const own = of(name)
        read.add(name)
        if (own.some(({ condition }) => !condition)) found.length = 0
        found.push(...own)
      }
      const changing =
        as !== prefix && found.find((layer) => layer.condition || isExpression(layer.value))
      if (changing) refuse(`${changing.name} is the same whatever holds, for now`, changing.span)
      else for (const layer of found) give(`${as}${side}${suffix}`, layer, layer.name)
    }
  }
  edges('margin', '', isPinned ? 'pinMargin' : 'margin')
  edges('padding')
  edges('border', 'Width')
  edges('border', 'Color')

  const radii = CORNERS.map((corner) => take(`border${corner}Radius`))
  if (radii.some((radius) => radius !== undefined)) {
    const around = take('borderRadius') ?? 0
    const value = radii.map((radius) => String(radius ?? around)).join(' ')
    give('borderRadius', { value, span: span(`borderTopLeftRadius`) })
  } else {
    read.add('borderRadius')
    for (const layer of of('borderRadius')) give('borderRadius', layer)
  }

  const shadow = [...SHADOW].map(take)
  const elevation = take('elevation')
  if (shadow.some((part) => part !== undefined)) {
    const [color = '#000000', offset, opacity = 0, radius = 3] = shadow
    const part = (name: string) => (offset instanceof Map ? Number(offset.get(name) ?? 0) : 0)
    const shade = faded(String(color), Number(opacity))
    if (Number(opacity) > 0 && !shade)
      refuse('shadowColor with a shadowOpacity takes a color in hexadecimal', span('shadowColor'))
    if (Number(opacity) > 0 && shade)
      give('boxShadow', {
        value: `${part('width')} ${part('height')} ${Number(radius) * 2} ${shade}`,
        span: span('shadowColor'),
      })
  } else if (Number(elevation ?? 0) > 0)
    give('boxShadow', {
      value: `0 ${Number(elevation) / 2} ${Number(elevation)} rgba(0, 0, 0, 0.2)`,
      span: span('elevation'),
    })
  read.add('boxShadow')
  for (const layer of of('boxShadow')) give('boxShadow', layer)

  read.add('transform')
  const turns = of('transform')
  const scales = (value: Layer['value']): value is Map<string, Data>[] =>
    Array.isArray(value) &&
    value.every(
      (step) =>
        step instanceof Map &&
        step.size === 1 &&
        ['scale', 'scaleX', 'scaleY'].includes([...step.keys()][0]!) &&
        typeof [...step.values()][0] === 'number',
    )
  const [only, ...more] = turns
  if (only && !more.length && !only.condition && !only.pose && scales(only.value)) {
    for (const step of only.value) {
      const [name, value] = [...step][0]!
      if (name !== 'scaleY') give('scaleX', { value, span: only.span })
      if (name !== 'scaleX') give('scaleY', { value, span: only.span })
    }
  } else if (only) {
    const poses = turns.flatMap((layer) => {
      const pose =
        layer.pose ?? (isExpression(layer.value) ? 'is not read' : settledPose(layer.value))
      if (typeof pose !== 'string') return [{ pose, condition: layer.condition }]
      refuse(pose, layer.span)
      return []
    })
    for (const part of ['x', 'y', 'scaleX', 'scaleY', 'rotation'] as const) {
      let value = AT_REST[part]
      for (const { pose, condition } of poses) {
        const told = pose[part] ?? AT_REST[part]
        if (!condition) value = told
        else if (!isSame(told, value))
          value = { kind: 'conditional', condition, then: told, else: value, type: told.type }
      }
      if (value !== AT_REST[part] && !isSame(value, AT_REST[part]))
        attributes.push({
          name: `pose${part[0]!.toUpperCase()}${part.slice(1)}`,
          value,
          span: only.span,
          written: 'transform',
        })
    }
  }

  const fades = of('opacity')
  if (fades.some((layer) => isExpression(layer.value))) {
    read.add('opacity')
    let value = AT_REST.opacity
    for (const layer of fades) {
      const told: ir.Expression | undefined = isExpression(layer.value)
        ? layer.value
        : typeof layer.value === 'number'
          ? { kind: 'literal', value: layer.value, type: { kind: 'double' } }
          : undefined
      if (!told) {
        refuse('opacity takes a number', layer.span)
        continue
      }
      if (!layer.condition) value = told
      else if (!isSame(told, value))
        value = {
          kind: 'conditional',
          condition: layer.condition,
          then: told,
          else: value,
          type: told.type,
        }
    }
    attributes.push({ name: 'poseOpacity', value, span: fades[0]!.span, written: 'opacity' })
  }

  const base = of('fontSize').find(({ condition }) => !condition)?.value
  const size = typeof base === 'number' ? base : 14
  read.add('lineHeight').add('letterSpacing').add('fontWeight').add('textAlign')
  read.add('textDecorationLine')
  for (const layer of of('lineHeight'))
    if (typeof layer.value === 'number') {
      const added = Math.round((layer.value - size * 1.2) * 100) / 100
      give('lineHeight', { ...layer, value: Math.max(0, added) })
    } else refuse('lineHeight takes a number of points', layer.span)
  for (const layer of of('letterSpacing'))
    if (typeof layer.value === 'number')
      give('letterSpacing', { ...layer, value: Math.round((layer.value / size) * 10000) / 10000 })
    else refuse('letterSpacing takes a number of points', layer.span)
  for (const layer of of('fontWeight'))
    give('fontWeight', { ...layer, value: WEIGHTS[String(layer.value)] ?? layer.value })
  for (const layer of of('textAlign'))
    if (layer.value !== 'auto') give('textAlignment', layer, 'textAlign')
  for (const layer of of('textDecorationLine')) give('textDecoration', layer, 'textDecorationLine')

  for (const name of new Set(layers.map((layer) => layer.name))) {
    if (read.has(name) || TUNING.has(name)) continue
    for (const layer of of(name)) {
      if (!isExpression(layer.value) && USUAL[name]?.includes(layer.value)) continue
      if (SAME.has(name)) give(name, layer)
      else refuse(`${name} is not supported on React Native views yet`, layer.span)
    }
  }
  return attributes
}

/** Whether two numbers that are written out are the same one. */
function isSame(left: ir.Expression, right: ir.Expression): boolean {
  return left.kind === 'literal' && right.kind === 'literal' && left.value === right.value
}

/** A color as opaque as a shadow is told to be, over what it is by itself. */
function faded(color: string, opacity: number): string | undefined {
  const read = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color === 'black' ? '#000' : color)?.[1]
  if (!read) return opacity === 1 ? color : undefined
  const digits = read.length === 3 ? [...read].map((digit) => digit + digit).join('') : read
  const [red, green, blue] = [0, 2, 4].map((from) => parseInt(digits.slice(from, from + 2), 16))
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`
}

/** What `({ pressed }) => …` calls being pressed. */
export function pressedName(node: ts.Expression, checker: ts.TypeChecker): ts.Symbol | undefined {
  const [parameter] = ts.isArrowFunction(node) ? node.parameters : []
  if (!parameter || !ts.isObjectBindingPattern(parameter.name)) return undefined
  const pressed = parameter.name.elements.find(
    (element) => (element.propertyName ?? element.name).getText() === 'pressed',
  )
  return pressed && checker.getSymbolAtLocation(pressed.name)
}
