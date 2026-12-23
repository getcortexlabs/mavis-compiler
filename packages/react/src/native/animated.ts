import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  conform,
  declareLocal,
  lowerBody,
  lowerCondition,
  lowerExpression,
  namedFunction,
  refuse,
  type Context,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { imported, type ReactBindings } from '../bindings.js'
import { REACT_NATIVE } from './project.js'
import { evaluate, initializerOf, propertyName, unwrapped, type Data } from './static.js'

const CODE = 'unsupported-animation'
const DOUBLE = { kind: 'double' } as const
const BOOLEAN = { kind: 'boolean' } as const
const TRUE: ir.Expression = { kind: 'literal', value: true, type: BOOLEAN }

/** A number that `Animated` moves: the state that holds it, and what it starts at. */
export interface Moved {
  state: ir.StateReference
  initial: ts.Expression
  /** Whether the component keeps the ref, and reads the number as `value.current`. */
  ref: boolean
}

/** What a name was given, read where the name is as the hook that declared it would read it. */
export interface Named {
  node: ts.Expression
  within<T>(run: () => T): T
}

/** What an expression of `Animated` comes to: a number, or an angle in degrees. */
export interface Reading {
  value: ir.Expression
  angle?: true
}

const number = (value: number): ir.Literal => ({ kind: 'literal', value, type: DOUBLE })

const isNumber = (value: ir.Expression): value is ir.Literal & { value: number } =>
  value.kind === 'literal' && typeof value.value === 'number'

type Operator = '+' | '-' | '*' | '/'

const COMPUTED: Record<Operator, (left: number, right: number) => number> = {
  '+': (left, right) => left + right,
  '-': (left, right) => left - right,
  '*': (left, right) => left * right,
  '/': (left, right) => left / right,
}

/** Two numbers put together, worked out here where both are known. */
export function combined(
  operator: Operator,
  left: ir.Expression,
  right: ir.Expression,
): ir.Expression {
  if (isNumber(left) && isNumber(right) && !(operator === '/' && right.value === 0))
    return number(COMPUTED[operator](left.value, right.value))
  if (operator === '+' && isNumber(left) && left.value === 0) return right
  if ((operator === '+' || operator === '-') && isNumber(right) && right.value === 0) return left
  if (operator === '*' && isNumber(left) && left.value === 1) return right
  if ((operator === '*' || operator === '/') && isNumber(right) && right.value === 1) return left
  return { kind: 'arithmetic', operator, left, right, type: DOUBLE }
}

const chosen = (
  condition: ir.Expression,
  then: ir.Expression,
  otherwise: ir.Expression,
): ir.Expression => ({ kind: 'conditional', condition, then, else: otherwise, type: DOUBLE })

const compared = (
  operator: ir.ComparisonOperator,
  left: ir.Expression,
  right: ir.Expression,
): ir.Expression => ({ kind: 'comparison', operator, left, right, type: BOOLEAN })

/** The name of a member of `Animated` or `Easing` of React Native, as `timing` of `Animated.timing`. */
export function partOf(
  node: ts.Node,
  of: 'Animated' | 'Easing',
  checker: ts.TypeChecker,
): string | undefined {
  if (!ts.isPropertyAccessExpression(node)) return undefined
  const origin = imported(node.expression, checker)
  return origin?.from === REACT_NATIVE && origin.name === of ? node.name.text : undefined
}

/** The element that `<Animated.View>` is, which takes the numbers that are moved in its style. */
export function animatedTag(node: ts.Node, checker: ts.TypeChecker): string | undefined {
  return partOf(node, 'Animated', checker)
}

const UNMADE: Record<string, string | undefined> = {
  event:
    'Animated.event is not supported yet: a number follows an animation for now, not a scroll or a gesture',
  createAnimatedComponent:
    'Animated.createAnimatedComponent is not supported yet: Animated.View, Animated.Text, Animated.Image, Animated.ScrollView and Animated.FlatList take the numbers that are moved',
}

/** Refuses the parts of `Animated` that give something other than an animation, where one is called. */
export function refuseUnmade(node: ts.Expression | undefined, c: Context): void {
  const written = node && unwrapped(node)
  if (!written || !ts.isCallExpression(written)) return
  const message = UNMADE[partOf(written.expression, 'Animated', c.checker) ?? '']
  if (message) throw refuse(c, written, CODE, message)
}

const KEEP =
  'Keep an Animated.Value for as long as its component is shown, as useRef(new Animated.Value(0)).current'

/** What `new Animated.Value(0)` starts at, written in place or as what a function gives. */
function made(node: ts.Expression | undefined, c: Context): ts.Expression | undefined {
  const written = node && unwrapped(node)
  if (!written) return undefined
  if (ts.isArrowFunction(written) && !written.parameters.length && !ts.isBlock(written.body))
    return made(written.body, c)
  if (!ts.isNewExpression(written)) return undefined
  const kind = partOf(written.expression, 'Animated', c.checker)
  if (kind === undefined) return undefined
  const [initial] = written.arguments ?? []
  if (kind !== 'Value')
    throw refuse(
      c,
      written,
      CODE,
      `Animated.${kind} is not supported yet: move each number with an Animated.Value of its own`,
    )
  if (!initial)
    throw refuse(c, written, CODE, 'An Animated.Value starts at a number, as Animated.Value(0)')
  return initial
}

const KEEP_EACH =
  'Keep each Animated.Value by itself, as useRef(new Animated.Value(0)).current: a list or an object of them is not supported yet'

