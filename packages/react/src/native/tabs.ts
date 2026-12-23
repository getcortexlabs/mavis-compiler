import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element, Node } from '@getcortexlabs/mavis-compiler-ui'
import { lowerExpression, refuse, type Context } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { imported } from '../bindings.js'
import { evaluate, unwrapped } from './static.js'

const MODULE = '@react-navigation/bottom-tabs'
const CODE = 'unsupported-navigation'
const BOOLEAN = { kind: 'boolean' } as const
const STRING = { kind: 'string' } as const

/** The bar of React Navigation, as it draws it when an app says nothing of it. */
const BAR = {
  height: 49,
  background: '#FFFFFF',
  line: '#D8D8D8',
  active: '#007AFF',
  inactive: '#8E8E93',
  icon: 24,
  label: 10,
  badge: '#FF3B30',
}

/** Whether a call makes the tabs of React Navigation, as `createBottomTabNavigator()` does. */
export function makesTabs(node: ts.Node | undefined, checker: ts.TypeChecker): boolean {
  if (!node || !ts.isCallExpression(node)) return false
  const origin = imported(node.expression, checker)
  return origin?.from === MODULE && origin.name === 'createBottomTabNavigator'
}

/** The call that made the tabs a name holds, as `Tab` after `const Tab = createBottomTabNavigator()`. */
export function tabsOf(node: ts.Node, checker: ts.TypeChecker): ts.CallExpression | undefined {
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration
  const made =
    declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined
  return made && makesTabs(made, checker) ? (made as ts.CallExpression) : undefined
}

export interface TabsReader {
  context: Context
  /** The views that an expression of JSX shows. */
  nodes(expression: ts.Expression): Node[]
  /** The component that a screen names, shown with nothing given to it. */
  shown(component: ts.Identifier): Node | undefined
  /** A state of the component that shows the tabs, where no store of the app holds it. */
  state(name: string, initial: string, span: ir.Span): ir.StateReference
}

/** The tabs of an app: what holds the open tab of each Navigator, and the Navigator of each screen. */
interface AppTabs {
  states: Map<ts.JsxElement, string>
  byScreen: Map<string, string | null>
  stacked: Set<string>
}

const APPS = new WeakMap<ts.Program, AppTabs>()

/** Every Navigator of tabs that the files of an app write, with the names of its screens. */
function appTabs({ program, checker }: Pick<Context, 'program' | 'checker'>): AppTabs {
  const known = APPS.get(program)
  if (known) return known
  const found: AppTabs = { states: new Map(), byScreen: new Map(), stacked: new Set() }
  const screensOf = (navigator: ts.JsxElement) =>
    navigator.children.flatMap((child) => {
      const name = ts.isJsxSelfClosingElement(child)
        ? child.attributes.properties.find(
            (each): each is ts.JsxAttribute =>
              ts.isJsxAttribute(each) && each.name.getText() === 'name',
          )?.initializer
        : undefined
      return name && ts.isStringLiteral(name) ? [name.text] : []
    })
  const visit = (node: ts.Node): void => {
    const tag = ts.isJsxElement(node) ? node.openingElement.tagName : undefined
    if (
      ts.isJsxElement(node) &&
      tag &&
      ts.isPropertyAccessExpression(tag) &&
      tag.name.text === 'Navigator'
    ) {
      if (tabsOf(tag.expression, checker)) {
        const state = found.states.size === 0 ? 'tab' : `tab${found.states.size + 1}`
        found.states.set(node, state)
        for (const screen of screensOf(node))
          found.byScreen.set(screen, found.byScreen.has(screen) ? null : state)
      } else for (const screen of screensOf(node)) found.stacked.add(screen)
    }
    ts.forEachChild(node, visit)
  }
  for (const file of program.getSourceFiles())
    if (!file.isDeclarationFile && !/[\\/]node_modules[\\/]/.test(file.fileName)) visit(file)
  APPS.set(program, found)
  return found
}

/** The open tab of a Navigator, kept where every screen of the app reaches it. */
function openTab(
  navigator: ts.JsxElement,
  initial: string,
  span: ir.Span,
  reader: TabsReader,
): ir.StateReference {
  const name = appTabs(reader.context).states.get(navigator) ?? 'tab'
  const kept = keptTab(name, span, reader.context)
  if (!kept) return reader.state(name, initial, span)
  kept.initial = ir.text(initial)
  return { kind: 'state', name, store: ir.ROUTER_STORE, type: STRING }
}

