import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Route, Routes } from '@rafaelaugusto/mavis-compiler-frontend'
import ts from 'typescript'

const SHAPE =
  "A route of createRouter is { path: '/profile/:id', component: Profile, props: true }, or its component is () => import('./Profile.vue')"

/** The router of the app: `router.ts` or `router/index.ts` beside the component that shows it. */
export function readRoutes(componentPath: string): Routes {
  const folder = dirname(componentPath)
  const file = [join(folder, 'router.ts'), join(folder, 'router', 'index.ts')].find((path) =>
    existsSync(path),
  )
  if (!file)
    return {
      problem:
        'RouterView shows the routes of createRouter in router.ts or router/index.ts beside this component',
    }
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const components = new Map<string, string>()
  const constants = new Map<string, ts.Expression>()
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const local = statement.importClause?.name
      if (local && statement.moduleSpecifier.text.endsWith('.vue'))
        components.set(local.text, resolve(dirname(file), statement.moduleSpecifier.text))
    }
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && initializer) constants.set(name.text, initializer)
  }
  let options: ts.ObjectLiteralExpression | undefined
  const find = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'createRouter' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    )
      options = node.arguments[0]
    else ts.forEachChild(node, find)
  }
  find(source)
  if (!options) return { problem: `${basename(file)} gives no createRouter({ routes: [...] })` }
  const given = options.properties.find(
    (property) =>
      property.name && ts.isIdentifier(property.name) && property.name.text === 'routes',
  )
  let list: ts.Expression | undefined = given
    ? ts.isShorthandPropertyAssignment(given)
      ? constants.get(given.name.text)
      : ts.isPropertyAssignment(given)
        ? given.initializer
        : undefined
    : undefined
  if (list && ts.isIdentifier(list)) list = constants.get(list.text)
  while (list && (ts.isAsExpression(list) || ts.isSatisfiesExpression(list))) list = list.expression
  if (!list || !ts.isArrayLiteralExpression(list))
    return { problem: `The routes of createRouter in ${basename(file)} are a list written there` }
  const routes: Route[] = []
  for (const written of list.elements) {
    if (!ts.isObjectLiteralExpression(written)) return { problem: SHAPE }
    const route: Partial<Route> = { props: false }
    for (const property of written.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name))
        return { problem: SHAPE }
      const value = property.initializer
      switch (property.name.text) {
        case 'path':
          if (!ts.isStringLiteralLike(value) || !value.text.startsWith('/'))
            return {
              problem: "The path of a route is a text that starts with /, as '/profile/:id'",
            }
          route.path = value.text
          break
        case 'component': {
          const lazy =
            (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) &&
            ts.isCallExpression(value.body) &&
            value.body.expression.kind === ts.SyntaxKind.ImportKeyword &&
            value.body.arguments[0] &&
            ts.isStringLiteral(value.body.arguments[0])
              ? resolve(dirname(file), value.body.arguments[0].text)
              : undefined
          const imported = ts.isIdentifier(value) ? components.get(value.text) : undefined
          const shown = lazy ?? imported
          if (!shown) return { problem: SHAPE }
          route.file = shown
          route.component = ts.isIdentifier(value) ? value.text : basename(shown, '.vue')
          break
        }
        case 'props':
          route.props = value.kind === ts.SyntaxKind.TrueKeyword
          if (!route.props && value.kind !== ts.SyntaxKind.FalseKeyword)
            return {
              problem: 'The props of a route are true, which gives the component its params',
            }
          break
        case 'name':
          if (!ts.isStringLiteralLike(value))
            return { problem: "The name of a route is a text, as 'profile'" }
          route.name = value.text
          break
        case 'meta':
          break
        default:
          return {
            problem: `${property.name.text} is not supported in a route yet: it takes a path, a component, props, a name and meta`,
          }
      }
    }
    if (route.path === undefined || route.file === undefined) return { problem: SHAPE }
    routes.push(route as Route)
  }
  if (!routes.some(({ path }) => path === '/'))
    return { problem: "The routes of the app start with the one of '/'" }
  return { routes }
}
