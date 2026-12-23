import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Context } from '@getcortexlabs/mavis-compiler-typescript'
import type { Node } from '@getcortexlabs/mavis-compiler-ui'

/** A route of a router: the path it is opened at, and the component it shows. */
export interface Route {
  path: string
  /** The name that `router.push({ name })` and `RouterLink` open the route by. */
  name?: string
  /** The name the component of the route is known by among those the app shows. */
  component: string
  file: string
  /** Whether the parameters of its path are given to the component as props. */
  loader?: ir.RouteCatalog
  props: boolean
  /** Whether a param is a number or true or false where the component declares it so. */
  typed?: boolean
  /** The bar over the component, which does not say it itself. */
  header?: { title: string; isLarge: boolean; isHidden: boolean; hidesBack: boolean }
  hideTabBar?: boolean
  parent?: string
  native?: boolean
  modal?: ir.RouteModal
  protected?: boolean
}

export interface RouteGuard {
  file: string
  ref: string
  meta: string
  redirect: string
  query?: string
}
export type Routes = (
  | {
      routes: Route[]
      native?: true
      guard?: RouteGuard
      after?: { file: string; ref: string; from: boolean; full: boolean }[]
      restore?: { key: string; maxAge: number }
      links?: ir.RouteLinks
      preload?: ir.PreloadBudget
      preloadData?: ir.PreloadBudget
    }
  | { problem: string }
) & { limits?: ir.RouteLimits }

/** The number, or the true or false, that the text of a param spells. */
function typed(text: ir.Expression, type: ir.Type): ir.Expression {
  if (type.kind === 'double') return { kind: 'parse', text, type: { kind: 'double' } }
  if (type.kind !== 'boolean') return text
  return {
    kind: 'comparison',
    operator: '==',
    left: text,
    right: ir.text('true'),
    type: { kind: 'boolean' },
  }
}

/** A component in a Screen of its own, with the bar that its route gives it. */
function headed(shown: Node, header: NonNullable<Route['header']>, span: ir.Span): Node {
  const element = (tag: string, given: Record<string, string>, children: Node[]): Node => ({
    kind: 'element',
    tag,
    attributes: Object.entries(given).map(([name, value]) => ({
      name,
      value: ir.text(value),
      span,
    })),
    events: [],
    model: undefined,
    children,
    span,
  })
  const toolbar = element(
    'Toolbar',
    { title: header.title, ...(header.isLarge && { largeTitle: 'true' }) },
    [],
  )
  return element(
    'Screen',
    {
      ...(header.isHidden && { toolbarHidden: 'true' }),
      ...((header.isHidden || header.hidesBack) && { backButtonHidden: 'true' }),
    },
    header.isHidden ? [shown] : [toolbar, shown],
  )
}

/**
 * The view of a router: a Navigation bound to the path of `RouterStore`, which starts with the
 * screen of `/` and shows, for each path pushed, the screen of the route it matches, given the
 * params of its path as props of text.
 */