/** What the store of routes holds for the open tab of a Navigator, declared the first time it is asked. */
function keptTab(name: string, span: ir.Span, context: Context): ir.State | undefined {
  const store = context.stores?.routerStore(span)
  if (!store) return undefined
  let kept = store.state.find((state) => state.name === name)
  if (!kept) {
    kept = { name, type: STRING, initial: ir.text(''), span }
    store.state.push(kept)
  }
  return kept
}

/**
 * `navigation.navigate('Search')` and `jumpTo('Search')` where `Search` is a tab: the tab that
 * its Navigator opens. Nothing when the name is no tab, which leaves it to the stack.
 */
export function opensTab(
  node: ts.CallExpression,
  method: string,
  context: Context,
): ir.Statement[] | undefined {
  const [screen, ...more] = node.arguments
  if (method !== 'navigate' && method !== 'jumpTo') return undefined
  if (!screen || !ts.isStringLiteralLike(screen)) return undefined
  const tabs = appTabs(context)
  const state = tabs.byScreen.get(screen.text)
  if (state === undefined) return undefined
  const fail = (message: string) => refuse(context, node, CODE, message)
  if (state === null || tabs.stacked.has(screen.text))
    throw fail(
      `${screen.text} names more than one screen of the app: give each screen of a tab a name of its own, so that navigate knows which to open`,
    )
  if (more.length > 0) throw fail(`${screen.text} is a tab, and a tab takes no params for now`)
  if (!keptTab(state, context.span(node), context)) return undefined
  return [
    {
      kind: 'assign',
      target: { kind: 'state', name: state, store: ir.ROUTER_STORE, type: STRING },
      operator: '=',
      value: ir.text(screen.text),
      span: context.span(node),
    },
  ]
}

type Options = Map<string, ts.Expression>

interface Tab {
  name: string
  component: ts.Identifier
  options: Options
  tag: ts.Node
}

/**
 * `<Tab.Navigator>` as the views that React Navigation draws for it: every screen over the others,
 * with only the open one seen and touched, and under them a bar with an icon and a label for
 * each. Every screen is kept as it was left, as React Navigation keeps the ones that were opened.
 */
