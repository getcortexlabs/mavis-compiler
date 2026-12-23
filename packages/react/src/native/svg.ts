import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { lowerExpression } from '@getcortexlabs/mavis-compiler-typescript'
import type { Attribute, Element, Node } from '@getcortexlabs/mavis-compiler-ui'
import ts from 'typescript'
import { imported } from '../bindings.js'
import { access, Props, type JsxReader } from './elements.js'
import { evaluate, unwrapped } from './static.js'
import { readStyle } from './styles.js'

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement

const CODE = 'unsupported-vector'
const MODULE = 'react-native-svg'
const ROOT = 'Svg'

/** What an element of react-native-svg is in a drawing, where it is drawn. */
const DRAWN: Readonly<Record<string, string>> = {
  Path: 'path',
  Polygon: 'path',
  Polyline: 'path',
  Rect: 'rect',
  Circle: 'circle',
  Ellipse: 'ellipse',
  Line: 'line',
  G: 'group',
  Defs: 'defs',
  LinearGradient: 'linearGradient',
  RadialGradient: 'radialGradient',
  Stop: 'stop',
}

/** What a drawing says of all its shapes, which each of them may say again. */
const PAINT = [
  'color',
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'strokeDasharray',
  'strokeMiterlimit',
  'fillOpacity',
  'strokeOpacity',
  'fillRule',
]

/** Props of an Svg that say nothing of what it draws on a phone. */
const UNSEEN = ['xmlns', 'xmlnsXlink', 'pointerEvents', 'importantForAccessibility', 'focusable']

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i

export const isSvgModule = (from: string): boolean => from === MODULE

/** The element of react-native-svg that a tag names, by the name the package gives it. */
export function svgTag(tag: ts.JsxTagNameExpression, checker: ts.TypeChecker): string | undefined {
  const origin = imported(tag, checker)
  if (origin) return origin.from === MODULE ? origin.name : undefined
  const declared = checker.getSymbolAtLocation(tag)?.declarations?.[0]
  const from = declared && ts.isImportClause(declared) ? declared.parent.moduleSpecifier : undefined
  return from && ts.isStringLiteral(from) && from.text === MODULE ? ROOT : undefined
}

/** The object that a constant is written as, in the component or at the top of a file. */
function writtenObject(
  expression: ts.Expression,
  checker: ts.TypeChecker,
): ts.ObjectLiteralExpression | undefined {
  const node = unwrapped(expression)
  if (!ts.isIdentifier(node)) return undefined
  let symbol = checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declared = symbol?.valueDeclaration
  if (
    !declared ||
    !ts.isVariableDeclaration(declared) ||
    !ts.isVariableDeclarationList(declared.parent) ||
    !(declared.parent.flags & ts.NodeFlags.Const) ||
    !declared.initializer
  )
    return undefined
  const initial = unwrapped(declared.initializer)
  return ts.isObjectLiteralExpression(initial) ? initial : undefined
}

/**
 * Whether a constant of a component is only props that its drawings spread on their shapes, as
 * `const line = { stroke: color, strokeWidth: 2 }` is for `<Path {...line} />`. Such a constant is
 * no value of the component: each shape is given what it holds.
 */
export function isSpreadOnShapes(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  const declared = name.parent
  if (
    !ts.isVariableDeclaration(declared) ||
    !declared.initializer ||
    !ts.isObjectLiteralExpression(unwrapped(declared.initializer))
  )
    return false
  const symbol = checker.getSymbolAtLocation(name)
  const within = ts.findAncestor(name, ts.isFunctionLike) ?? name.getSourceFile()
  let spread = 0
  let other = 0
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== name && node.text === name.text) {
      const parent = node.parent
      const read = ts.isShorthandPropertyAssignment(parent)
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node)
      if (read === symbol) {
        const holder = ts.isParenthesizedExpression(parent) ? parent.parent : parent
        const tag = ts.isJsxSpreadAttribute(holder) ? holder.parent.parent : undefined
        const drawn = tag && svgTag(tag.tagName, checker)
        if (drawn && drawn !== ROOT) spread++
        else other++
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(within)
  return spread > 0 && other === 0
}

interface Given {
  name: string
  /** Missing where a prop is written with only its name. */
  expression: ts.Expression | undefined
  /** Where it is written in the file of the component: the prop, or what spreads it. */
  at: ts.Node
  /** Written in an object that is spread, which may be in another file. */
  spread: boolean
}