/** Refuses what a hook keeps when it holds numbers to move without being one, as a list of them does. */
function refuseHeld(call: ts.CallExpression | undefined, c: Context): void {
  const [first] = call?.arguments ?? []
  if (!first) return
  const makes = (node: ts.Node): boolean =>
    (ts.isNewExpression(node) && partOf(node.expression, 'Animated', c.checker) !== undefined) ||
    ts.forEachChild(node, makes) === true
  if (makes(first)) throw refuse(c, first, CODE, KEEP_EACH)
}

function hookCall(node: ts.Expression, name: string, c: Context): ts.CallExpression | undefined {
  if (!ts.isCallExpression(node)) return undefined
  const origin = imported(node.expression, c.checker)
  const from = name === 'useAnimatedValue' ? REACT_NATIVE : 'react'
  return origin?.from === from && origin.name === name ? node : undefined
}

/**
 * The Animated.Value that a declaration keeps for as long as its component is shown: in a ref,
 * read as it is or as its `current`, in a state that is never set, or in `useAnimatedValue`.
 */
export function keptValue(
  declaration: ts.VariableDeclaration,
  c: Context,
): { name: ts.Identifier; initial: ts.Expression; ref: boolean } | undefined {
  const init = declaration.initializer && unwrapped(declaration.initializer)
  if (!init) return undefined
  const { name } = declaration
  if (ts.isArrayBindingPattern(name)) {
    const [first, ...others] = name.elements
    const state = hookCall(init, 'useState', c)
    const initial = state && made(state.arguments[0], c)
    if (!initial) {
      refuseHeld(state, c)
      return undefined
    }
    if (
      others.length ||
      !first ||
      !ts.isBindingElement(first) ||
      !ts.isIdentifier(first.name) ||
      first.initializer ||
      first.dotDotDotToken
    )
      throw refuse(c, declaration, CODE, KEEP)
    return { name: first.name, initial, ref: false }
  }
  if (!ts.isIdentifier(name)) return undefined
  const kept = (initial: ts.Expression | undefined, ref = false, from?: ts.CallExpression) => {
    if (!initial) refuseHeld(from, c)
    return initial ? { name, initial, ref } : undefined
  }
  if (ts.isPropertyAccessExpression(init) && init.name.text === 'current') {
    const ref = hookCall(unwrapped(init.expression), 'useRef', c)
    return kept(ref && made(ref.arguments[0], c), false, ref)
  }
  if (ts.isElementAccessExpression(init)) {
    const state = hookCall(unwrapped(init.expression), 'useState', c)
    const index = unwrapped(init.argumentExpression)
    const isFirst = ts.isNumericLiteral(index) && index.text === '0'
    return kept(state && isFirst ? made(state.arguments[0], c) : undefined, false, state)
  }
  const ref = hookCall(init, 'useRef', c)
  if (ref) return kept(made(ref.arguments[0], c), true, ref)
  const memo = hookCall(init, 'useMemo', c)
  if (memo) return kept(made(memo.arguments[0], c), false, memo)
  const own = hookCall(init, 'useAnimatedValue', c)
  if (own) {
    if (!own.arguments[0])
      throw refuse(c, own, CODE, 'useAnimatedValue takes the number it starts at')
    return kept(own.arguments[0])
  }
  if (ts.isNewExpression(init) && made(init, c)) throw refuse(c, init, CODE, KEEP)
  return undefined
}

const OPERATORS: Record<string, ir.ArithmeticOperator | undefined> = {
  add: '+',
  subtract: '-',
  multiply: '*',
  divide: '/',
  modulo: 'modulo',
}

/** Whether a number that is moved is read where a style takes it: as what one of its properties is. */
export function isShown(node: ts.Node): boolean {
  let at = node
  for (;;) {
    const { parent } = at
    const isPassed =
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== at)
    if (!isPassed) break
    at = parent
  }
  const { parent } = at
  return (
    (ts.isPropertyAssignment(parent) && parent.initializer === at) ||
    ts.isShorthandPropertyAssignment(parent)
  )
}

export const SHOWN =
  'A number that Animated moves is read in the style of the view it moves, for now'

/** Whether an expression is worked out from the numbers that Animated moves, as `interpolate` is. */
export function isMapping(node: ts.Expression, bindings: ReactBindings, c: Context): boolean {
  const read = unwrapped(node)
  if (bindings.movedValue(read)) return true
  if (ts.isIdentifier(read)) return bindings.lookup(bindings.mapped, read) !== undefined
  if (!ts.isCallExpression(read)) return false
  const part = partOf(read.expression, 'Animated', c.checker)
  if (part !== undefined) return OPERATORS[part] !== undefined || part === 'diffClamp'
  return (
    ts.isPropertyAccessExpression(read.expression) &&
    read.expression.name.text === 'interpolate' &&
    isMapping(read.expression.expression, bindings, c)
  )
}

/** What an Animated.Value, an `interpolate` of one or what `Animated.add` gives comes to as it moves. */
export function movedReading(
  node: ts.Expression,
  bindings: ReactBindings,
  c: Context,
): Reading | undefined {
  const read = unwrapped(node)
  const moved = bindings.movedValue(read)
  if (moved) return { value: { ...moved.state } }
  if (ts.isIdentifier(read)) {
    const named = bindings.lookup(bindings.mapped, read)
    return named?.within(() => movedReading(named.node, bindings, c))
  }
  if (!ts.isCallExpression(read)) return undefined
  const part = partOf(read.expression, 'Animated', c.checker)
  const operator = part === undefined ? undefined : OPERATORS[part]
  if (operator) {
    const [left, right, ...others] = read.arguments
    if (!left || !right || others.length)
      throw refuse(c, read, CODE, `Animated.${part} takes two numbers`)
    const side = (each: ts.Expression): ir.Expression => {
      const reading = movedReading(each, bindings, c)
      if (reading?.angle) throw refuse(c, each, CODE, `Animated.${part} takes numbers, not angles`)
      return reading?.value ?? conform(lowerExpression(each, c, DOUBLE), DOUBLE, each, c)
    }
    const [a, b] = [side(left), side(right)]
    return {
      value:
        operator === '+' || operator === '-' || operator === '*' || operator === '/'
          ? combined(operator, a, b)
          : { kind: 'arithmetic', operator, left: a, right: b, type: DOUBLE },
    }
  }
  if (part === 'diffClamp') throw refuse(c, read, CODE, 'Animated.diffClamp is not supported yet')
  const callee = read.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'interpolate') return undefined
  const input = movedReading(callee.expression, bindings, c)
  if (!input) return undefined
  if (input.angle) throw refuse(c, callee.expression, CODE, 'interpolate reads a number')
  return interpolated(input.value, read, c)
}