export function tabsElement(
  navigator: ts.JsxElement,
  tabs: ts.CallExpression,
  reader: TabsReader,
): Node[] {
  const { context } = reader
  const span = context.span(navigator.openingElement)
  const fail = (node: ts.Node, message: string) => refuse(context, node, CODE, message)
  let initial: string | undefined
  let common: Options = new Map()
  let route: ts.Symbol | undefined
  for (const attribute of navigator.openingElement.attributes.properties) {
    const name = ts.isJsxAttribute(attribute) ? attribute.name.getText() : undefined
    const value = ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
    if (name === 'initialRouteName' && value && ts.isStringLiteral(value)) initial = value.text
    else if (name === 'screenOptions' && value && ts.isJsxExpression(value) && value.expression)
      ({ options: common, route } = optionsOf(value.expression, context))
    else
      throw fail(
        attribute,
        'The Navigator of tabs takes initialRouteName and screenOptions for now: a tabBar of its own is not drawn yet',
      )
  }
  const screens: Tab[] = []
  for (const child of navigator.children) {
    if (ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) continue
    const tag = ts.isJsxSelfClosingElement(child) ? child : undefined
    const isScreen =
      tag &&
      ts.isPropertyAccessExpression(tag.tagName) &&
      tag.tagName.name.text === 'Screen' &&
      tabsOf(tag.tagName.expression, context.checker) === tabs
    if (!tag || !isScreen)
      throw fail(
        child,
        'The Navigator of tabs holds its Screens, as <Tab.Screen name="Home" component={Home} />',
      )
    let name: string | undefined
    let component: ts.Identifier | undefined
    let options: Options = new Map()
    for (const attribute of tag.attributes.properties) {
      const key = ts.isJsxAttribute(attribute) ? attribute.name.getText() : undefined
      const value = ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
      const given = value && ts.isJsxExpression(value) ? value.expression : undefined
      if (key === 'name' && value && ts.isStringLiteral(value)) name = value.text
      else if (key === 'component' && given && ts.isIdentifier(given)) component = given
      else if (key === 'options' && given) ({ options } = optionsOf(given, context))
      else
        throw fail(
          attribute,
          'A Screen of tabs takes a name, a component and options, as <Tab.Screen name="Home" component={Home} options={{ title: \'Home\' }} />',
        )
    }
    if (!name || !component)
      throw fail(tag, 'A Screen takes a name and a component, written in place')
    screens.push({ name, component, options, tag })
  }
  const start = screens.find((screen) => screen.name === initial) ?? screens[0]
  if (!start) throw fail(navigator, 'The Navigator of tabs holds at least one Screen')
  if (initial !== undefined && start.name !== initial)
    throw fail(navigator, `No Screen of the Navigator is named ${initial}`)

  const open = openTab(navigator, start.name, span, reader)
  const isOpen = (tab: Tab): ir.Expression => ({
    kind: 'comparison',
    operator: '==',
    left: open,
    right: ir.text(tab.name),
    type: BOOLEAN,
  })
  const option = (tab: Tab, name: string) => tab.options.get(name) ?? common.get(name)
  const constant = <T>(tab: Tab, name: string, kind: 'string' | 'number' | 'boolean', or: T) => {
    const written = option(tab, name)
    if (!written) return or
    const value = evaluate(written, context.checker)
    if (typeof value !== kind) throw fail(written, `${name} is written in place, for now`)
    return value as T
  }
  const element = (
    tag: string,
    attributes: Record<string, string | number | boolean | ir.Expression | undefined>,
    children: Node[] = [],
    more: Partial<Element> = {},
  ): Element => ({
    kind: 'element',
    flexes: true,
    tag,
    written: tag === 'flex' ? 'View' : tag,
    attributes: Object.entries(attributes).flatMap(([name, value]): Attribute[] =>
      value === undefined
        ? []
        : [{ name, value: typeof value === 'object' ? value : ir.text(String(value)), span }],
    ),
    events: [],
    model: undefined,
    children,
    span,
    ...more,
  })
  const either = (condition: ir.Expression, then: string, otherwise: string): ir.Expression => ({
    kind: 'conditional',
    condition,
    then: ir.text(then),
    else: ir.text(otherwise),
    type: STRING,
  })
  const pages = screens.map((tab) => {
    for (const name of tab.options.keys()) known(name, tab.options.get(name)!, context)
    if (constant(tab, 'headerShown', 'boolean', true))
      throw fail(
        option(tab, 'headerShown') ?? tab.tag,
        `The header that tabs draw over ${tab.name} is not drawn yet: say headerShown: false in screenOptions, and draw the header in the screen`,
      )
    const shown = reader.shown(tab.component)
    return element('flex', { grows: true, whole: 'width height' }, shown ? [shown] : [])
  })
  for (const name of common.keys()) known(name, common.get(name)!, context)

  const bar = barStyle(common.get('tabBarStyle'), context)
  const items = screens.map((tab) => {
    const active = constant(tab, 'tabBarActiveTintColor', 'string', BAR.active)
    const inactive = constant(tab, 'tabBarInactiveTintColor', 'string', BAR.inactive)
    const color = either(isOpen(tab), active, inactive)
    const label =
      constant<string | undefined>(tab, 'tabBarLabel', 'string', undefined) ??
      constant(tab, 'title', 'string', tab.name)
    const showsLabel = constant(tab, 'tabBarShowLabel', 'boolean', true)
    const icon = option(tab, 'tabBarIcon')
    const drawn = icon
      ? iconOf(icon, tab, route, { focused: isOpen(tab), color, size: BAR.icon }, reader)
      : []
    const badge = option(tab, 'tabBarBadge')
    const held = [
      ...(drawn.length > 0 ? [element('flex', {}, [...drawn, ...badgeOf(badge)])] : []),
      ...(showsLabel
        ? [element('Text', { text: ir.text(label), fontSize: BAR.label, color, textWrap: true })]
        : []),
    ]
    return element(
      'Pressable',
      { grows: true, whole: 'height', align: 'center', justify: 'center', gap: 2 },
      held,
      {
        events: [
          {
            name: 'click',
            parameters: [],
            action: [
              { kind: 'assign', target: open, operator: '=', value: ir.text(tab.name), span },
            ],
            span,
          },
        ],
      },
    )
  })

  function badgeOf(written: ts.Expression | undefined): Node[] {
    if (!written) return []
    const value = lowerExpression(written, context)
    const type = value.type.kind === 'optional' ? value.type.of : value.type
    if (type.kind !== 'string' && !ir.isNumeric(type))
      throw fail(written, 'tabBarBadge is text or a number')
    const text: ir.Expression =
      value.type.kind === 'optional' ? { kind: 'unwrap', value, type } : value
    const dot = element(
      'flex',
      {
        pinned: true,
        pinTop: -4,
        pinRight: -10,
        minWidth: 16,
        height: 16,
        borderRadius: '8',
        backgroundColor: BAR.badge,
        align: 'center',
        justify: 'center',
        paddingLeft: 4,
        paddingRight: 4,
      },
      [
        element('Text', {
          text: ir.interpolate([text]),
          fontSize: 10,
          color: '#FFFFFF',
          fontWeight: '600',
        }),
      ],
    )
    if (value.type.kind !== 'optional') return [dot]
    return [
      {
        kind: 'when',
        condition: { kind: 'present', value, type: BOOLEAN },
        then: [dot],
        else: [],
        span,
      },
    ]
  }

  return [
    element('flex', { grows: true, whole: 'width height' }, [
      element('flex', { grows: true, whole: 'width' }, [
        element(
          'deck',
          {
            shown: open,
            ids: {
              kind: 'array',
              elements: screens.map((tab) => ir.text(tab.name)),
              type: { kind: 'array', element: STRING },
            },
          },
          pages,
        ),
      ]),
      element(
        'flex',
        {
          direction: 'horizontal',
          whole: 'width',
          height: bar.height,
          backgroundColor: bar.background,
          borderTopWidth: bar.lineWidth,
          borderTopColor: bar.line,
        },
        items,
      ),
    ]),
  ]
}