/** The props of a shape in their order, with what objects spread on it, the last of a name. */
function givenTo(node: Tag, jsx: JsxReader): Given[] {
  const { context: c } = jsx
  const given = new Map<string, Given>()
  for (const property of node.attributes.properties) {
    if (ts.isJsxAttribute(property)) {
      const name = property.name.getText()
      given.set(name, { name, expression: jsx.given(property), at: property, spread: false })
      continue
    }
    const object = writtenObject(property.expression, c.checker)
    if (!object)
      return jsx.fail(
        property,
        'A shape is given the props of an object that is a constant, written out in the component or at the top of a file',
        CODE,
      )
    for (const member of object.properties) {
      const name =
        (ts.isPropertyAssignment(member) || ts.isShorthandPropertyAssignment(member)) &&
        (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
          ? member.name.text
          : undefined
      if (name === undefined)
        return jsx.fail(property, 'An object spread on a shape names each of its props', CODE)
      const expression = ts.isPropertyAssignment(member)
        ? member.initializer
        : (member.name as ts.Identifier)
      given.set(name, { name, expression, at: property, spread: true })
    }
  }
  given.delete('key')
  return [...given.values()]
}

function known(value: string | number | boolean): ir.Expression {
  if (typeof value === 'string') return ir.text(value)
  return typeof value === 'number'
    ? { kind: 'literal', value, type: { kind: 'double' } }
    : { kind: 'literal', value, type: { kind: 'boolean' } }
}

function lowered({ expression, at, spread, name }: Given, jsx: JsxReader): ir.Expression {
  const { context: c } = jsx
  if (!expression) return known(true)
  if (spread) {
    const value = evaluate(expression, c.checker)
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      return known(value)
    if (expression.getSourceFile() !== at.getSourceFile())
      return jsx.fail(at, `${name} of this object is worked out before the app runs`, CODE)
  }
  return lowerExpression(expression, c)
}

/** The four numbers of a viewBox, written out or in a template. */
function viewBox(written: ts.Expression, jsx: JsxReader): ir.Expression[] {
  const { context: c } = jsx
  const refuse = (): never =>
    jsx.fail(
      written,
      'viewBox is four numbers, written out or in a template, as `0 0 ${width} ${height}`',
      CODE,
    )
  const text = evaluate(written, c.checker)
  const node = unwrapped(written)
  const pieces: (string | ts.Expression)[] =
    typeof text === 'string'
      ? [text]
      : ts.isTemplateExpression(node)
        ? [
            node.head.text,
            ...node.templateSpans.flatMap((span) => [span.expression, span.literal.text]),
          ]
        : refuse()
  const sides: ir.Expression[] = []
  let token: (string | ts.Expression)[] = []
  const close = () => {
    const [only] = token
    if (only === undefined) return
    if (token.length > 1) refuse()
    if (typeof only === 'string') {
      if (!NUMBER.test(only)) refuse()
      sides.push(known(Number(only)))
    } else {
      const value = lowerExpression(only, c)
      if (!ir.isNumeric(value.type)) refuse()
      sides.push(value)
    }
    token = []
  }
  for (const piece of pieces) {
    if (typeof piece !== 'string') {
      token.push(piece)
      continue
    }
    piece.split(/[\s,]+/).forEach((part, index) => {
      if (index > 0) close()
      if (part) token.push(part)
    })
  }
  close()
  return sides.length === 4 ? sides : refuse()
}

/** How a drawing fills a view that is not shaped as it is. */
function fit(written: string | boolean | number, at: ts.Node, jsx: JsxReader): string {
  const [align = '', scale = 'meet', ...more] = String(written).trim().split(/\s+/)
  if (align === 'none' && scale === 'meet' && more.length === 0) return 'stretch'
  if (align === 'xMidYMid' && (scale === 'meet' || scale === 'slice') && more.length === 0)
    return scale
  return jsx.fail(
    at,
    'preserveAspectRatio is none, xMidYMid meet or xMidYMid slice: a drawing stands in the middle of its view',
    CODE,
  )
}

function svg(
  node: Tag,
  written: readonly ts.JsxAttribute[],
  kids: readonly ts.JsxChild[],
  jsx: JsxReader,
): Node[] {
  const { context: c } = jsx
  const props = new Props(ROOT, written, jsx)
  for (const name of UNSEEN) props.take(name)
  const width = props.expression('width')
  const height = props.expression('height')
  const box = props.take('viewBox')
  const boxed = box && jsx.given(box)
  const sides = boxed ? viewBox(boxed, jsx) : []
  const aspect = props.take('preserveAspectRatio')
  const fitted = aspect && writtenOut(aspect, jsx)
  const attribute = (name: string, value: ir.Expression, at: ts.Node): Attribute => ({
    name,
    value,
    span: c.span(at),
  })
  const element: Element = {
    kind: 'element',
    flexes: true,
    tag: 'vector',
    written: ROOT,
    attributes: [
      ...readStyle(
        [props.expression('style')],
        c,
        node,
        width === undefined && height === undefined ? { width: '100%', height: '100%' } : {},
        { width, height, opacity: props.expression('opacity') },
      ),
      ...['boxX', 'boxY', 'boxWidth', 'boxHeight'].flatMap((name, index) =>
        sides[index] ? [attribute(name, sides[index], box!)] : [],
      ),
      ...(aspect && fitted !== undefined
        ? [attribute('fit', ir.text(fit(fitted, aspect, jsx)), aspect)]
        : []),
      ...PAINT.flatMap((name) => props.attribute(name)),
      ...access(props, jsx),
    ],
    events: [],
    model: undefined,
    children: jsx.children(kids),
    span: c.span(node),
  }
  props.finish()
  return [element]
}

function writtenOut(attribute: ts.JsxAttribute, jsx: JsxReader): string | number | boolean {
  const value = jsx.value(attribute)
  if (value.kind === 'literal' && value.value !== null) return value.value
  return jsx.fail(attribute, 'preserveAspectRatio has to be written out', CODE)
}

/** An element of react-native-svg, as the drawing or the part of one that it is. */
export function svgElement(
  name: string,
  node: Tag,
  written: readonly ts.JsxAttribute[],
  kids: readonly ts.JsxChild[],
  jsx: JsxReader,
): Node[] {
  const { context: c } = jsx
  if (name === ROOT) return svg(node, written, kids, jsx)
  const tag = DRAWN[name]
  if (!tag) {
    c.diagnostics.push({
      code: CODE,
      message: `<${name}> of ${MODULE} is not supported yet`,
      span: c.span(node),
    })
    return []
  }
  const attributes: Attribute[] = []
  for (const given of givenTo(node, jsx)) {
    const span = c.span(given.at)
    if (/^on[A-Z]/.test(given.name)) {
      c.diagnostics.push({
        code: CODE,
        message: `${given.name} is not supported on ${name} yet: a drawing takes no touches`,
        span,
      })
      continue
    }
    const value = lowered(given, jsx)
    if (given.name === 'points' && tag === 'path') {
      if (value.type.kind !== 'string')
        return jsx.fail(given.at, 'points is the text of its points, as "0,0 10,0 10,10"', CODE)
      const parts = [ir.text('M'), value, ...(name === 'Polygon' ? [ir.text('Z')] : [])]
      attributes.push({
        name: 'd',
        value: parts.every((part) => part.kind === 'literal')
          ? ir.text(parts.map((part) => (part as ir.Literal).value).join(''))
          : { kind: 'interpolation', parts, type: { kind: 'string' } },
        span,
        written: 'points',
      })
      continue
    }
    if (given.name === 'origin' && tag === 'group') {
      const [x, y = x, ...more] =
        value.kind === 'literal'
          ? String(value.value)
              .trim()
              .split(/[\s,]+/)
          : []
      if (
        x === undefined ||
        y === undefined ||
        more.length > 0 ||
        ![x, y].every((side) => NUMBER.test(side))
      )
        return jsx.fail(given.at, 'origin is two numbers that are written out, as "12, 12"', CODE)
      attributes.push({ name: 'originX', value: known(Number(x)), span, written: 'origin' })
      attributes.push({ name: 'originY', value: known(Number(y)), span, written: 'origin' })
      continue
    }
    attributes.push({ name: given.name, value, span })
  }
  return [
    {
      kind: 'element',
      tag,
      written: name,
      attributes,
      events: [],
      model: undefined,
      children: jsx.children(kids),
      span: c.span(node),
    },
  ]
}
