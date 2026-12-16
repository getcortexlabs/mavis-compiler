import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { Stores } from './stores.js'

export type RouteAction = 'push' | 'replace' | 'back' | 'backToRoot'
export interface RouteOperation {
  kind: RouteAction
  frame?: string
  withParents?: boolean
  clearHistory?: boolean
  declaration: ir.FunctionDeclaration
}

interface Frame {
  name: string
  tab?: string
  path: ir.StateReference
  reset: boolean
  initial: string
}

const assign = (target: ir.StateReference, value: ir.Expression, span: ir.Span): ir.Assignment => ({
  kind: 'assign',
  target,
  operator: '=',
  value,
  span,
})

const matches = (left: ir.Expression, tab: string): ir.Expression => ({
  kind: 'comparison',
  operator: '==',
  left,
  right: ir.text(tab),
  type: { kind: 'boolean' },
})

function change(kind: RouteAction, path: ir.StateReference, span: ir.Span): ir.Statement {
  const type = path.type as ir.ArrayType
  const empty: ir.Expression = { kind: 'array', type, elements: [] }
  if (kind === 'backToRoot') return assign(path, empty, span)
  const popped: ir.Expression = {
    kind: 'slice',
    of: path,
    start: { kind: 'literal', value: 0, type: { kind: 'integer' } },
    end: { kind: 'literal', value: -1, type: { kind: 'integer' } },
    type,
  }
  if (kind === 'back') return assign(path, popped, span)
  const next: ir.Expression = { kind: 'local', name: 'to', type: { kind: 'string' } }
  return assign(
    path,
    {
      kind: 'concat',
      parts: [kind === 'replace' ? popped : path, { kind: 'array', elements: [next], type }],
      type,
    },
    span,
  )
}

/** Resolve actions after every RouterView has been placed. Pages are lowered before their host,
 * and the very same page can be pushed from more than one frame. */