const OPTIONS = new Set([
  'headerShown',
  'title',
  'tabBarLabel',
  'tabBarShowLabel',
  'tabBarIcon',
  'tabBarBadge',
  'tabBarActiveTintColor',
  'tabBarInactiveTintColor',
  'tabBarStyle',
])

function known(name: string, written: ts.Expression, context: Context): void {
  if (OPTIONS.has(name)) return
  context.diagnostics.push({
    code: CODE,
    message: `${name} is not supported yet: a tab takes title, tabBarLabel, tabBarShowLabel, tabBarIcon, tabBarBadge, tabBarActiveTintColor, tabBarInactiveTintColor, tabBarStyle and headerShown`,
    span: context.span(written.parent),
  })
}

/** The options an object gives, or the ones a function of the route returns, by their names. */
function optionsOf(
  written: ts.Expression,
  context: Context,
): { options: Options; route?: ts.Symbol } {
  const node = unwrapped(written)
  const fail = () =>
    refuse(
      context,
      written,
      CODE,
      "The options of tabs are an object written in place, or a function of the route that returns one, as ({ route }) => ({ title: 'Home' })",
    )
  let route: ts.Symbol | undefined
  let object: ts.Expression = node
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const [parameter, ...others] = node.parameters
    if (others.length > 0) throw fail()
    const taken =
      parameter && ts.isObjectBindingPattern(parameter.name)
        ? parameter.name.elements.find(
            (each) => (each.propertyName ?? each.name).getText() === 'route',
          )
        : undefined
    if (taken && ts.isIdentifier(taken.name))
      route = context.checker.getSymbolAtLocation(taken.name)
    const body = ts.isBlock(node.body)
      ? node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0]!)
        ? node.body.statements[0].expression
        : undefined
      : node.body
    if (!body) throw fail()
    object = unwrapped(body)
  }
  if (!ts.isObjectLiteralExpression(object)) throw fail()
  const options: Options = new Map()
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name))
      options.set(property.name.getText().replace(/^['"]|['"]$/g, ''), property.initializer)
    else if (ts.isShorthandPropertyAssignment(property))
      options.set(property.name.text, property.name)
    else throw fail()
  }
  return { options, ...(route && { route }) }
}

interface Bar {
  height: number
  background: string
  line: string
  lineWidth: number
}

function barStyle(written: ts.Expression | undefined, context: Context): Bar {
  const bar: Bar = {
    height: BAR.height,
    background: BAR.background,
    line: BAR.line,
    lineWidth: 0.5,
  }
  if (!written) return bar
  const style = evaluate(written, context.checker)
  const refused = (name: string) =>
    void context.diagnostics.push({
      code: CODE,
      message: `${name} is not supported in tabBarStyle yet: it takes backgroundColor, borderTopColor, borderTopWidth and height, written in place`,
      span: context.span(written),
    })
  if (!(style instanceof Map)) {
    refused('This')
    return bar
  }
  for (const [name, value] of style) {
    if (name === 'backgroundColor' && typeof value === 'string') bar.background = value
    else if (name === 'borderTopColor' && typeof value === 'string') bar.line = value
    else if (name === 'borderTopWidth' && typeof value === 'number') bar.lineWidth = value
    else if (name === 'height' && typeof value === 'number') bar.height = value
    else refused(name)
  }
  return bar
}

interface Given {
  focused: ir.Expression
  color: ir.Expression
  size: number
}

/**
 * The views of `tabBarIcon` for one tab. The function returns them, alone or after it has chosen
 * what they show by the name of the route, which is known here for each tab.
 */
function iconOf(
  written: ts.Expression,
  tab: Tab,
  route: ts.Symbol | undefined,
  given: Given,
  reader: TabsReader,
): Node[] {
  const { context } = reader
  const { checker } = context
  const fn = unwrapped(written)
  const fail = (node: ts.Node = written) =>
    refuse(
      context,
      node,
      CODE,
      'tabBarIcon is a function that returns the icon, as ({ focused, color, size }) => <Icon name="home" color={color} size={size} />, after it has chosen a name by route.name at most',
    )
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) throw fail()
  const aliases = new Map(context.aliases ?? [])
  const [parameter, ...others] = fn.parameters
  if (others.length > 0) throw fail()
  if (parameter) {
    if (!ts.isObjectBindingPattern(parameter.name)) throw fail(parameter)
    for (const part of parameter.name.elements) {
      const name = (part.propertyName ?? part.name).getText()
      const symbol = ts.isIdentifier(part.name) ? checker.getSymbolAtLocation(part.name) : undefined
      if (!symbol || part.initializer || part.dotDotDotToken) throw fail(part)
      if (name === 'focused') aliases.set(symbol, given.focused)
      else if (name === 'color') aliases.set(symbol, given.color)
      else if (name === 'size')
        aliases.set(symbol, { kind: 'literal', value: given.size, type: { kind: 'integer' } })
      else throw fail(part)
    }
  }
  const before = context.aliases
  context.aliases = aliases
  try {
    /** Whether a condition on the name of the route holds for this tab, where it is one. */
    const holds = (condition: ts.Expression): boolean | undefined => {
      const node = unwrapped(condition)
      if (!ts.isBinaryExpression(node)) return undefined
      const { kind } = node.operatorToken
      const equal =
        kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken
      const unequal =
        kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        kind === ts.SyntaxKind.ExclamationEqualsToken
      if (!equal && !unequal) return undefined
      const sides = [unwrapped(node.left), unwrapped(node.right)]
      const named = sides.find(isRouteName)
      const text = sides.find((side) => ts.isStringLiteralLike(side))
      if (!named || !text || !ts.isStringLiteralLike(text)) return undefined
      return (text.text === tab.name) === equal
    }
    const isRouteName = (node: ts.Expression): boolean =>
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'name' &&
      route !== undefined &&
      checker.getSymbolAtLocation(node.expression) === route
    let result: ts.Expression | undefined
    const run = (statements: readonly ts.Statement[]): boolean => {
      for (const statement of statements) {
        if (ts.isReturnStatement(statement)) {
          result = statement.expression
          return true
        }
        if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            const symbol = checker.getSymbolAtLocation(declaration.name)
            if (!ts.isIdentifier(declaration.name) || !symbol) throw fail(declaration)
            if (declaration.initializer)
              aliases.set(symbol, lowerExpression(declaration.initializer, context))
          }
        } else if (
          ts.isExpressionStatement(statement) &&
          ts.isBinaryExpression(statement.expression) &&
          statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(statement.expression.left)
        ) {
          const symbol = checker.getSymbolAtLocation(statement.expression.left)
          if (!symbol) throw fail(statement)
          aliases.set(symbol, lowerExpression(statement.expression.right, context))
        } else if (ts.isIfStatement(statement)) {
          const held = holds(statement.expression)
          if (held === undefined) throw fail(statement.expression)
          const taken = held ? statement.thenStatement : statement.elseStatement
          if (taken && run(ts.isBlock(taken) ? taken.statements : [taken])) return true
        } else if (
          ts.isSwitchStatement(statement) &&
          isRouteName(unwrapped(statement.expression))
        ) {
          const clauses = statement.caseBlock.clauses
          const from = clauses.findIndex(
            (clause) =>
              ts.isCaseClause(clause) &&
              ts.isStringLiteralLike(clause.expression) &&
              clause.expression.text === tab.name,
          )
          const start = from >= 0 ? from : clauses.findIndex(ts.isDefaultClause)
          const taken: ts.Statement[] = []
          for (const clause of start >= 0 ? clauses.slice(start) : []) {
            const until = clause.statements.findIndex(ts.isBreakStatement)
            taken.push(...(until >= 0 ? clause.statements.slice(0, until) : clause.statements))
            if (until >= 0) break
          }
          if (run(taken)) return true
        } else throw fail(statement)
      }
      return false
    }
    if (ts.isBlock(fn.body)) run(fn.body.statements)
    else result = fn.body
    const shown = result && unwrapped(result)
    if (!shown || shown.kind === ts.SyntaxKind.NullKeyword) return []
    return reader.nodes(shown)
  } finally {
    context.aliases = before
  }
}
