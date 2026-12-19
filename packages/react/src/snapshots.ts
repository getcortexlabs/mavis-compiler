import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Imported } from '@getcortexlabs/mavis-compiler-frontend'
import { changingReads, type Held } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import type { ReactBindings } from './bindings.js'
import { trackArrayIdentity } from './identity.js'

type Call = ir.Call | ir.Invocation
interface Access {
  reads: Held[]
  calls: Call[]
  needs: Set<string>
}

/** Each render creates its own closures. Explicit reads use that render's values across helper
 * calls. An updater's argument reads pending native state and is deliberately left live. */
export function snapshotHandlers(
  component: ir.Component,
  bindings: ReactBindings,
  source: ts.SourceFile,
  imported: Imported,
  diagnostics: ir.Diagnostic[],
) {
  const held = new Map<string, Held>()
  const names = new Map<string, string>()
  const used = new Set<string>()
  const collectNames = (node: ts.Node) => {
    if (ts.isIdentifier(node)) used.add(node.text)
    ts.forEachChild(node, collectNames)
  }
  collectNames(source)
  if (bindings.refs.size) {
    const refs = new Set([...bindings.refs.values()].map((ref) => ref.name))
    diagnostics.push(...changingReads(component, refs).filter((d) => d.code === 'unsupported-ref'))
  }
  trackArrayIdentity(component, bindings, imported, diagnostics, used)
  function capture(value: Held) {
    if (!names.has(value.name)) {
      let name = 'render_' + value.name
      while (used.has(name)) name += '_'
      names.set(value.name, name)
      used.add(name)
      held.set(value.name, { ...value })
    }
  }
  if (bindings.pure.length) {
    const computed = bindings.pure.map(({ value, span }) => ({
      name: '',
      value,
      type: value.type,
      span,
    }))
    diagnostics.push(
      ...changingReads({ ...component, computed }).filter((d) =>
        computed.some((p) => p.span === d.span),
      ),
    )
  }
  const scopes = new Map<ir.Statement[], Access>()
  const ownedCalls = new Set<Call>()
  for (const body of ir.bodies(component)) {
    const reads: Held[] = [],
      calls: Call[] = [],
      needs = new Set<string>()
    ir.visitStatements(body, {
      expression(e) {
        if (
          (e.kind === 'state' || e.kind === 'computed' || e.kind === 'prop') &&
          bindings.captured.has(e)
        ) {
          capture(e)
          reads.push(e)
          needs.add(e.name)
        }
        if (e.kind === 'invoke') calls.push(e)
      },
      statement(s) {
        if (s.kind === 'call') calls.push(s)
        if (
          (s.kind === 'assign' && s.target.kind === 'member') ||
          ((s.kind === 'append' ||
            s.kind === 'remove' ||
            s.kind === 'sort' ||
            s.kind === 'put' ||
            s.kind === 'delete') &&
            s.target.kind !== 'local')
        ) {
          diagnostics.push({
            code: 'unsupported-state',
            message: 'Replace React state and props immutably using a state setter',
            span: s.span,
          })
        }
      },
    })
    calls.forEach((c) => ownedCalls.add(c))
    scopes.set(body, { reads, calls: [...new Set(calls)], needs })
  }
  const functions = new Map(component.functions.map((f) => [f.name, scopes.get(f.body)!]))
  for (let grew = true; grew;) {
    grew = false
    for (const scope of scopes.values())
      for (const call of scope.calls) {
        for (const key of functions.get(call.function)?.needs ?? []) {
          if (!scope.needs.has(key)) {
            scope.needs.add(key)
            grew = true
          }
        }
      }
  }
  const local = (key: string): ir.LocalReference => ({
    kind: 'local',
    name: names.get(key)!,
    type: held.get(key)!.type,
  })
  function pass(call: Call, render: boolean) {
    for (const key of functions.get(call.function)?.needs ?? [])
      call.arguments.push(render ? { ...held.get(key)! } : local(key))
  }
  ir.visit(component, {
    expression(e) {
      if (e.kind === 'invoke' && !ownedCalls.has(e)) pass(e, true)
    },
    statement(s) {
      if (s.kind === 'call' && !ownedCalls.has(s)) pass(s, true)
    },
  })
  const provided = new Set<string>()
  const helpers = new Map(component.functions.map((f) => [f.body, f]))
  for (const [body, scope] of scopes) {
    for (const read of new Set(scope.reads)) Object.assign(read, local(read.name))
    scope.calls.forEach((call) => pass(call, false))
    const fn = helpers.get(body)
    for (const key of scope.needs) {
      const { name, type } = local(key)
      if (fn) fn.parameters.push({ name, type })
      else provided.add(key)
    }
  }
  if (provided.size)
    component.captures = [...provided].map((key) => ({
      name: names.get(key)!,
      value: held.get(key)!,
    }))
}
