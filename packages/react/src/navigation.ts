import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Route } from '@getcortexlabs/mavis-compiler-frontend'
import { lowerExpression, refuse, type Context } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { imported } from './bindings.js'
import { evaluate } from './native/static.js'
import { opensTab } from './native/tabs.js'

/** Where React Navigation lives, by the name of each package that gives a stack of screens. */
export const NAVIGATION_MODULES = new Set([
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@react-navigation/stack',
  '@react-navigation/bottom-tabs',
])

const MAKERS = new Set(['createNativeStackNavigator', 'createStackNavigator'])

/** Whether a call makes a stack of React Navigation, as `createNativeStackNavigator<Params>()` does. */
export function makesStack(node: ts.Node | undefined, checker: ts.TypeChecker): boolean {
  if (!node || !ts.isCallExpression(node)) return false
  const origin = imported(node.expression, checker)
  return !!origin && NAVIGATION_MODULES.has(origin.from) && MAKERS.has(origin.name)
}

/** The call that made the stack a name holds, as `Stack` after `const Stack = createNativeStackNavigator()`. */
export function stackOf(node: ts.Node, checker: ts.TypeChecker): ts.CallExpression | undefined {
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration
  const made =
    declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined
  return made && makesStack(made, checker) ? (made as ts.CallExpression) : undefined
}

/** Whether a type is one that React Navigation declares, as the props of a screen are. */
export function isNavigationType(type: ts.Type): boolean {
  const symbol = type.aliasSymbol ?? type.getSymbol()
  return !!symbol?.declarations?.some((declaration) =>
    /[\\/]@react-navigation[\\/]/.test(declaration.getSourceFile().fileName),
  )
}

