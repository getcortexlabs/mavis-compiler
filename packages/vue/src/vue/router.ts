import { restoreOptions, catalogLoader } from './route-adapters.js'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import {
  modalOptions,
  readGuard,
  afterHook,
  guardPolicy,
  diagnosticsOptions,
  linkOptions,
  preloadOptions,
} from './route-options.js'
import type { Route, Routes, RouteGuard } from '@rafaelaugusto/mavis-compiler-frontend'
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
  const directory = dirname(file)
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  let nsFactory: string | undefined
  const components = new Map<string, string>()
  const constants = new Map<string, ts.Expression>()
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (statement.moduleSpecifier.text === 'vue-router-ns') {
        const imports = statement.importClause?.namedBindings
        if (imports && ts.isNamedImports(imports))
          nsFactory ??= imports.elements.find(
            (s) => (s.propertyName ?? s.name).text === 'createRouter',
          )?.name.text
      }
      const local = statement.importClause?.name
      if (local && statement.moduleSpecifier.text.endsWith('.vue'))
        components.set(local.text, resolve(directory, statement.moduleSpecifier.text))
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
      node.expression.text === (nsFactory ?? 'createRouter') &&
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
  const problems = new Set<string>()
  let guard: RouteGuard | undefined
  const after: NonNullable<ReturnType<typeof afterHook>> = []
  let limits: ReturnType<typeof diagnosticsOptions>
  let restore: ReturnType<typeof restoreOptions>
  let links: ReturnType<typeof linkOptions>
  const budgets: Partial<Record<'preload' | 'preloadData', ReturnType<typeof preloadOptions>>> = {}
  // A route guard, restoration or a modal must never disappear in the generated app.
  if (nsFactory) {
    for (const prop of options.properties) {
      const key = prop.name?.getText(source)
      if (key === 'diagnostics' && ts.isPropertyAssignment(prop) && !limits) {
        limits = diagnosticsOptions(prop.initializer)
        if (!limits) problems.add('diagnostics')
      } else if (key === 'restore' && !restore && ts.isPropertyAssignment(prop)) {
        restore = restoreOptions(prop.initializer)
        if (!restore) problems.add('restore')
      } else if (key === 'links' && !links && ts.isPropertyAssignment(prop)) {
        links = linkOptions(prop.initializer)
        if (!links) problems.add('links')
      } else if (
        (key === 'preload' || key === 'preloadData') &&
        !(key in budgets) &&
        ts.isPropertyAssignment(prop)
      ) {
        budgets[key] = preloadOptions(prop.initializer)
        if (!budgets[key]) problems.add(key)
      } else if (key !== 'routes') problems.add(key ?? 'spread options')
    }
    // Registration can be an initializer (const remove = router.beforeEach(...)) or
    // conditional. Inspect setup calls outside the static table, including nested ones.
    const setup = (node: ts.Node): void => {
      if (node === options) return
      if (
        ts.isCallExpression(node) &&
        node.arguments[0] !== options &&
        node.expression.kind !== ts.SyntaxKind.ImportKeyword
      ) {
        const effects = afterHook(node, options!)
        if (effects) {
          after.push(...effects)
          return
        }
        const parsed = readGuard(node, options!)
        if (parsed && !guard) guard = parsed
        else problems.add(node.expression.getText(source))
        return
      }
      if (
        ts.isExpressionStatement(node) &&
        !ts.isCallExpression(node.expression) &&
        !ts.isStringLiteral(node.expression)
      )
        problems.add('router setup')
      ts.forEachChild(node, setup)
    }
    setup(source)
  }
  function append(
    records: ts.ArrayLiteralExpression,
    parent?: string,
    inherited = false,
    parentPage?: string,
    restricted = false,
  ): { problem: string } | undefined {
    for (const written of records.elements) {
      let children: ts.ArrayLiteralExpression | undefined
      if (!ts.isObjectLiteralExpression(written)) return { problem: SHAPE }
      const route: Partial<Route> = {
        props: false,
        ...(nsFactory && {
          native: true,
          parent: parentPage,
          hideTabBar: inherited,
          ...(restricted && { protected: true }),
        }),
      }
      for (const property of written.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name))
          return { problem: SHAPE }
        const value = property.initializer
        switch (property.name.text) {
          case 'path':
            if (
              !ts.isStringLiteralLike(value) ||
              (parent === undefined && !value.text.startsWith('/'))
            )
              return {
                problem: "The path of a route is a text that starts with /, as '/profile/:id'",
              }
            route.path =
              parent === undefined || value.text.startsWith('/')
                ? value.text
                : value.text
                  ? parent.replace(/\/$/, '') + '/' + value.text
                  : parent
            if (
              nsFactory &&
              route.path
                .split('/')
                .some((part) =>
                  part.startsWith(':') ? !/^:[A-Za-z_]\w*$/.test(part) : /[:?#*()]/.test(part),
                )
            )
              return {
                problem: `Unsupported route pattern ${route.path}. Use literal segments and required :params`,
              }
            break
          case 'component': {
            const lazy =
              (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) &&
              ts.isCallExpression(value.body) &&
              value.body.expression.kind === ts.SyntaxKind.ImportKeyword &&
              value.body.arguments[0] &&
              ts.isStringLiteral(value.body.arguments[0])
                ? resolve(directory, value.body.arguments[0].text)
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
            if (nsFactory) {
              if (!ts.isObjectLiteralExpression(value)) problems.add('dynamic meta')
              else
                for (const field of value.properties) {
                  if (!ts.isPropertyAssignment(field) || !ts.isIdentifier(field.name)) {
                    problems.add('dynamic meta')
                    continue
                  }
                  if (
                    field.name.text === 'tabBarVisibility' &&
                    ts.isStringLiteral(field.initializer) &&
                    ['hidden', 'visible', 'inherit'].includes(field.initializer.text)
                  )
                    route.hideTabBar =
                      field.initializer.text === 'inherit'
                        ? inherited
                        : field.initializer.text === 'hidden'
                  else if (field.name.text === 'loaders' && !route.loader) {
                    route.loader = catalogLoader(field.initializer)
                    if (!route.loader) problems.add('meta.loaders')
                  } else if (
                    field.name.text === guard?.meta &&
                    (field.initializer.kind === ts.SyntaxKind.TrueKeyword ||
                      field.initializer.kind === ts.SyntaxKind.FalseKeyword)
                  ) {
                    route.protected =
                      route.protected || field.initializer.kind === ts.SyntaxKind.TrueKeyword
                    if (restricted && field.initializer.kind === ts.SyntaxKind.FalseKeyword)
                      problems.add('unguarded child of a protected route')
                  } else problems.add('meta.' + field.name.text)
                }
            }
            break
          case 'children':
            if (!nsFactory || !ts.isArrayLiteralExpression(value))
              return { problem: 'children requires a static array of vue-router-ns routes' }
            children = value
            break
          case 'beforeEnter': {
            const policy = nsFactory && guardPolicy(value, false)
            if (
              !policy ||
              (guard &&
                (guard.ref !== policy.ref ||
                  guard.redirect !== policy.redirect ||
                  guard.query !== policy.query))
            ) {
              problems.add('beforeEnter')
            } else {
              guard ??= policy
              route.protected = true
            }
            break
          }
          case 'modal':
            if (!nsFactory) problems.add('modal')
            else if (value.kind !== ts.SyntaxKind.FalseKeyword) {
              route.modal = modalOptions(value)
              if (!route.modal) problems.add('modal')
            }
            break
          default:
            return {
              problem: `${property.name.text} is not supported in a route yet: it takes a path, a component, props, a name and meta`,
            }
        }
      }
      if (route.path === undefined || (!route.file && !children?.elements.length))
        return { problem: SHAPE }
      if (
        route.loader &&
        (!route.file || !route.path.split('/').includes(':' + route.loader.param))
      )
        problems.add('meta.loaders without a matching path parameter')
      if (route.modal && (!route.file || children)) problems.add('modal with children')
      if (children) {
        // A group contributes a URL prefix and metadata, but no page to the back stack.
        const problem = append(
          children,
          route.path,
          route.hideTabBar,
          route.file ? route.path : parentPage,
          route.protected,
        )
        if (problem) return problem
      }
      if (!route.file) continue
      if (nsFactory && parentPage === route.path) route.parent = undefined
      // vue-router-ns matches children as pages. An empty child wins over its parent.
      if (nsFactory && routes.some((r) => r.path.toLowerCase() === route.path!.toLowerCase())) {
        if (children && !route.name) continue
        return { problem: `Ambiguous route path ${route.path}` }
      }
      if (nsFactory && route.name && routes.some((r) => r.name === route.name))
        return { problem: `Duplicate route name ${route.name}` }
      routes.push(route as Route)
    }
  }
  const problem = append(list)
  if (problem) return problem
  if (problems.size)
    return {
      limits,
      problem: `Unsupported router features in ${basename(file)}: ${[...problems].join(', ')}`,
    }
  if (nsFactory) {
    if (!routes.length) return { problem: 'The router needs at least one page' }
    // Literal segments take precedence over a parameter in the same position.
    routes.sort((left, right) => {
      const a = left.path.split('/'),
        b = right.path.split('/')
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const d = Number(a[i]!.startsWith(':')) - Number(b[i]!.startsWith(':'))
        if (d) return d
      }
      return a.length - b.length
    })
    if (
      guard?.redirect &&
      !routes.some((route) => route.path === guard!.redirect && !route.protected)
    )
      return { problem: 'router.beforeEach must redirect to a declared public path' }
    return {
      routes,
      native: true,
      guard,
      limits,
      links,
      restore,
      ...budgets,
      ...(after.length && { after }),
    }
  }
  if (!routes.some(({ path }) => path === '/'))
    return { problem: "The routes of the app start with the one of '/'" }
  return { routes }
}