/** The fields of an object written in place, or of a constant, with what it spreads. */
function fields(
  node: ts.Expression,
  c: Context,
  depth = 0,
): Map<string, ts.Expression> | undefined {
  const written = unwrapped(node)
  if (depth > 8) return undefined
  if (ts.isIdentifier(written)) {
    const initial = initializerOf(written, c.checker)
    return initial && fields(initial, c, depth + 1)
  }
  if (!ts.isObjectLiteralExpression(written)) return undefined
  const found = new Map<string, ts.Expression>()
  for (const property of written.properties) {
    if (ts.isSpreadAssignment(property)) {
      const spread = fields(property.expression, c, depth + 1)
      if (!spread) return undefined
      for (const [name, value] of spread) found.set(name, value)
      continue
    }
    const name = property.name && propertyName(property.name)
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    if (name === undefined || !value) return undefined
    found.set(name, value)
  }
  return found
}

/** An angle in degrees, as `'45deg'` and `'1.5rad'` say it. */
export function degrees(text: string): number | undefined {
  const [, amount, unit] = /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)(deg|rad)\s*$/.exec(text) ?? []
  if (amount === undefined) return undefined
  return unit === 'deg' ? Number(amount) : (Number(amount) * 180) / Math.PI
}

const EXTRAPOLATIONS = ['extend', 'clamp', 'identity']

/** `value.interpolate({ inputRange, outputRange })`: straight lines between the points it is given. */
function interpolated(input: ir.Expression, call: ts.CallExpression, c: Context): Reading {
  const [config, ...others] = call.arguments
  const given = config && !others.length ? fields(config, c) : undefined
  if (!given)
    throw refuse(
      c,
      call,
      CODE,
      'interpolate takes its ranges written out, as { inputRange: [0, 1], outputRange: [0, 100] }',
    )
  for (const [name, value] of given)
    if (
      !['inputRange', 'outputRange', 'extrapolate', 'extrapolateLeft', 'extrapolateRight'].includes(
        name,
      )
    )
      throw refuse(c, value, CODE, `${name} is not supported in interpolate yet`)
  const inputs = given.get('inputRange')
  const outputs = given.get('outputRange')
  if (!inputs || !outputs)
    throw refuse(c, call, CODE, 'interpolate takes an inputRange and an outputRange')
  const from = evaluate(inputs, c.checker)
  if (!Array.isArray(from) || !from.every((each) => typeof each === 'number'))
    throw refuse(c, inputs, CODE, 'inputRange is numbers that are known before the app runs')
  if (from.length < 2 || from.some((each, at) => at > 0 && each < from[at - 1]!))
    throw refuse(c, inputs, CODE, 'inputRange is two numbers or more, each no less than the last')
  const known = evaluate(outputs, c.checker)
  const written = unwrapped(outputs)
  const each: (Data | ts.Expression)[] | undefined = Array.isArray(known)
    ? known
    : ts.isArrayLiteralExpression(written) && !written.elements.some(ts.isSpreadElement)
      ? written.elements.map((element) => evaluate(element, c.checker) ?? element)
      : undefined
  if (!each || each.length !== from.length)
    throw refuse(c, outputs, CODE, 'outputRange is an array with a value for each of inputRange')
  const angles = each.filter((value) => typeof value === 'string')
  if (angles.length > 0 && angles.length < each.length)
    throw refuse(c, outputs, CODE, 'outputRange is all numbers or all angles')
  const to = each.map((value): ir.Expression => {
    if (typeof value === 'number') return number(value)
    const turned = typeof value === 'string' ? degrees(value) : undefined
    if (turned !== undefined) return number(turned)
    if (typeof value === 'object' && value !== null && 'kind' in value)
      return conform(lowerExpression(value, c, DOUBLE), DOUBLE, value, c)
    throw refuse(
      c,
      outputs,
      CODE,
      `interpolate gives numbers and angles for now, as 100 and '45deg', and ${JSON.stringify(value)} is neither`,
    )
  })
  const edge = (name: string): string => {
    const node = given.get(name) ?? given.get('extrapolate')
    const told = node ? evaluate(node, c.checker) : 'extend'
    if (typeof told !== 'string' || !EXTRAPOLATIONS.includes(told))
      throw refuse(c, node ?? call, CODE, `${name} is 'extend', 'clamp' or 'identity'`)
    return told
  }
  const points = from as number[]
  const last = points.length - 1
  const part = (at: number): ir.Expression => {
    const [start, end] = [points[at]!, points[at + 1]!]
    const [low, high] = [to[at]!, to[at + 1]!]
    if (start === end) return chosen(compared('<=', input, number(start)), low, high)
    const slope = combined('/', combined('-', high, low), number(end - start))
    return combined('+', low, combined('*', combined('-', input, number(start)), slope))
  }
  let value = part(last - 1)
  for (let at = last - 2; at >= 0; at--)
    value = chosen(compared('<=', input, number(points[at + 1]!)), part(at), value)
  const right = edge('extrapolateRight')
  if (right !== 'extend')
    value = chosen(
      compared('>', input, number(points[last]!)),
      right === 'clamp' ? to[last]! : input,
      value,
    )
  const left = edge('extrapolateLeft')
  if (left !== 'extend')
    value = chosen(
      compared('<', input, number(points[0]!)),
      left === 'clamp' ? to[0]! : input,
      value,
    )
  return { value, ...(angles.length > 0 && { angle: true as const }) }
}

