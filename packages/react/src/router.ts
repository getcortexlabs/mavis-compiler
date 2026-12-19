import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type { Route, Routes } from '@getcortexlabs/mavis-compiler-frontend'
import ts from 'typescript'

/** Where React Router lives, by the name of each package that gives it. */
export const ROUTER_MODULES = new Set(['react-router', 'react-router-dom'])

const SHAPE =
  "A route of createBrowserRouter is { path: '/profile/:id', element: <Profile /> }, or { path, Component: Profile }"

/** The file of a component that a specifier names, as the bundler finds it. */
function componentFile(specifier: string, from: string): string {
  const path = resolve(dirname(from), specifier)
  if (extname(path)) return path
  return [`${path}.tsx`, join(path, 'index.tsx')].find((each) => existsSync(each)) ?? `${path}.tsx`
}

/** The routes of `createBrowserRouter([...])` in `router.tsx` or `router/index.tsx` beside the app. */
export function readReactRoutes(componentPath: string): Routes {
  const folder = dirname(componentPath)
  const file = ['router.tsx', 'router.ts', join('router', 'index.tsx'), join('router', 'index.ts')]
    .map((name) => join(folder, name))
    .find((path) => existsSync(path))
  if (!file)
    return {
      problem:
        'RouterProvider shows the routes of createBrowserRouter in router.tsx or router/index.tsx beside this component',
    }
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const components = new Map<string, string>()
  const constants = new Map<string, ts.Expression>()
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const local = statement.importClause?.name
      const specifier = statement.moduleSpecifier.text
      if (local && specifier.startsWith('.'))
        components.set(local.text, componentFile(specifier, file))
    }
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && initializer) constants.set(name.text, initializer)
  }
  let list: ts.Expression | undefined
  const find = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      /^create(Browser|Hash|Memory)Router$/.test(node.expression.text)
    )
      list = node.arguments[0]
    else ts.forEachChild(node, find)
  }
  find(source)
  if (list && ts.isIdentifier(list)) list = constants.get(list.text)
  while (list && (ts.isAsExpression(list) || ts.isSatisfiesExpression(list))) list = list.expression
  if (!list || !ts.isArrayLiteralExpression(list))
    return {
      problem: `${basename(file)} gives no createBrowserRouter([...]) with its routes written there`,
    }
  const routes: Route[] = []
  for (const written of list.elements) {
    if (!ts.isObjectLiteralExpression(written)) return { problem: SHAPE }
    const route: Partial<Route> = { props: true }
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
        case 'element':
        case 'Component': {
          const tag = ts.isJsxSelfClosingElement(value)
            ? value.tagName
            : ts.isIdentifier(value)
              ? value
              : undefined
          const shown = tag && ts.isIdentifier(tag) ? components.get(tag.text) : undefined
          if (
            !tag ||
            !shown ||
            (ts.isJsxSelfClosingElement(value) && value.attributes.properties.length > 0)
          )
            return { problem: SHAPE }
          route.file = shown
          route.component = tag.getText()
          break
        }
        case 'id':
          break
        default:
          return {
            problem: `${property.name.text} is not supported in a route yet: it takes a path, an element or a Component, and an id`,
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
