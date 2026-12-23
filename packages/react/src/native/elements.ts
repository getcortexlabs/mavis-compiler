import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  declareLocal,
  inlineFunction,
  lowerExpression,
  soleResult,
  type Context,
  lowerCondition,
} from '@getcortexlabs/mavis-compiler-typescript'
import type { Attribute, Element, Event, Node } from '@getcortexlabs/mavis-compiler-ui'
import { dirname, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { imported, type ReactBindings, type Renderer } from '../bindings.js'
import { initializerOf, unwrapped } from './static.js'
import { pressedName, readStyle, type Defaults } from './styles.js'

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement

/** What reads the rest of the JSX that an element of React Native is written in. */
export interface JsxReader {
  context: Context
  bindings: ReactBindings
  fail(node: ts.Node, message: string, code?: string): never
  given(attribute: ts.JsxAttribute): ts.Expression | undefined
  value(attribute: ts.JsxAttribute): ir.Expression
  action(node: ts.Expression, parameters: ir.Parameter[]): Pick<ir.Handler, 'parameters' | 'body'>
  model(value: ts.JsxAttribute, change: ts.JsxAttribute): Element['model']
  children(kids: readonly ts.JsxChild[]): Node[]
  captions(kids: readonly ts.JsxChild[]): ir.Expression[]
  nodes(expression: ts.Expression, key?: (value: ir.Expression) => void): Node[]
}

const TEXT: Defaults = { fontSize: 14, color: '#000000', textWrap: true }
const FIELD: Defaults = { fontSize: 14, color: '#000000' }
/** A ScrollView takes the room that is left, and shrinks to it. */
const VIEWPORT: Defaults = { flexGrow: 1 }

/** Elements that only hold what is inside them, as the providers of libraries do. */
const HOLDERS = new Set(['SafeAreaProvider', 'GestureHandlerRootView'])

const VIEWS = new Set(['View', 'SafeAreaView', 'KeyboardAvoidingView'])

const TOUCHABLES = new Set([
  'Pressable',
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
])

/** Props that tune React Native, or how a control looks that the platform draws its own way. */
const TUNING: Readonly<Record<string, ReadonlySet<string>>> = Object.fromEntries(
  Object.entries({
    View: 'collapsable needsOffscreenAlphaCompositing shouldRasterizeIOS',
    SafeAreaView: 'edges mode',
    KeyboardAvoidingView: 'behavior keyboardVerticalOffset enabled',
    Text: 'suppressHighlighting textBreakStrategy lineBreakStrategyIOS',
    Pressable: 'android_ripple hitSlop pressRetentionOffset android_disableSound',
    TouchableOpacity: 'activeOpacity hitSlop',
    TouchableHighlight: 'activeOpacity underlayColor hitSlop',
    TouchableWithoutFeedback: 'hitSlop',
    TextInput: 'underlineColorAndroid selectionColor cursorColor clearButtonMode textContentType',
    Switch: 'trackColor thumbColor ios_backgroundColor',
    ActivityIndicator: 'size color hidesWhenStopped',
    Modal:
      'statusBarTranslucent navigationBarTranslucent hardwareAccelerated supportedOrientations',
    Image: 'fadeDuration resizeMethod progressiveRenderingEnabled',
    ScrollView:
      'keyboardShouldPersistTaps keyboardDismissMode bounces overScrollMode decelerationRate removeClippedSubviews contentInsetAdjustmentBehavior automaticallyAdjustKeyboardInsets nestedScrollEnabled',
    FlatList:
      'keyboardShouldPersistTaps keyboardDismissMode bounces overScrollMode decelerationRate removeClippedSubviews contentInsetAdjustmentBehavior nestedScrollEnabled initialNumToRender maxToRenderPerBatch windowSize updateCellsBatchingPeriod getItemLayout onEndReachedThreshold extraData showsVerticalScrollIndicator',
  }).map(([tag, props]) => [tag, new Set(props.split(' '))]),
)

const KEYBOARDS: Readonly<Record<string, string>> = {
  default: 'text',
  'email-address': 'email',
  numeric: 'decimal',
  'number-pad': 'number',
  'decimal-pad': 'decimal',
}

/** The props of an element that is read, each taken once. What is left is not supported. */
export class Props {
  private readonly left: Map<string, ts.JsxAttribute>

  constructor(
    readonly tag: string,
    written: readonly ts.JsxAttribute[],
    private readonly jsx: JsxReader,
  ) {
    this.left = new Map(written.map((attribute) => [attribute.name.getText(), attribute]))
    for (const name of TUNING[tag] ?? []) this.left.delete(name)
  }

  take(name: string): ts.JsxAttribute | undefined {
    const found = this.left.get(name)
    this.left.delete(name)
    return found
  }

  expression(name: string): ts.Expression | undefined {
    const found = this.take(name)
    return found && this.jsx.given(found)
  }

  /** A prop with a value written out: what it is, or `true` where it only has its name. */
  literal(name: string): string | boolean | number | undefined {
    const found = this.take(name)
    if (!found) return undefined
    const value = this.jsx.value(found)
    if (value.kind === 'literal') return value.value as string | boolean | number
    return this.jsx.fail(found, `${name} has to be written out for now`, 'unsupported-value')
  }

  attribute(name: string, as = name): Attribute[] {
    const found = this.take(name)
    if (!found) return []
    return [
      {
        name: as,
        value: this.jsx.value(found),
        span: this.jsx.context.span(found),
        written: name,
      },
    ]
  }

  event(name: string, as: string): Event[] {
    const found = this.take(name)
    const given = found && this.jsx.given(found)
    if (!found || !given) return []
    const { parameters, body } = this.jsx.action(given, [])
    return [{ name: as, parameters, action: body, span: this.jsx.context.span(found) }]
  }

  finish(): void {
    for (const [name, attribute] of this.left)
      this.jsx.context.diagnostics.push({
        code: 'unknown-attribute',
        message: `${name} is not supported on ${this.tag} yet`,
        span: this.jsx.context.span(attribute),
      })
  }
}

const COVER = 'cover'

/** Whether a node is a Modal, or shows nothing but Modals. */
export function covers(node: Node): boolean {
  if (node.kind === 'element') return node.flexes === true && node.tag === COVER
  if (node.kind === 'when') {
    const shown = [...node.then, ...node.else]
    return shown.length > 0 && shown.every(covers)
  }
  return node.kind === 'each' && node.children.length > 0 && node.children.every(covers)
}

/**
 * The one root of a component that returns a View with Modals beside it: a Modal is shown over
 * the screen wherever it is written, so the View holds them. Undefined for anything else.
 */
export function rootWithModals(roots: readonly Node[]): Node | undefined {
  const others = roots.filter((each) => !covers(each))
  const [root] = others
  if (others.length !== 1 || others.length === roots.length) return undefined
  if (root?.kind !== 'element' || !root.flexes || root.tag !== 'flex') return undefined
  return { ...root, children: [...root.children, ...roots.filter(covers)] }
}

export function nativeElement(
  name: string,
  node: Tag,
  written: readonly ts.JsxAttribute[],
  kids: readonly ts.JsxChild[],
  jsx: JsxReader,
): Node[] {
  const { context: c } = jsx
  const span = c.span(node)
  if (name === 'StatusBar') return []
  if (HOLDERS.has(name)) return jsx.children(kids)
  const props = new Props(name, written, jsx)
  const style = (of = 'style', defaults?: Defaults) =>
    readStyle([props.expression(of)], c, node, defaults)
  const element = (
    tag: string,
    attributes: Attribute[],
    more: Partial<Element> = {},
    as = name,
  ): Element => ({
    kind: 'element',
    flexes: true,
    tag,
    written: as,
    attributes,
    events: [],
    model: undefined,
    children: [],
    span,
    ...more,
  })
  const finished = (nodes: Node[]) => {
    props.finish()
    return nodes
  }

  if (VIEWS.has(name))
    return finished([
      element('flex', [...style(), ...access(props, jsx)], { children: jsx.children(kids) }),
    ])

  if (TOUCHABLES.has(name)) {
    const { children, pressed } = pressable(node, kids, jsx)
    if (pressed) c.aliases = new Map([...(c.aliases ?? []), [pressed, FALSE]])
    return finished([
      element(
        'Pressable',
        [...style(), ...props.attribute('disabled'), ...access(props, jsx, 'button')],
        { events: props.event('onPress', 'click'), children: children() },
      ),
    ])
  }

  if (name === 'Text') {
    const attributes = style('style', TEXT)
    const lines = props.attribute('numberOfLines', 'lines')
    const cut = props.literal('ellipsizeMode')
    if (cut !== undefined && cut !== 'tail')
      jsx.fail(node, `ellipsizeMode="${cut}" is not supported yet`, 'unsupported-value')
    if (props.literal('allowFontScaling') === false)
      attributes.push({ name: 'textSizeAdjust', value: ir.text('none'), span })
    const events = props.event('onPress', 'click')
    const said = access(props, jsx)
    const text = ir.interpolate(texts(kids, jsx))
    attributes.push({ name: 'text', value: text, span }, ...lines)
    if (events.length === 0) return finished([element('Text', [...attributes, ...said])])
    const isPlaced = ({ name }: Attribute) => ['grows', 'whole', 'alignSelf'].includes(name)
    return finished([
      element('Pressable', [...attributes.filter(isPlaced), ...said], {
        events,
        children: [
          element(
            'Text',
            attributes.filter((attribute) => !isPlaced(attribute)),
          ),
        ],
      }),
    ])
  }

  if (name === 'Button')
    return finished([
      element(
        'Button',
        [
          ...props.attribute('title', 'text'),
          ...props.attribute('color'),
          ...props.attribute('disabled'),
          ...access(props, jsx, 'button'),
        ],
        { events: props.event('onPress', 'click') },
      ),
    ])

  if (name === 'TextInput') return finished([field(props, node, jsx, element, style)])

  if (name === 'Switch') {
    const model = controlled(props, 'value', 'onValueChange', node, jsx)
    return finished([
      element('Toggle', [...style(), ...props.attribute('disabled'), ...access(props, jsx)], {
        model,
      }),
    ])
  }

  if (name === 'Modal') {
    const visible = props.expression('visible')
    const shows = props.literal('presentationStyle')
    if (shows !== undefined && shows !== 'fullScreen' && shows !== 'overFullScreen')
      jsx.fail(
        node,
        `presentationStyle="${shows}" is not supported yet: a Modal is shown over the whole screen`,
        'unsupported-value',
      )
    const arrives = props.literal('animationType') ?? 'none'
    if (arrives !== 'none' && arrives !== 'slide' && arrives !== 'fade')
      jsx.fail(node, 'animationType takes none, slide or fade', 'unsupported-value')
    const attribute = (as: string, value: ir.Expression): Attribute => ({ name: as, value, span })
    const told = (as: string, value: string | boolean) => attribute(as, ir.text(String(value)))
    const held = element('flex', [told('grows', true), told('whole', 'width height')], {
      children: jsx.children(kids),
    })
    return finished([
      element(
        COVER,
        [
          ...(visible ? [attribute('open', lowerCondition(visible, c))] : []),
          told('clear', props.literal('transparent') === true),
          told('arrives', arrives),
        ],
        { children: [held], events: props.event('onRequestClose', 'dismiss') },
      ),
    ])
  }

  if (name === 'ActivityIndicator') {
    const animating = props.take('animating')
    const shown = element('Progress', [...style(), ...access(props, jsx)])
    if (!animating) return finished([shown])
    const condition = jsx.value(animating)
    if (condition.kind === 'literal') return finished(condition.value === false ? [] : [shown])
    return finished([{ kind: 'when', condition, then: [shown], else: [], span }])
  }

  if (name === 'Image') {
    const fit = { cover: 'cover', contain: 'contain' }[
      String(props.literal('resizeMode') ?? 'cover')
    ]
    if (!fit) jsx.fail(node, 'resizeMode takes cover or contain for now', 'unsupported-image')
    const label = [
      ...props.attribute('alt'),
      ...props.attribute('accessibilityLabel', 'alt'),
    ].slice(0, 1)
    const source = props.expression('source')
    if (!source) return jsx.fail(node, 'An Image needs a source', 'unsupported-image')
    return finished([
      element('Image', [
        ...style(),
        { name: 'src', value: picture(source, jsx), span: c.span(source) },
        { name: 'fit', value: ir.text(fit!), span },
        ...(label.length
          ? label
          : [{ name: 'decorative', value: ir.text('true'), span } satisfies Attribute]),
        ...access(props, jsx, 'image'),
      ]),
    ])
  }

  if (name === 'ScrollView') {
    const isAcross = props.literal('horizontal') === true
    const bars = [
      ...props.attribute('showsVerticalScrollIndicator', 'scrollBarIndicatorVisible'),
      ...props.attribute('showsHorizontalScrollIndicator', 'scrollBarIndicatorVisible'),
    ].slice(0, 1)
    const content = readStyle(
      [props.expression('contentContainerStyle')],
      c,
      node,
      isAcross ? { flexDirection: 'row' } : {},
    )
    return finished([
      element(
        'Scroll',
        [
          ...style('style', VIEWPORT),
          { name: 'axis', value: ir.text(isAcross ? 'horizontal' : 'vertical'), span },
          ...bars,
          ...access(props, jsx),
        ],
        { children: [element('flex', content, { children: jsx.children(kids) })] },
      ),
    ])
  }

  if (name === 'FlatList') return finished(list(props, node, jsx, element, style))

  return jsx.fail(node.tagName, `<${name}> of React Native is not supported yet`, 'unknown-element')
}

const FALSE: ir.Expression = { kind: 'literal', value: false, type: { kind: 'boolean' } }

type Make = (tag: string, attributes: Attribute[], more?: Partial<Element>, as?: string) => Element
type Styled = (of?: string, defaults?: Defaults) => Attribute[]

/** What a Pressable holds, which it may be given by a function of whether it is pressed. */
function pressable(node: Tag, kids: readonly ts.JsxChild[], jsx: JsxReader) {
  const written = kids.filter((kid) => !ts.isJsxText(kid) || !kid.containsOnlyTriviaWhiteSpaces)
  const [only, ...others] = written
  const given = only && ts.isJsxExpression(only) ? only.expression : undefined
  const fn = given && others.length === 0 ? inlineFunction(unwrapped(given)) : undefined
  if (!fn) return { children: () => jsx.children(kids), pressed: undefined }
  const result = soleResult(fn)
  if (!result) return jsx.fail(node, 'What a Pressable holds is one expression', 'unsupported-jsx')
  return {
    children: () => jsx.nodes(unwrapped(result)),
    pressed: pressedName(fn, jsx.context.checker),
  }
}

/** The texts of a Text, and of the plain Texts inside it. */
function texts(kids: readonly ts.JsxChild[], jsx: JsxReader): ir.Expression[] {
  return kids.flatMap((kid) => {
    const inner = ts.isJsxElement(kid) ? kid.openingElement : undefined
    const origin = inner && imported(inner.tagName, jsx.context.checker)
    if (!inner || origin?.name !== 'Text') return jsx.captions([kid])
    if (inner.attributes.properties.length > 0)
      return jsx.fail(
        inner,
        'A Text inside another takes the style of the one that holds it for now',
        'unsupported-jsx',
      )
    return texts((kid as ts.JsxElement).children, jsx)
  })
}

/** What VoiceOver and TalkBack read. `role` is what the element says it is by itself. */
export function access(props: Props, jsx: JsxReader, role?: string): Attribute[] {
  const written = [
    ...props.attribute('testID', 'id'),
    ...props.attribute('accessibilityLabel'),
    ...props.attribute('aria-label', 'accessibilityLabel'),
    ...props.attribute('accessibilityHint'),
    ...props.attribute('accessibilityElementsHidden', 'accessibilityHidden'),
    ...props.attribute('aria-hidden', 'accessibilityHidden'),
  ]
  const accessible = props.attribute('accessible')
  if (role === undefined) written.push(...accessible)
  for (const name of ['accessibilityRole', 'role']) {
    const [given] = props.attribute(name, 'accessibilityRole')
    const says = given?.value.kind === 'literal' ? given.value.value : undefined
    if (!given || says === role || says === 'none' || says === 'text') continue
    written.push(given)
  }
  return written
}

function controlled(
  props: Props,
  value: string,
  change: string,
  node: Tag,
  jsx: JsxReader,
): Element['model'] {
  const read = props.take(value)
  const changed = props.take(change)
  if (!read || !changed)
    return jsx.fail(node, `${props.tag} needs ${value} and ${change}`, 'missing-model')
  return jsx.model(read, changed)
}

function field(props: Props, node: Tag, jsx: JsxReader, make: Make, style: Styled): Element {
  const model = controlled(props, 'value', 'onChangeText', node, jsx)
  const { context: c } = jsx
  const span = c.span(node)
  const isTall = props.literal('multiline') === true
  const attributes = [
    ...style('style', FIELD),
    ...props.attribute('placeholder'),
    ...props.attribute('placeholderTextColor', 'placeholderColor'),
    ...props.attribute('maxLength'),
  ]
  const lines = props.attribute('numberOfLines', 'minLines')
  if (isTall)
    attributes.push(...(lines.length ? lines : [{ name: 'minLines', value: ir.text('1'), span }]))
  const isSecret = props.attribute('secureTextEntry', 'secure')
  attributes.push(...isSecret)
  const keyboard = props.literal('keyboardType') ?? props.literal('inputMode')
  if (keyboard !== undefined) {
    const known = KEYBOARDS[String(keyboard)]
    if (!known)
      jsx.fail(node, `keyboardType="${keyboard}" is not supported yet`, 'unsupported-value')
    if (!isTall) attributes.push({ name: 'keyboard', value: ir.text(known!), span })
  }
  const key = props.literal('returnKeyType') ?? props.literal('enterKeyHint')
  if (key !== undefined && key !== 'default')
    attributes.push({ name: 'submitLabel', value: ir.text(String(key)), span })
  const isRaw = isSecret.length > 0 || keyboard === 'email-address'
  for (const [name, usual] of [
    ['autoCapitalize', isRaw ? 'none' : 'sentences'],
    ['autoCorrect', !isRaw],
    ['editable', true],
  ] as const) {
    const given = props.literal(name)
    if (given !== undefined && given !== usual)
      jsx.fail(
        node,
        `${name}={${JSON.stringify(given)}} is not supported here yet`,
        'unsupported-value',
      )
  }
  props.take('autoComplete')
  return make(isTall ? 'TextArea' : 'Input', [...attributes, ...access(props, jsx)], {
    model,
    events: [
      ...props.event('onSubmitEditing', 'submit'),
      ...props.event('onFocus', 'focus'),
      ...props.event('onBlur', 'blur'),
    ],
  })
}

/** The address of a picture, or the path of one in the project from the file that shows it. */
function picture(source: ts.Expression, jsx: JsxReader): ir.Expression {
  const { context: c } = jsx
  const node = unwrapped(source)
  const here = dirname(source.getSourceFile().fileName)
  const local = (specifier: string, from: ts.Node) => {
    const path = relative(here, resolve(dirname(from.getSourceFile().fileName), specifier))
    return ir.text(path.split(sep).join('/'))
  }
  if (ts.isObjectLiteralExpression(node)) {
    const [uri, ...others] = node.properties
    if (uri && ts.isPropertyAssignment(uri) && uri.name.getText() === 'uri' && !others.length)
      return lowerExpression(uri.initializer, c)
    if (uri && ts.isShorthandPropertyAssignment(uri) && !others.length)
      return lowerExpression(uri.name, c)
  }
  if (ts.isCallExpression(node) && node.expression.getText() === 'require') {
    const [path] = node.arguments
    if (path && ts.isStringLiteral(path) && path.text.startsWith('.')) return local(path.text, node)
  }
  if (ts.isIdentifier(node)) {
    const declared = c.checker.getSymbolAtLocation(node)?.declarations?.[0]
    if (declared && ts.isImportClause(declared)) {
      const from = declared.parent.moduleSpecifier
      if (ts.isStringLiteral(from) && from.text.startsWith('.')) return local(from.text, from)
    }
    const constant = initializerOf(node, c.checker)
    if (constant) return picture(constant, jsx)
  }
  return jsx.fail(
    source,
    "An Image shows require('./photo.png'), a picture imported from the project or { uri: address }",
    'unsupported-image',
  )
}

/** What a function returns, when returning is all that it does. */
export function returned(fn: Renderer): ts.Expression | undefined {
  if (!ts.isFunctionDeclaration(fn)) return soleResult(fn)
  const [only, ...others] = fn.body?.statements ?? []
  return only && ts.isReturnStatement(only) && !others.length ? only.expression : undefined
}

const LIST = 'A FlatList takes renderItem as ({ item, index }) => <Row />'

/** A FlatList as the native lazy list, and what it shows in its place while it has no rows. */
function list(props: Props, node: Tag, jsx: JsxReader, make: Make, style: Styled): Node[] {
  const { context: c, bindings } = jsx
  const span = c.span(node)
  const data = props.expression('data')
  const renders = props.expression('renderItem')
  const fn =
    renders && (bindings.renderer(unwrapped(renders)) ?? inlineFunction(unwrapped(renders)))
  const result = fn && returned(fn)
  const [given, ...extra] = fn?.parameters ?? []
  if (
    !data ||
    !fn ||
    !result ||
    extra.length > 0 ||
    (given && !ts.isObjectBindingPattern(given.name))
  )
    return jsx.fail(renders ?? node, LIST, 'unsupported-loop')
  const items = lowerExpression(data, c)
  if (items.type.kind !== 'array')
    return jsx.fail(data, 'The data of a FlatList is an array', 'unsupported-loop')
  const { element } = items.type
  let item: ir.LocalReference = { kind: 'local', name: 'item', type: element }
  let index: ir.LocalReference | undefined
  for (const part of given ? (given.name as ts.ObjectBindingPattern).elements : []) {
    const name = (part.propertyName ?? part.name).getText()
    if (!ts.isIdentifier(part.name) || part.initializer || !['item', 'index'].includes(name))
      return jsx.fail(part, LIST, 'unsupported-loop')
    if (name === 'item') item = declareLocal(c, part.name, element)
    else index = declareLocal(c, part.name, { kind: 'integer' })
  }
  const key = identity(props.expression('keyExtractor'), item, jsx)
  if (!key)
    return jsx.fail(
      node,
      'A FlatList needs a keyExtractor that gives a field of the item, as (item) => item.id',
      'unsupported-key',
    )
  const children = jsx.nodes(unwrapped(result))
  const box = style('style', VIEWPORT)
  const content = readStyle([props.expression('contentContainerStyle')], c, node)
  const taken = new Map([
    ['gap', 'contentGap'],
    ['paddingTop', 'contentTop'],
    ['paddingRight', 'contentRight'],
    ['paddingBottom', 'contentBottom'],
    ['paddingLeft', 'contentLeft'],
  ])
  const around = content.flatMap((attribute) => {
    const name = taken.get(attribute.name)
    if (name) return [{ ...attribute, name }]
    if (attribute.name === 'grows') return []
    c.diagnostics.push({
      code: 'unsupported-style',
      message: `${attribute.written ?? attribute.name} is not supported on the contentContainerStyle of a FlatList yet`,
      span: attribute.span,
    })
    return []
  })
  const rows: Node = {
    kind: 'each',
    items,
    item: item.name,
    index: index?.name,
    key,
    children,
    span,
  }
  const shown = make('List', [...box, ...around, ...access(props, jsx)], {
    children: [rows],
    events: props.event('onEndReached', 'endReached'),
  })
  const empty = props.expression('ListEmptyComponent')
  if (!empty) return [shown]
  const none: ir.Expression = {
    kind: 'comparison',
    operator: '==',
    left: { kind: 'length', of: items, type: { kind: 'integer' } },
    right: { kind: 'literal', value: 0, type: { kind: 'integer' } },
    type: { kind: 'boolean' },
  }
  const instead = make('flex', [...box, ...content], { children: jsx.nodes(unwrapped(empty)) })
  return [{ kind: 'when', condition: none, then: [instead], else: [shown], span }]
}

/** What tells a row from the others: a field of its item, whatever text the key makes of it. */
function identity(
  extractor: ts.Expression | undefined,
  item: ir.LocalReference,
  jsx: JsxReader,
): ir.Expression | undefined {
  const { context: c } = jsx
  if (!extractor) {
    if (item.type.kind !== 'object') return undefined
    const fields = c.models.named(item.type.name)?.fields ?? []
    const field = ['key', 'id'].flatMap(
      (name) => fields.find((each) => each.name === name) ?? [],
    )[0]
    return field && { kind: 'member', name: field.name, type: field.type, of: item }
  }
  const fn = inlineFunction(unwrapped(extractor))
  let result = fn && soleResult(fn)
  const [parameter] = fn?.parameters ?? []
  if (!result || !parameter || !ts.isIdentifier(parameter.name)) return undefined
  result = unwrapped(result)
  if (ts.isCallExpression(result)) {
    const { expression, arguments: given } = result
    if (ts.isIdentifier(expression) && expression.text === 'String' && given.length === 1)
      result = given[0]!
    else if (ts.isPropertyAccessExpression(expression) && expression.name.text === 'toString')
      result = expression.expression
  }
  const symbol = c.checker.getSymbolAtLocation(parameter.name)
  const before = c.aliases
  if (symbol) c.aliases = new Map([...(before ?? []), [symbol, item]])
  try {
    return lowerExpression(result, c)
  } finally {
    c.aliases = before
  }
}