/** An angle, in degrees: `'45deg'`, `${turn}deg`, an `interpolate` that gives angles, or one of two. */
export function angle(node: ts.Expression, bindings: ReactBindings, c: Context): ir.Expression {
  const written = unwrapped(node)
  const known = evaluate(written, c.checker)
  const turned = typeof known === 'string' ? degrees(known) : undefined
  if (turned !== undefined) return number(turned)
  if (ts.isConditionalExpression(written))
    return chosen(
      lowerCondition(written.condition, c),
      angle(written.whenTrue, bindings, c),
      angle(written.whenFalse, bindings, c),
    )
  if (ts.isTemplateExpression(written) && written.templateSpans.length === 1) {
    const [span] = written.templateSpans
    const unit = span!.literal.text.trim()
    if (written.head.text.trim() === '' && (unit === 'deg' || unit === 'rad')) {
      const amount = span!.expression
      const value =
        movedReading(amount, bindings, c)?.value ??
        conform(lowerExpression(amount, c, DOUBLE), DOUBLE, amount, c)
      return unit === 'deg' ? value : combined('*', value, number(180 / Math.PI))
    }
  }
  const reading = movedReading(written, bindings, c)
  if (reading?.angle) return reading.value
  throw refuse(
    c,
    node,
    'unsupported-style',
    "rotate takes an angle, as '45deg', `${turn}deg` or an interpolate that gives angles",
  )
}

const ZERO = number(0)
const ONE = number(1)

/**
 * What the steps of a `transform` come to, each applied to what the ones after it draw, as one
 * pose: scaled, then turned, then moved.
 */
export class Posing {
  private x: ir.Expression = ZERO
  private y: ir.Expression = ZERO
  private scaleX: ir.Expression = ONE
  private scaleY: ir.Expression = ONE
  private rotation: ir.Expression = ZERO
  private isEven = true

  /** Takes one step, and says what is wrong with it where it cannot be drawn. */
  step(name: string, value: () => ir.Expression, turn: () => ir.Expression): string | undefined {
    const isTurned = !(isNumber(this.rotation) && this.rotation.value === 0)
    switch (name) {
      case 'translateX':
      case 'translateY': {
        if (isTurned) return `${name} comes before rotate in a transform, for now`
        const by = value()
        if (name === 'translateX') this.x = combined('+', this.x, combined('*', this.scaleX, by))
        else this.y = combined('+', this.y, combined('*', this.scaleY, by))
        return undefined
      }
      case 'scale':
      case 'scaleX':
      case 'scaleY': {
        const by = value()
        if (name !== 'scaleY') this.scaleX = combined('*', this.scaleX, by)
        if (name !== 'scaleX') this.scaleY = combined('*', this.scaleY, by)
        if (name !== 'scale') this.isEven = false
        return undefined
      }
      case 'rotate':
      case 'rotateZ':
        if (!this.isEven) return `${name} comes before scaleX and scaleY in a transform, for now`
        this.rotation = combined('+', this.rotation, turn())
        return undefined
    }
    return `transform takes translateX, translateY, scale, scaleX, scaleY and rotate for now, and ${name} is none of them`
  }

  pose(): ir.Pose {
    return {
      x: this.x,
      y: this.y,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      rotation: this.rotation,
    }
  }
}

/** What each part of a pose is where nothing is said of it. */
export const AT_REST: Required<ir.Pose> = {
  opacity: ONE,
  x: ZERO,
  y: ZERO,
  scaleX: ONE,
  scaleY: ONE,
  rotation: ZERO,
}

/** The pose that a `transform` known before the app runs comes to, or what is wrong with it. */
export function settledPose(transform: Data): ir.Pose | string {
  const posing = new Posing()
  if (!Array.isArray(transform)) return 'transform takes an array of steps'
  for (const step of transform) {
    const [name, value] = step instanceof Map && step.size === 1 ? [...step][0]! : []
    if (name === undefined) return 'Each step of a transform is one thing, as { scale: 2 }'
    let wrong: string | undefined
    const amount = () => {
      if (typeof value !== 'number') wrong = `${name} takes a number`
      return number(typeof value === 'number' ? value : 0)
    }
    const turn = () => {
      const turned = typeof value === 'string' ? degrees(value) : undefined
      if (turned === undefined) wrong = `${name} takes an angle, as '45deg'`
      return number(turned ?? 0)
    }
    const refused = posing.step(name, amount, turn) ?? wrong
    if (refused) return refused
  }
  return posing.pose()
}

/** The pose that a `transform` written in place comes to as the app runs. */
export function writtenPose(node: ts.Expression, bindings: ReactBindings, c: Context): ir.Pose {
  const written = unwrapped(node)
  const fail = (at: ts.Node, message: string) => refuse(c, at, 'unsupported-style', message)
  if (!ts.isArrayLiteralExpression(written))
    throw fail(node, 'transform takes its steps written out in an array, where one of them moves')
  const posing = new Posing()
  for (const element of written.elements) {
    const step = unwrapped(element)
    const [property, ...others] = ts.isObjectLiteralExpression(step) ? step.properties : []
    const name = property?.name && propertyName(property.name)
    const value =
      property && ts.isPropertyAssignment(property)
        ? property.initializer
        : property && ts.isShorthandPropertyAssignment(property)
          ? property.name
          : undefined
    if (name === undefined || !value || others.length)
      throw fail(element, 'Each step of a transform is one thing, as { scale: 2 }')
    const amount = () =>
      movedReading(value, bindings, c)?.value ??
      conform(lowerExpression(value, c, DOUBLE), DOUBLE, value, c)
    const refused = posing.step(name, amount, () => angle(value, bindings, c))
    if (refused) throw fail(property!, refused)
  }
  return posing.pose()
}