export function routerNavigation(
  routes: readonly Route[],
  shownOf: (component: string) => Pick<ir.Component, 'name' | 'props'> | undefined,
  context: Context,
  span: ir.Span,
  frame?: { path: ir.StateReference; initial: string },
): Node[] {
  const natives = context.natives
  const path = frame?.path ?? context.stores?.routing(span)
  if (!natives || !path) return []
  natives.ensure(ir.ROUTE_MATCHES, span)
  if (frame) natives.ensure(ir.ROUTE_STACK, span)
  const entry: ir.Expression = { kind: 'local', name: 'route', type: { kind: 'string' } }
  const show = (route: Route, location: ir.Expression = entry): Node[] => {
    const shown = shownOf(route.component)
    if (!shown) return []
    const params = route.path
      .split('/')
      .filter((part) => part.startsWith(':'))
      .map((part) => part.slice(1))
    const props: ir.Argument[] = []
    for (const prop of shown.props) {
      if (
        prop.name === 'reason' &&
        prop.type.kind === 'string' &&
        prop.default &&
        route.path === context.stores?.routeIntent?.value.login
      ) {
        props.push({
          name: prop.name,
          value: {
            kind: 'coalesce',
            value: {
              kind: 'state',
              name: 'mvIntentReason',
              store: ir.ROUTER_STORE,
              type: ir.optional(prop.type),
            },
            fallback: prop.default,
            type: prop.type,
          },
        })
        continue
      }
      if (prop.routeInput) {
        props.push({ name: prop.name, value: { kind: 'local', name: prop.name, type: prop.type } })
        continue
      }
      if (prop.routeEntry) {
        props.push({
          name: prop.name,
          value: { kind: 'local', name: 'mvPageKey', type: prop.type },
        })
        continue
      }
      if (prop.routeQuery) {
        natives.ensure(ir.ROUTE_QUERY, span)
        props.push({
          name: prop.name,
          value: {
            kind: 'invoke',
            native: true,
            function: ir.ROUTE_QUERY,
            arguments: [location, ir.text(prop.routeQuery)],
            type: prop.type,
          },
        })
        continue
      }
      if (!prop.routeField) continue
      if (prop.routeField === 'path') natives.ensure(ir.ROUTE_PATH, span)
      const value: ir.Expression =
        prop.routeField === 'fullPath'
          ? location
          : {
              kind: 'invoke',
              function: ir.ROUTE_PATH,
              native: true,
              arguments: [location],
              type: { kind: 'string' },
            }
      props.push({ name: prop.name, value })
    }
    for (const name of params) {
      const prop = shown.props.find((each) => each.name === name)
      if (!prop || !(route.props || prop.fromRoute)) continue
      const isTyped = route.typed && ['boolean', 'double'].includes(prop.type.kind)
      if (prop.type.kind !== 'string' && !isTyped) {
        context.diagnostics.push({
          code: 'unsupported-router',
          message: `${name} is a param of ${route.path}, which is text: declare it as a string in ${shown.name}`,
          span,
        })
        continue
      }
      natives.ensure(ir.ROUTE_PARAM, span)
      const text: ir.Expression = {
        kind: 'invoke',
        function: ir.ROUTE_PARAM,
        native: true,
        arguments: [location, ir.text(route.path), ir.text(name)],
        type: { kind: 'string' },
      }
      props.push({ name, value: typed(text, prop.type) })
    }
    const missing = shown.props.filter(
      (prop) => !prop.default && !prop.optional && !props.some(({ name }) => name === prop.name),
    )
    if (missing.length > 0)
      context.diagnostics.push({
        code: 'missing-prop',
        message: `${shown.name} needs ${missing.map(({ name }) => name).join(', ')}: the route of ${route.path} gives it only the params of its path`,
        span,
      })
    const shows: ir.Instance = {
      kind: 'instance',
      component: shown.name,
      props,
      handlers: [],
      span,
    }
    const instance: Node = { kind: 'instance', shown: shows, attributes: [], span }
    return [route.header ? headed(instance, route.header, span) : instance]
  }
  const initial = frame?.initial ?? '/'
  const parts = initial.split(/[?#]/)[0]!.split('/').filter(Boolean)
  const start = routes.find((route) => {
    const pattern = route.path.split('/').filter(Boolean)
    return (
      pattern.length === parts.length &&
      pattern.every(
        (part, i) => part.startsWith(':') || part.toLowerCase() === parts[i]!.toLowerCase(),
      )
    )
  })
  if (start?.modal || start?.protected) {
    context.diagnostics.push({
      code: 'unsupported-router',
      message: 'The initial path must be a public, non-modal page',
      span,
    })
    return []
  }
  if (routes.some((r) => r.protected)) natives.ensure(ir.ROUTE_PRUNE, span)
  if (routes.some((r) => r.modal || r.protected)) natives.ensure(ir.ROUTE_NAVIGATE, span)
  if (!start || !initial.startsWith('/')) {
    context.diagnostics.push({
      code: 'unsupported-router',
      message: `No route matches the initial path ${initial}`,
      span,
    })
    return []
  }
  const destination = routes
    .filter((route) => (frame ? route !== routes.at(-1) : route !== start))
    .reduceRight<Node[]>(
      (otherwise, route) => [
        {
          kind: 'when',
          condition: {
            kind: 'invoke',
            function: ir.ROUTE_MATCHES,
            native: true,
            arguments: [entry, ir.text(route.path)],
            type: { kind: 'boolean' },
          },
          then: show(route),
          else: otherwise,
          span,
        },
      ],
      show(frame ? routes.at(-1)! : start),
    )
  return [
    {
      kind: 'element',
      tag: 'Navigation',
      attributes: [],
      events: [],
      model: { place: path, span },
      children: [
        ...show(start, ir.text(initial)),
        {
          kind: 'each',
          items: path,
          item: 'route',
          index: undefined,
          key: undefined,
          children: destination,
          span,
        },
      ],
      span,
    },
  ]
}
