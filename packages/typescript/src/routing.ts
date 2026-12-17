import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { Stores } from './stores.js'

export type RouteAction = 'push' | 'replace' | 'back' | 'backToRoot'
export interface RouteOperation {
  kind: RouteAction
  resultKind?: ir.RouteResult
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
  const list = (values: string[]): ir.Expression => ({
    kind: 'array',
    elements: values.map(ir.text),
    type: { kind: 'array', element: { kind: 'string' } },
  })
  const frames: Frame[] = [...stores.routerViews.values()]
  let selection: ir.StateReference | undefined
  let hostComponent: ir.Component | undefined
  const update = (
    operation: Pick<RouteOperation, 'kind' | 'withParents' | 'clearHistory' | 'resultKind'>,
    path: ir.StateReference,
    span: ir.Span,
  ): ir.Statement => {
    const { kind, withParents, clearHistory } = operation
    if (!frames.length) return change(kind, path, span)
    const opens = kind === 'push' || kind === 'replace'
    const guard = stores.routerGuard
    const controlled = opens && (guard || stores.routes.some((r) => r.modal))

    return assign(
      path,
      {
        kind: 'invoke',
        native: true,
        function: controlled ? ir.ROUTE_NAVIGATE : ir.ROUTE_STACK,
        type: path.type,
        arguments: [
          path,
          opens ? { kind: 'local', name: 'to', type: { kind: 'string' } } : ir.text(''),
          ir.text(controlled && kind === 'push' && operation.resultKind ? 'pushForResult' : kind),
          list(opens ? stores.routes.map((r) => r.path) : []),
          list(withParents ? stores.routes.map((r) => r.parent ?? '') : []),
          { kind: 'literal', value: !!clearHistory, type: { kind: 'boolean' } },
          ...(controlled
            ? [
                list(stores.routes.filter((r) => r.modal).map((r) => r.path)),
                list(stores.routes.filter((r) => r.protected).map((r) => r.path)),
                guard?.allowed ??
                  ({ kind: 'literal', value: true, type: { kind: 'boolean' } } as const),
                ir.text(guard?.redirect ?? ''),
                ir.text(guard?.query ?? ''),
              ]
            : []),
        ],
      },
      span,
    )
  }
  const views = [...components]
  const inputs = views.flatMap((c) =>
    c.props.flatMap((p) => {
      if (!p.routeInput) return []
      const { source } = p.routeInput
      const state = stores.all
        .find((s) => s.name === source.store)
        ?.state.find((f) => f.name === source.name)
      if (!state) throw new Error('Missing route input ' + source.name)
      return [{ ...p.routeInput, initial: state.initial }]
    }),
  )
  let zoom = false
  for (const c of views)
    ir.visitViews([c.view], {
      view(node) {
        if (node.kind === 'picture' && node.zoomRoute) zoom = true
      },
    })
  const headers = new Set<string>()
  if (stores.routeHistory)
    for (const c of views)
      ir.visit(c, {
        view(node) {
          if (node.kind === 'button' && node.history?.hold) headers.add(c.name)
        },
      })
  for (const component of views) {
    const screen = component.view
    if (headers.size && screen.kind === 'screen' && !screen.bar) {
      ir.visit(component, {
        view(node) {
          if (
            (node.kind === 'instance' && headers.has(node.component)) ||
            (node.kind === 'button' && node.history?.hold)
          )
            screen.backButtonHidden = true
        },
      })
    }
    let host = false
    if (frames.length)
      ir.visit(component, {
        view(node) {
          if (node.kind !== 'navigation') return
          const path = node.destination?.path
          if (path?.kind === 'state' && path.store === ir.ROUTER_STORE) {
            host = true
            hostComponent = component
            node.includesRoot = true
            if (inputs.length) {
              const frame = frames.find((f) => f.path.name === path.name)!
              node.formFrame = { name: frame.name, fields: inputs.map((i) => i.source.name) }
              const router = stores.routerStore(node.span)
              router.routeInputs = inputs
              router.routeResults = frames.map((f) => ({ name: f.name, path: f.path.name }))
            }
            if (stores.pageState)
              node.routeFrame = frames.find((f) => f.path.name === path.name)?.name
            if (zoom || stores.pageState || stores.routes.some((r) => r.modal))
              node.routeModals = stores.routes.map(({ path: pattern, modal }) => ({
                pattern,
                modal,
              }))
          }
        },
      })
    // On sign-out, an inactive frame must not expose an old protected page
    // on reselect or a native Back gesture. Keep the public prefix of each frame.
    if (host && stores.routerGuard) {
      const { allowed } = stores.routerGuard
      const { span } = component

      component.watchers.push({
        sources: [{ source: allowed, value: undefined, previous: undefined }],
        immediate: false,
        span,
        body: [
          {
            kind: 'if',
            condition: { kind: 'not', operand: allowed, type: { kind: 'boolean' } },
            span,
            else: [],
            then: frames.map((frame) =>
              assign(
                frame.path,
                {
                  kind: 'invoke',
                  native: true,
                  function: ir.ROUTE_PRUNE,
                  type: frame.path.type,
                  arguments: [
                    frame.path,
                    list(stores.routes.map((r) => r.path)),
                    list(stores.routes.filter((r) => r.protected).map((r) => r.path)),
                    ir.text(frame.initial),
                  ],
                },
                span,
              ),
            ),
          },
        ],
      })
    }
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

  const links = stores.routeLinks
  if (hostComponent && links && frames.length) {
    const { span } = hostComponent
    const missing = [...links.frames, ...(links.fallback ? [links.fallback] : [])].find(
      (name) => !frames.some((f) => f.name === name),
    )
    if (hostComponent.links || missing) {
      diagnostics.push({
        code: 'unsupported-link',
        span,
        message: missing
          ? 'No RouterView is named ' + missing
          : 'Use either router links or onLink on the host',
      })
    } else {
      hostComponent.routeScheme = links.scheme
      const type = { kind: 'string' } as const
      const to: ir.LocalReference = { kind: 'local', name: 'to', type }
      const url: ir.LocalReference = { kind: 'local', name: 'mvURL', type }
      const selected = selection
      const frame: ir.Expression | undefined = links.fallback
        ? {
            kind: 'invoke',
            function: ir.ROUTE_FRAME,
            native: true,
            arguments: [to, list(links.frames), ir.text(links.fallback)],
            type,
          }
        : selected
      const enter = (f: Frame): ir.Statement[] => [
        ...(links.fallback && selected && f.tab ? [assign(selected, ir.text(f.tab), span)] : []),
        update({ kind: 'push', withParents: true }, f.path, span),
      ]
      const dispatch = frames.slice(1).reduceRight<ir.Statement[]>(
        (otherwise, f) =>
          frame
            ? [
                {
                  kind: 'if',
                  condition: matches(frame, links.fallback ? f.name : (f.tab ?? f.name)),
                  then: enter(f),
                  else: otherwise,
                  span,
                },
              ]
            : otherwise,
        enter(frames[0]!),
      )
      hostComponent.links = {
        event: 'link',
        parameters: [url.name],
        body: [
          {
            kind: 'let',
            name: to.name,
            mutable: false,
            span,
            type,
            value: {
              kind: 'invoke',
              native: true,
              function: ir.ROUTE_LINK,
              arguments: [url, ir.text(links.scheme), list(stores.routes.map((r) => r.path))],
              type,
            },
          },
          {
            kind: 'if',
            span,
            condition: { kind: 'not', operand: matches(to, ''), type: { kind: 'boolean' } },
            then: dispatch,
            else: [],
          },
        ],
      }
    }
  }
  if (stores.pageState && frames.length && !stores.routeRestore)
    diagnostics.push({
      code: 'unsupported-router',
      span: stores.pageState,
      message: 'usePageState requires a router with a supported restore adapter',
    })
  if (stores.routeRestore && frames.length) {
    const store = stores.all.find((s) => s.name === ir.ROUTER_STORE)!
    store.routeRestore = {
      ...stores.routeRestore,
      frames: frames.map((f) => ({ name: f.name, path: f.path.name, initial: f.initial })),
      patterns: stores.routes.map((r) => r.path),
      restricted: stores.routes.filter((r) => r.protected).map((r) => r.path),
      modals: stores.routes.filter((r) => r.modal).map((r) => r.path),
      allowed: stores.routerGuard?.allowed,
    }
  }
  const historySpan = stores.routeHistory ?? stores.routeIntent?.span
  if (historySpan) {
    if (!frames.length) {
      // A refused page also prevents its host from being placed. Report the
      // original page error once, but diagnose an actually missing frame.
      if (!stores.routes.some((r) => r.native && r.file && stores.shownAt(r.file) === null))
        diagnostics.push({
          code: 'unsupported-router',
          message: 'Navigation history needs a NativeScript RouterView',
          span: historySpan,
        })
    } else
      stores.routerStore(historySpan).routeHistory = {
        patterns: stores.routes.map((r) => r.path),
        selection,
        frames: frames.map((f) => ({ name: f.name, path: f.path.name, tab: f.tab })),
      }
  }
  if (stores.routeIntent && frames.length) {
    const { span, value } = stores.routeIntent
    const login = stores.routes.find((r) => r.path === value.login)
    const tabs = hostComponent?.view
    if (
      !login?.modal ||
      !selection ||
      selection.store !== value.selected.store ||
      selection.name !== value.selected.name ||
      tabs?.kind !== 'tabs' ||
      ![value.primary.frame, value.other.frame].every((name) =>
        frames.some((f) => f.name === name && f.tab === name),
      ) ||
      (stores.routerGuard &&
        (stores.routerGuard.allowed.name !== value.session.name ||
          stores.routerGuard.allowed.store !== value.session.store))
    ) {
      diagnostics.push({
        code: 'unsupported-router',
        message:
          'A suspended intent needs its login modal, session guard and target tabs with a shared selection',
        span,
      })
    } else {
      tabs.intentAlert = { title: value.alert.title, ok: value.alert.ok }
      const store = stores.routerStore(span)
      store.routeIntent = { ...value, parents: stores.routes.map((r) => r.parent ?? '') }
      store.routeResults = frames.map((f) => ({ name: f.name, path: f.path.name }))
    }
  }
  if (stores.afterNavigation && frames.length) {
    const store = stores.all.find((s) => s.name === ir.ROUTER_STORE)!
    store.routeHooks = {
      frames: frames.map((f) => ({ name: f.name, path: f.path.name })),
      writes: stores.afterNavigation,
    }
  }
  if (stores.routeLimits && frames.length) {
    const store = stores.all.find((s) => s.name === ir.ROUTER_STORE)!
    store.routeDiagnostics = {
      ...stores.routeLimits,
      selection,
      patterns: stores.routes.map((r) => r.path),
      frames: frames.map((f) => ({ name: f.name, path: f.path.name, tab: f.tab })),
    }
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
    if (operation.resultKind && frames.length)
      stores.routerStore(span).routeResults = frames.map((f) => ({
        name: f.name,
        path: f.path.name,
      }))
    const run = (path: ir.StateReference): ir.Statement[] => {
      const move = update(operation, path, span)
      const type = operation.resultKind
      if (!type) return [move]
      const key = ir.text(frames.find((f) => f.path.name === path.name)?.name ?? 'default')
      if (operation.kind === 'back')
        return [
          {
            kind: 'call',
            native: true,
            function: ir.routeReply(type),
            arguments: [key, path, { kind: 'local', name: 'answer', type: { kind: type } }],
            span,
          },
          move,
        ]
      const previous: ir.LocalReference = { kind: 'local', name: 'previous', type: path.type }
      return [
        { kind: 'let', mutable: false, name: previous.name, value: path, type: path.type, span },
        move,
        {
          kind: 'return',
          value: {
            kind: 'invoke',
            native: true,
            function: ir.routeWait(type),
            awaited: true,
            arguments: [
              key,
              path,
              previous,
              { kind: 'local', name: 'to', type: { kind: 'string' } },
            ],
            type: ir.optional({ kind: type }),
          },
          span,
        },
      ]
    }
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
        ...run(target.path),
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
                  then: run(frame.path),
                  else: otherwise,
                  span,
                },
              ]
            : otherwise,
        run(frames[0]!.path),
      )
    } else {
      declaration.body = run(frames[0]?.path ?? stores.routing(span))
    }
  }
}