type Step =
  | {
      kind: 'move'
      node: ts.Node
      value: Moved
      to: ts.Expression
      curve:
        | { kind: 'spring'; spring: ir.Curve }
        | { kind: 'tween'; duration: ts.Expression | undefined; easing: ir.Easing }
      delay: ts.Expression | undefined
    }
  | { kind: 'wait'; node: ts.Node; time: ts.Expression }
  | { kind: 'sequence' | 'parallel'; node: ts.Node; steps: Step[] }
  | { kind: 'stagger'; node: ts.Node; time: ts.Expression; steps: Step[] }
  | { kind: 'loop'; node: ts.Node; step: Step; turns: number | undefined; resets: boolean }

const ANIMATIONS = new Set([
  'timing',
  'spring',
  'decay',
  'delay',
  'sequence',
  'parallel',
  'stagger',
  'loop',
])

/** Whether an expression makes an animation, as `Animated.timing(…)` does. */
export function isAnimation(node: ts.Expression, c: Context): boolean {
  const written = unwrapped(node)
  return (
    ts.isCallExpression(written) &&
    ANIMATIONS.has(partOf(written.expression, 'Animated', c.checker) ?? '')
  )
}

const LINEAR: ir.Easing = { shape: { kind: 'linear' }, side: 'in' }
const EASE: ir.EasingShape = { kind: 'bezier', x1: 0.42, y1: 0, x2: 1, y2: 1 }

const SHAPES: Record<string, ir.EasingShape | undefined> = {
  linear: { kind: 'linear' },
  ease: EASE,
  quad: { kind: 'power', exponent: 2 },
  cubic: { kind: 'power', exponent: 3 },
  sin: { kind: 'sine' },
  circle: { kind: 'circle' },
  exp: { kind: 'exponential' },
  bounce: { kind: 'bounce' },
}

/** What `Easing.out(Easing.cubic)` and the like say of how a number gets where it goes. */
function easing(node: ts.Expression, c: Context, depth = 0): ir.Easing {
  const written = unwrapped(node)
  const fail = (message: string) => refuse(c, node, CODE, message)
  if (ts.isIdentifier(written) && depth < 8) {
    const initial = initializerOf(written, c.checker)
    if (initial) return easing(initial, c, depth + 1)
  }
  const call = ts.isCallExpression(written) ? written : undefined
  const name = partOf(call ? call.expression : written, 'Easing', c.checker)
  if (name === undefined) throw fail('easing takes what Easing gives, as Easing.out(Easing.cubic)')
  const amounts = (call?.arguments ?? []).map((argument) => {
    const known = evaluate(argument, c.checker)
    return typeof known === 'number' ? known : undefined
  })
  const told = (count: number): number[] => {
    if (amounts.length > count || amounts.some((amount) => amount === undefined))
      throw fail(`Easing.${name} takes numbers that are known before the app runs`)
    return amounts as number[]
  }
  if (!call) {
    const shape = SHAPES[name]
    if (shape) return { shape, side: 'in' }
    if (name === 'back') return { shape: { kind: 'back', overshoot: 1.70158 }, side: 'in' }
    if (name === 'elastic') return { shape: { kind: 'elastic', bounciness: 1 }, side: 'in' }
    throw fail(`Easing.${name} is not supported yet`)
  }
  if (name === 'in' || name === 'out' || name === 'inOut') {
    const [inner, ...others] = call.arguments
    if (!inner || others.length) throw fail(`Easing.${name} takes one easing`)
    const { shape, side } = easing(inner, c, depth + 1)
    if (name === 'in') return { shape, side }
    if (name === 'out') return { shape, side: side === 'in' ? 'out' : side === 'out' ? 'in' : side }
    if (side !== 'in')
      throw fail('Easing.inOut takes an easing that is not turned around by Easing.out')
    return { shape, side: 'inOut' }
  }
  if (name === 'poly') {
    const [exponent] = told(1)
    if (exponent === undefined) throw fail('Easing.poly takes its exponent')
    return { shape: { kind: 'power', exponent }, side: 'in' }
  }
  if (name === 'back')
    return { shape: { kind: 'back', overshoot: told(1)[0] ?? 1.70158 }, side: 'in' }
  if (name === 'elastic')
    return { shape: { kind: 'elastic', bounciness: told(1)[0] ?? 1 }, side: 'in' }
  if (name === 'bezier') {
    const [x1, y1, x2, y2] = told(4)
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined)
      throw fail('Easing.bezier takes the four numbers of its two control points')
    return { shape: { kind: 'bezier', x1, y1, x2, y2 }, side: 'in' }
  }
  throw fail(`Easing.${name} is not supported yet`)
}

const TUNED = new Set(['useNativeDriver', 'isInteraction'])