/** The params a screen takes, in the order its type of params declares them. */
export function paramsOf(type: ts.Type | undefined, checker: ts.TypeChecker): string[] {
  if (!type || type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return []
  return checker.getPropertiesOfType(checker.getNonNullableType(type)).map(({ name }) => name)
}

/** Text as one part of a path, whatever is in it: the route decodes it. */
function encoded(of: ir.Expression): ir.Expression {
  return of.kind === 'literal'
    ? ir.text(encodeURIComponent(String(of.value)))
    : { kind: 'rewrite', method: 'encodeURIComponent', of, type: { kind: 'string' } }
}

/** The path that opens a screen of a stack: `/Profile/7` for `Profile` given `{ id: '7' }`. */
function pathOf(
  screen: ts.Expression,
  params: ts.Expression | undefined,
  at: ts.Node,
  context: Context,
): ir.Expression {
  const fail = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-navigation', message)
  if (!ts.isStringLiteralLike(screen))
    throw fail(screen, "Name the screen in place, as navigation.navigate('Profile', { id })")
  const parts: ir.Expression[] = [ir.text(`/${screen.text}`)]
  if (!params) return ir.interpolate(parts)
  if (!ts.isObjectLiteralExpression(params))
    throw fail(params, "Write the params in place, as navigation.navigate('Profile', { id })")
  const declared = context.checker.getContextualType(params)
  const order = declared ? paramsOf(declared, context.checker) : []
  const given = new Map<string, ts.Expression>()
  for (const property of params.properties) {
    const name = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    if (!name || !value) throw fail(property, 'Write each param by its name, as { id: user.id }')
    given.set(name, value)
  }
  if (order.length === 0 && given.size > 0)
    throw fail(
      at,
      'Give the navigation the type of its params, as useNavigation<NativeStackNavigationProp<RootStackParamList>>()',
    )
  for (const name of order) {
    const value = given.get(name)
    if (!value) throw fail(params, `${screen.text} takes the param ${name}: give it every param`)
    const lowered = lowerExpression(value, context)
    parts.push(
      ir.text('/'),
      lowered.type.kind === 'string' ? encoded(lowered) : ir.interpolate([lowered]),
    )
  }
  return ir.interpolate(parts)
}

/**
 * `navigation.navigate('Profile', { id })`, `push`, `replace`, `goBack`, `pop` and `popToTop`: what
 * each does to the path of the app.
 */
export function navigated(
  node: ts.CallExpression,
  method: string,
  context: Context,
): ir.Statement[] {
  const span = context.span(node)
  const [screen, params, ...more] = node.arguments
  const fail = (message: string) => refuse(context, node, 'unsupported-navigation', message)
  const tab = opensTab(node, method, context)
  if (tab) return tab
  if (method === 'popToTop' || method === 'goBack' || (method === 'pop' && !screen)) {
    if (node.arguments.length > 0) throw fail(`${method} takes nothing, for now`)
    if (method === 'popToTop') {
      const path = context.stores?.routing(span)
      if (!path) return []
      return [
        {
          kind: 'assign',
          target: path,
          operator: '=',
          value: { kind: 'array', elements: [], type: path.type as ir.ArrayType },
          span,
        },
      ]
    }
    const signature = context.shared?.router('back', span)
    return signature
      ? [{ kind: 'call', function: signature.name, shared: true, arguments: [], span }]
      : []
  }
  const kind = method === 'replace' ? 'replace' : 'push'
  if (!['navigate', 'push', 'replace'].includes(method) || !screen || more.length > 0)
    throw fail(
      'A screen goes elsewhere with navigate, push or replace, given the name of a screen and its params, and back with goBack, pop or popToTop',
    )
  const signature = context.shared?.router(kind, span)
  if (!signature) return []
  return [
    {
      kind: 'call',
      function: signature.name,
      shared: true,
      arguments: [pathOf(screen, params, node, context)],
      span,
    },
  ]
}

type Header = NonNullable<Route['header']>

/** The bar that the `options` of a screen of React Native, or the `screenOptions` of all, give it. */
function headerOf(attribute: ts.JsxAttribute, context: Context): Partial<Header> {
  const written = attribute.initializer
  const given = written && ts.isJsxExpression(written) ? written.expression : undefined
  const options = given && evaluate(given, context.checker)
  if (!(options instanceof Map))
    throw refuse(
      context,
      attribute,
      'unsupported-navigation',
      `${attribute.name.getText()} is an object with values written in place for now, as { title: 'Details' }`,
    )
  const header: Partial<Header> = {}
  for (const [name, value] of options) {
    if ((name === 'title' || name === 'headerTitle') && typeof value === 'string')
      header.title = value
    else if (name === 'headerShown' && typeof value === 'boolean') header.isHidden = !value
    else if (name === 'headerLargeTitle' && typeof value === 'boolean') header.isLarge = value
    else if (name === 'headerBackVisible' && typeof value === 'boolean') header.hidesBack = !value
    else
      context.diagnostics.push({
        code: 'unsupported-navigation',
        message: `${name} is not supported yet: a screen takes title, headerShown, headerLargeTitle and headerBackVisible`,
        span: context.span(attribute),
      })
  }
  return header
}

/**
 * The routes of `<Stack.Navigator>`: the first screen, or the one `initialRouteName` names, is
 * the one of `/`, and each other is `/Name/:param` with the params its type declares.
 */
export function stackRoutes(
  navigator: ts.JsxElement,
  stack: ts.CallExpression,
  context: Context,
  isNative = false,
): Route[] {
  const fail = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-navigation', message)
  const [list] = stack.typeArguments ?? []
  const params = list ? context.checker.getTypeFromTypeNode(list) : undefined
  let initial: string | undefined
  let common: Partial<Header> = {}
  for (const attribute of navigator.openingElement.attributes.properties) {
    const value = ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
    if (
      ts.isJsxAttribute(attribute) &&
      attribute.name.getText() === 'initialRouteName' &&
      value &&
      ts.isStringLiteral(value)
    )
      initial = value.text
    else if (
      isNative &&
      ts.isJsxAttribute(attribute) &&
      attribute.name.getText() === 'screenOptions'
    )
      common = headerOf(attribute, context)
    else throw fail(attribute, 'A Navigator takes initialRouteName, written in place, for now')
  }
  const screens: { name: string; component: string; header: Partial<Header> }[] = []
  for (const child of navigator.children) {
    if (ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) continue
    const tag = ts.isJsxSelfClosingElement(child) ? child : undefined
    const isScreen =
      tag &&
      ts.isPropertyAccessExpression(tag.tagName) &&
      tag.tagName.name.text === 'Screen' &&
      stackOf(tag.tagName.expression, context.checker) === stack
    if (!tag || !isScreen)
      throw fail(
        child,
        'A Navigator holds its Screens, as <Stack.Screen name="Home" component={Home} />',
      )
    let name: string | undefined
    let component: string | undefined
    let header: Partial<Header> = {}
    for (const attribute of tag.attributes.properties) {
      const value = ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
      const key = ts.isJsxAttribute(attribute) ? attribute.name.getText() : undefined
      if (key === 'name' && value && ts.isStringLiteral(value)) name = value.text
      else if (
        key === 'component' &&
        value &&
        ts.isJsxExpression(value) &&
        value.expression &&
        ts.isIdentifier(value.expression)
      )
        component = value.expression.text
      else if (isNative && key === 'options')
        header = headerOf(attribute as ts.JsxAttribute, context)
      else
        throw fail(
          attribute,
          'A Screen takes a name and a component, as <Stack.Screen name="Home" component={Home} />: its Toolbar gives its title',
        )
    }
    if (!name || !component)
      throw fail(
        tag,
        'A Screen takes a name and a component, as <Stack.Screen name="Home" component={Home} />',
      )
    screens.push({ name, component, header })
  }
  const start = screens.find((screen) => screen.name === initial) ?? screens[0]
  if (!start) throw fail(navigator, 'A Navigator holds at least one Screen')
  if (initial !== undefined && start.name !== initial)
    throw fail(navigator, `No Screen of the Navigator is named ${initial}`)
  const paramsOfScreen = (name: string) => {
    const property = params?.getProperty(name)
    return property
      ? paramsOf(context.checker.getTypeOfSymbolAtLocation(property, navigator), context.checker)
      : []
  }
  if (paramsOfScreen(start.name).length > 0)
    throw fail(navigator, `${start.name} is the first screen, which takes no params`)
  return screens.flatMap(({ name, component, header }) => {
    const path = [`/${name}`, ...paramsOfScreen(name).map((param) => `:${param}`)].join('/')
    const route: Route = {
      path,
      component,
      file: '',
      props: true,
      ...(isNative && {
        typed: true,
        header: {
          title: name,
          isLarge: false,
          isHidden: false,
          hidesBack: false,
          ...common,
          ...header,
        },
      }),
    }
    return name === start.name ? [{ ...route, path: '/' }, route] : [route]
  })
}