export function connectRoutes(
  stores: Stores,
  components: Iterable<ir.Component>,
  operations: Iterable<RouteOperation>,
  diagnostics: ir.Diagnostic[],
): void {
  const frames: Frame[] = [...stores.routerViews.values()]
  let selection: ir.StateReference | undefined
  const update = (
    operation: Pick<RouteOperation, 'kind' | 'withParents' | 'clearHistory'>,
    path: ir.StateReference,
    span: ir.Span,
  ): ir.Statement => {
    const { kind, withParents, clearHistory } = operation
    if (!frames.length) return change(kind, path, span)
    const opens = kind === 'push' || kind === 'replace'
    const list = (values: string[]): ir.Expression => ({
      kind: 'array',
      elements: values.map(ir.text),
      type: path.type as ir.ArrayType,
    })
    return assign(
      path,
      {
        kind: 'invoke',
        native: true,
        function: ir.ROUTE_STACK,
        type: path.type,
        arguments: [
          path,
          opens ? { kind: 'local', name: 'to', type: { kind: 'string' } } : ir.text(''),
          ir.text(kind),
          list(opens ? stores.routes.map((r) => r.path) : []),
          list(withParents ? stores.routes.map((r) => r.parent ?? '') : []),
          { kind: 'literal', value: !!clearHistory, type: { kind: 'boolean' } },
        ],
      },
      span,
    )
  }
  for (const component of components) {
    if (frames.length)
      ir.visit(component, {
        view(node) {
          if (node.kind !== 'navigation') return
          const path = node.destination?.path
          if (path?.kind === 'state' && path.store === ir.ROUTER_STORE) node.includesRoot = true
        },
      })
    const tabs = component.view
    if (tabs.kind !== 'tabs' || !tabs.routed || !tabs.items.length) continue
    const { span } = tabs
    // Use the same first match as the page. A visible literal route can shadow a hidden :param.
    if (stores.routes.some((route) => route.hideTabBar))
      tabs.routed.visibility = stores.routes.map((route) => ({
        pattern: route.path,
        hidden: !!route.hideTabBar,
      }))
    if (selection || (tabs.selection && tabs.selection.kind !== 'state')) {
      diagnostics.push({
        code: 'unsupported-router',
        message: 'Use one RouterTabs with a string ref for its selection',
        span,
      })
      return
    }
    const value = tabs.selection
    // A local v-model must also be addressable from a pushed page. Keep one source of truth,
    // including for programmatic assignments and watchers in the component that owns it.
    if (value?.store) selection = value
    else {
      const state = value ? component.state.find((s) => s.name === value.name) : undefined
      if (value && !state) return
      const name = 'selectedTab'
      const type = { kind: 'string' } as const
      if (state) {
        component.state = component.state.filter((s) => s !== state)
        const local = state.name
        ir.visit(component, {
          expression(node) {
            if (node.kind === 'state' && !node.store && node.name === local) {
              node.name = name
              node.store = ir.ROUTER_STORE
            }
          },
        })
      }
      stores
        .routerStore(span)
        .state.push(
          state ? { ...state, name } : { name, type, initial: ir.text(tabs.items[0]!.id), span },
        )
      selection = { kind: 'state', name, store: ir.ROUTER_STORE, type }
    }
    const next: ir.Expression = { kind: 'local', name: 'newTab', type: selection.type }
    const resets: ir.Statement[] = []
    for (const tab of tabs.items) {
      const path = tab.content.kind === 'navigation' && tab.content.destination?.path
      const frame = path && path.kind === 'state' && frames.find((f) => f.path.name === path.name)
      if (!frame) {
        diagnostics.push({
          code: 'unsupported-router',
          message: 'Each RouterTab needs its own named RouterView',
          span,
        })
        continue
      }
      frame.tab = tab.id
      tab.initial = frame.initial
      if (frame.reset)
        resets.push({
          kind: 'if',
          condition: matches(next, tab.id),
          then: [update({ kind: 'backToRoot' }, frame.path, span)],
          else: [],
          span,
        })
    }
    const select = assign(selection, next, span)
    tabs.selection = resets.length
      ? {
          kind: 'binding',
          value: selection,
          parameter: next.name,
          body: [
            {
              kind: 'if',
              condition: {
                kind: 'comparison',
                operator: '==',
                left: selection,
                right: next,
                type: { kind: 'boolean' },
              },
              then: resets,
              else: [select],
              span,
            },
          ],
        }
      : selection
  }

  if (!selection && frames.length && (frames.length > 1 || frames[0]!.reset)) {
    diagnostics.push({
      code: 'unsupported-router',
      message: 'Multiple RouterViews and backToRootOnReselect require RouterTabs',
      span: stores.all.find((s) => s.name === ir.ROUTER_STORE)!.span,
    })
  }
  for (const operation of operations) {
    const { frame, declaration } = operation
    const { span } = declaration
    if (frame !== undefined) {
      const target = frames.find((f) => f.name === frame)
      if (!target) {
        diagnostics.push({
          code: 'unsupported-router',
          message: `No RouterView is named ${frame}`,
          span,
        })
        continue
      }
      declaration.body = [
        ...(selection && target.tab ? [assign(selection, ir.text(target.tab), span)] : []),
        update(operation, target.path, span),
      ]
    } else if (selection && frames.length) {
      const selected = selection
      // The first tab is also the native fallback for an unknown selection.
      declaration.body = frames.slice(1).reduceRight<ir.Statement[]>(
        (otherwise, frame) =>
          frame.tab
            ? [
                {
                  kind: 'if',
                  condition: matches(selected, frame.tab),
                  then: [update(operation, frame.path, span)],
                  else: otherwise,
                  span,
                },
              ]
            : otherwise,
        [update(operation, frames[0]!.path, span)],
      )
    } else {
      declaration.body = [update(operation, frames[0]?.path ?? stores.routing(span), span)]
    }
  }
}