/** The spring that a config of `Animated.spring` describes, as React Native works it out. */
function spring(given: Map<string, ts.Expression>, node: ts.Node, c: Context): ir.Curve {
  const told = (name: string): number | undefined => {
    const value = given.get(name)
    if (!value) return undefined
    const known = evaluate(value, c.checker)
    if (typeof known !== 'number')
      throw refuse(c, value, CODE, `${name} is a number that is known before the app runs`)
    return known
  }
  const [tension, friction, speed, bounciness, stiffness, damping, mass, velocity] = [
    'tension',
    'friction',
    'speed',
    'bounciness',
    'stiffness',
    'damping',
    'mass',
    'velocity',
  ].map(told)
  const groups = [
    [tension, friction],
    [speed, bounciness],
    [stiffness, damping, mass],
  ].filter((group) => group.some((each) => each !== undefined))
  if (groups.length > 1)
    throw refuse(
      c,
      node,
      CODE,
      'A spring takes tension and friction, or speed and bounciness, or stiffness, damping and mass',
    )
  const pulled = (origami: number) => (origami - 30) * 3.62 + 194
  const slowed = (origami: number) => (origami - 8) * 3 + 25
  let weight = { stiffness: pulled(tension ?? 40), damping: slowed(friction ?? 7), mass: 1 }
  if (stiffness !== undefined || damping !== undefined || mass !== undefined)
    weight = { stiffness: stiffness ?? 100, damping: damping ?? 10, mass: mass ?? 1 }
  else if (speed !== undefined || bounciness !== undefined) {
    const bounce = ((bounciness ?? 8) / 1.7 / 20) * 0.8
    const pull = 0.5 + ((speed ?? 12) / 1.7 / 20) * 199.5
    const still =
      pull <= 18
        ? 0.0007 * pull ** 3 - 0.031 * pull ** 2 + 0.64 * pull + 1.28
        : pull <= 44
          ? 0.000044 * pull ** 3 - 0.006 * pull ** 2 + 0.36 * pull + 2
          : 0.00000045 * pull ** 3 - 0.000332 * pull ** 2 + 0.1078 * pull + 5.84
    const eased = 2 * bounce - bounce * bounce
    weight = {
      stiffness: pulled(pull),
      damping: slowed(eased * 0.01 + (1 - eased) * still),
      mass: 1,
    }
  }
  if (!(weight.stiffness > 0 && weight.damping > 0 && weight.mass > 0))
    throw refuse(c, node, CODE, 'A spring needs a stiffness, a damping and a mass above zero')
  const clamps = given.get('overshootClamping')
  const clamped = clamps ? evaluate(clamps, c.checker) : false
  if (typeof clamped !== 'boolean')
    throw refuse(c, clamps!, CODE, 'overshootClamping is true or false')
  return {
    kind: 'spring',
    ...weight,
    ...(velocity !== undefined && velocity !== 0 && { velocity }),
    ...(clamped && { clamped }),
  }
}

const SPRUNG = new Set([
  'toValue',
  'delay',
  'tension',
  'friction',
  'speed',
  'bounciness',
  'stiffness',
  'damping',
  'mass',
  'velocity',
  'overshootClamping',
])

const TIMED = new Set(['toValue', 'delay', 'duration', 'easing'])

const LISTED = 'takes its animations written out in an array, as [first, second]'

/** The animation that an expression makes, with the animations it is made of. */
export function composition(
  node: ts.Expression,
  bindings: ReactBindings,
  c: Context,
  depth = 0,
): Step | undefined {
  const written = unwrapped(node)
  if (ts.isIdentifier(written)) {
    if (depth > 16) return undefined
    const named = bindings.lookup(bindings.composed, written)
    if (named) return named.within(() => composition(named.node, bindings, c, depth + 1))
    const declared = bindings.symbol(written)?.valueDeclaration
    const initial =
      declared &&
      ts.isVariableDeclaration(declared) &&
      ts.isVariableDeclarationList(declared.parent) &&
      declared.parent.flags & ts.NodeFlags.Const
        ? declared.initializer
        : undefined
    return initial && isAnimation(initial, c)
      ? composition(initial, bindings, c, depth + 1)
      : undefined
  }
  if (!ts.isCallExpression(written)) return undefined
  const kind = partOf(written.expression, 'Animated', c.checker)
  if (kind === undefined || !ANIMATIONS.has(kind)) return undefined
  const fail = (message: string, at: ts.Node = written) => refuse(c, at, CODE, message)
  const [first, second, ...others] = written.arguments
  const inner = (each: ts.Expression): Step => {
    const step = composition(each, bindings, c, depth + 1)
    if (!step) throw fail(`Animated.${kind} holds animations, as Animated.timing gives`, each)
    return step
  }
  const listed = (list: ts.Expression | undefined): Step[] => {
    const array = list && unwrapped(list)
    if (!array || !ts.isArrayLiteralExpression(array) || array.elements.some(ts.isSpreadElement))
      throw fail(`Animated.${kind} ${LISTED}`, list ?? written)
    return array.elements.map(inner)
  }
  if (kind === 'decay') throw fail('Animated.decay is not supported yet')
  if (kind === 'delay') {
    if (!first || second) throw fail('Animated.delay takes a time in milliseconds')
    return { kind: 'wait', node: written, time: first }
  }
  if (kind === 'sequence') {
    if (second) throw fail(`Animated.sequence ${LISTED}`)
    return { kind, node: written, steps: listed(first) }
  }
  if (kind === 'parallel') {
    const together = second ? fields(second, c)?.get('stopTogether') : undefined
    if (others.length || (together && evaluate(together, c.checker) !== true))
      throw fail('The animations of Animated.parallel stop together, for now')
    return { kind, node: written, steps: listed(first) }
  }
  if (kind === 'stagger') {
    if (!first || others.length) throw fail(`Animated.stagger takes a time and ${LISTED}`)
    return { kind, node: written, time: first, steps: listed(second) }
  }
  if (kind === 'loop') {
    if (!first || others.length) throw fail('Animated.loop takes one animation')
    const given = second ? fields(second, c) : new Map<string, ts.Expression>()
    if (!given) throw fail('Animated.loop takes its options written out', second)
    let turns: number | undefined
    let resets = true
    for (const [name, value] of given) {
      const known = evaluate(value, c.checker)
      if (name === 'iterations' && typeof known === 'number' && Number.isInteger(known))
        turns = known < 0 ? undefined : known
      else if (name === 'resetBeforeIteration' && typeof known === 'boolean') resets = known
      else if (!TUNED.has(name))
        throw fail(
          name === 'iterations' || name === 'resetBeforeIteration'
            ? `${name} is known before the app runs`
            : `${name} is not supported in Animated.loop yet`,
          value,
        )
    }
    return { kind, node: written, step: inner(first), turns, resets }
  }
  const value = first && bindings.movedValue(unwrapped(first))
  if (!value)
    throw fail(
      `Animated.${kind} moves an Animated.Value that the component keeps, as useRef(new Animated.Value(0)).current`,
      first ?? written,
    )
  const given = second && !others.length ? fields(second, c) : undefined
  const to = given?.get('toValue')
  if (!given || !to)
    throw fail(`Animated.${kind} takes where it goes, as { toValue: 1 }`, second ?? written)
  if (isMapping(to, bindings, c))
    throw fail('toValue is a number: following another Animated.Value is not supported yet', to)
  const known = kind === 'spring' ? SPRUNG : TIMED
  for (const [name, at] of given) {
    if (known.has(name) || TUNED.has(name)) continue
    throw fail(`${name} is not supported in Animated.${kind} yet`, at)
  }
  const duration = given.get('duration')
  const eased = given.get('easing')
  return {
    kind: 'move',
    node: written,
    value,
    to,
    curve:
      kind === 'spring'
        ? { kind: 'spring', spring: spring(given, written, c) }
        : {
            kind: 'tween',
            duration,
            easing: eased ? easing(eased, c) : { shape: EASE, side: 'inOut' },
          },
    delay: given.get('delay'),
  }
}

/** The numbers an animation moves, each once, in the order it gets to them. */
function targets(step: Step): Moved[] {
  const found = new Map<string, Moved>()
  const visit = (each: Step): void => {
    if (each.kind === 'move')
      found.set(each.value.state.name, found.get(each.value.state.name) ?? each.value)
    else if (each.kind === 'loop') visit(each.step)
    else if (each.kind !== 'wait') each.steps.forEach(visit)
  }
  visit(step)
  return [...found.values()]
}

/**
 * The numbers that `reset` of an animation puts back where they started, which is what
 * `Animated.loop` does before each turn: a sequence puts back what its first step moves, and
 * `Animated.stagger`, which waits first, nothing.
 */
function restarted(step: Step): Moved[] {
  switch (step.kind) {
    case 'move':
      return [step.value]
    case 'wait':
    case 'stagger':
      return []
    case 'sequence':
      return step.steps[0] ? restarted(step.steps[0]) : []
    case 'parallel': {
      const found = new Map(step.steps.flatMap(restarted).map((each) => [each.state.name, each]))
      return [...found.values()]
    }
    case 'loop':
      return restarted(step.step)
  }
}

const amount = (node: ts.Expression, c: Context): ir.Expression =>
  conform(lowerExpression(node, c, DOUBLE), DOUBLE, node, c)

function stilled(values: Moved[], span: ir.Span): ir.Statement[] {
  return values.length
    ? [{ kind: 'still', targets: values.map(({ state }) => ({ ...state })), span }]
    : []
}

function put(value: Moved, to: ir.Expression, span: ir.Span): ir.Statement {
  return { kind: 'assign', operator: '=', target: { ...value.state }, value: to, span }
}

function restart(values: Moved[], c: Context, span: ir.Span): ir.Statement[] {
  return [
    ...stilled(values, span),
    ...values.map((value) => put(value, amount(value.initial, c), span)),
  ]
}

/** Whether statements wait for anything, which a loop that goes round forever has to. */
function waits(body: ir.Statement[]): boolean {
  let found = false
  ir.visitStatements(body, {
    statement(node) {
      if (node.kind === 'animate' || node.kind === 'sleep') found = true
    },
  })
  return found
}

/** What a motion does to run an animation: `near` is the number that it is about to move. */
function run(step: Step, c: Context, near: Moved | undefined, depth = 0): ir.Statement[] {
  const span = c.span(step.node)
  const wait = (time: ir.Expression, heeded: Moved | undefined): ir.Statement => ({
    kind: 'sleep',
    delay: time,
    moving: heeded ? [{ ...heeded.state }] : [],
    span,
  })
  switch (step.kind) {
    case 'wait':
      return [wait(amount(step.time, c), near)]
    case 'move': {
      const target = { ...step.value.state }
      const held: ir.Statement[] = step.delay
        ? [
            {
              kind: 'animate',
              target,
              to: { ...target },
              curve: { kind: 'tween', duration: amount(step.delay, c), easing: LINEAR },
              span,
            },
          ]
        : []
      const { curve } = step
      const moved: ir.Animate = {
        kind: 'animate',
        target: { ...target },
        to: amount(step.to, c),
        curve:
          curve.kind === 'spring'
            ? curve.spring
            : {
                kind: 'tween',
                duration: curve.duration ? amount(curve.duration, c) : number(500),
                easing: curve.easing,
              },
        span,
      }
      return [...held, moved]
    }
    case 'sequence':
      return step.steps.flatMap((each, at) => {
        const next = step.steps.slice(at + 1).flatMap(targets)[0]
        const before = step.steps.slice(0, at).flatMap(targets).at(-1)
        return run(each, c, next ?? before ?? near, depth)
      })
    case 'parallel':
      return step.steps.length
        ? [{ kind: 'atOnce', bodies: step.steps.map((each) => run(each, c, near, depth)), span }]
        : []
    case 'stagger': {
      const time = amount(step.time, c)
      const bodies = step.steps.map((each, at) => [
        ...(at > 0 ? [wait(combined('*', time, number(at)), targets(each)[0] ?? near)] : []),
        ...run(each, c, near, depth),
      ])
      return bodies.length ? [{ kind: 'atOnce', bodies, span }] : []
    }
    case 'loop': {
      const body = [
        ...(step.resets ? restart(restarted(step.step), c, span) : []),
        ...run(step.step, c, near, depth + 1),
      ]
      if (!waits(body))
        throw refuse(c, step.node, CODE, 'Animated.loop needs an animation that takes time')
      if (step.turns === undefined) return [{ kind: 'while', condition: TRUE, body, span }]
      const turn: ir.LocalReference = { kind: 'local', name: `mvTurn${depth || ''}`, type: DOUBLE }
      return [
        {
          kind: 'loop',
          variable: {
            kind: 'let',
            name: turn.name,
            type: DOUBLE,
            value: ZERO,
            mutable: true,
            span,
          },
          condition: compared('<', turn, number(step.turns)),
          step: { kind: 'assign', operator: '+=', target: { ...turn }, value: ONE, span },
          body,
          span,
        },
      ]
    }
  }
}

/** What runs once an animation that was started has ended: `({ finished }) => { … }`. */
function ended(callback: ts.Expression, c: Context): NonNullable<ir.Motion['ended']> {
  const written = unwrapped(callback)
  const span = c.span(callback)
  if (!(ts.isArrowFunction(written) || ts.isFunctionExpression(written))) {
    const called = namedFunction(written, c)
    if (!called || called.parameters.length || called.async)
      throw refuse(
        c,
        callback,
        CODE,
        'start takes a function written in place, or one of the component without parameters',
      )
    return {
      body: [
        {
          kind: 'call',
          function: called.name,
          ...(called.shared && { shared: true as const }),
          arguments: [],
          span,
        },
      ],
    }
  }
  const [parameter, ...others] = written.parameters
  const isAsync = written.modifiers?.some((each) => each.kind === ts.SyntaxKind.AsyncKeyword)
  const [taken, ...rest] =
    parameter && ts.isObjectBindingPattern(parameter.name) ? parameter.name.elements : []
  const finished =
    taken &&
    !rest.length &&
    ts.isIdentifier(taken.name) &&
    !taken.initializer &&
    !taken.dotDotDotToken &&
    (taken.propertyName ?? taken.name).getText() === 'finished'
      ? taken.name
      : undefined
  if (others.length || isAsync || written.asteriskToken || (parameter && !finished))
    throw refuse(
      c,
      callback,
      CODE,
      'What runs when an animation ends takes nothing, or whether it finished as ({ finished })',
    )
  if (finished) declareLocal(c, finished, BOOLEAN)
  return {
    ...(finished && { finished: finished.text }),
    body: lowerBody(written.body, { ...c, result: undefined, async: false }),
  }
}

const LISTENED = new Set([
  'addListener',
  'removeListener',
  'removeAllListeners',
  'setOffset',
  'flattenOffset',
  'extractOffset',
])

/**
 * What a call that starts, stops or resets an animation does, and what `setValue` and
 * `stopAnimation` do to the number they are called on. Undefined for any other call.
 */
export function animatedUpdates(
  node: ts.Expression,
  bindings: ReactBindings,
  c: Context,
): ir.Statement[] | undefined {
  const call = unwrapped(node)
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression))
    return undefined
  const method = call.expression.name.text
  const receiver = unwrapped(call.expression.expression)
  const span = c.span(node)
  const [first, ...others] = call.arguments
  const value = bindings.movedValue(receiver)
  if (value) {
    if (method === 'setValue' && first && !others.length)
      return [...stilled([value], span), put(value, amount(first, c), span)]
    if (method === 'stopAnimation' && !first) return stilled([value], span)
    if (method === 'resetAnimation' && !first) return restart([value], c, span)
    throw refuse(
      c,
      call,
      CODE,
      LISTENED.has(method)
        ? `${method} is not supported yet: a number that is moved is read where a view shows it`
        : `${method} of an Animated.Value is not supported this way yet: it takes setValue(number), stopAnimation() and resetAnimation()`,
    )
  }
  if (!['start', 'stop', 'reset'].includes(method)) return undefined
  const step = composition(receiver, bindings, c)
  if (!step) return undefined
  if (method === 'start') {
    if (others.length) throw refuse(c, call, CODE, 'start takes what runs when the animation ends')
    const body = run(step, c, undefined)
    return [{ kind: 'motion', body, ...(first && { ended: ended(first, c) }), span }]
  }
  if (first) throw refuse(c, call, CODE, `${method} takes nothing`)
  return method === 'stop' ? stilled(targets(step), span) : restart(restarted(step), c, span)
}

/** Whether a call only stops an animation or a number that is moved, as the cleanup of an effect does. */
export function stopsMotion(call: ts.CallExpression, bindings: ReactBindings, c: Context): boolean {
  if (!ts.isPropertyAccessExpression(call.expression) || call.arguments.length) return false
  const method = call.expression.name.text
  const receiver = unwrapped(call.expression.expression)
  if (method === 'stopAnimation') return bindings.movedValue(receiver) !== undefined
  if (method !== 'stop') return false
  if (isAnimation(receiver, c)) return true
  if (!ts.isIdentifier(receiver)) return false
  if (bindings.lookup(bindings.composed, receiver)) return true
  const declared = bindings.symbol(receiver)?.valueDeclaration
  return (
    !!declared &&
    ts.isVariableDeclaration(declared) &&
    !!declared.initializer &&
    isAnimation(declared.initializer, c)
  )
}
