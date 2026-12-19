import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Imported } from '@getcortexlabs/mavis-compiler-frontend'
import type { ReactBindings } from './bindings.js'

const stringType = { kind: 'string' } as const
const freshIdentity = (): ir.FreshIdentity => ({ kind: 'freshIdentity', type: stringType })

/** Swift arrays have value semantics and Kotlin lists compare their contents. Track a separate
 * identity only for arrays observed by hooks. A child that needs it requests a companion prop,
 * which its parent supplies from the original state, prop or memo. */
export function trackArrayIdentity(
  component: ir.Component,
  bindings: ReactBindings,
  imported: Imported,
  diagnostics: ir.Diagnostic[],
  used: Set<string>,
) {
  const states = new Map<string, ir.StateReference>()
  const props = new Map<string, ir.PropReference>()
  const memos = new Map<string, ir.ComputedReference>()
  const declarations = new WeakMap<ir.LocalReference, ir.Let>()
  const locals = new Map<ir.Let, ir.LocalReference>()
  const pending: { owner: string | ir.Let; target: ir.LocalReference | ir.StateReference }[] = []
  const nameFor = (variable: string) => {
    let name = 'identity_' + variable
    while (used.has(name)) name += '_'
    used.add(name)
    return name
  }

  function identity(value: ir.Expression, span: ir.Span): ir.Expression {
    switch (value.kind) {
      case 'state': {
        let id = states.get(value.name)
        if (!id) {
          id = { kind: 'state', name: nameFor(value.name), type: stringType }
          states.set(value.name, id)
          pending.push({ owner: value.name, target: id })
          component.state.push({ name: id.name, type: stringType, initial: freshIdentity(), span })
        }
        return { ...id }
      }
      case 'local': {
        const owner = declarations.get(value)
        if (!owner) break
        let id = locals.get(owner)
        if (!id) {
          id = { kind: 'local', name: nameFor(owner.name), type: stringType }
          locals.set(owner, id)
          pending.push({ owner, target: id })
        }
        return { ...id }
      }
      case 'prop': {
        let id = props.get(value.name)
        if (!id) {
          id = { kind: 'prop', name: nameFor(value.name), type: stringType }
          props.set(value.name, id)
          component.props.push({ name: id.name, type: stringType, identityOf: value.name, span })
        }
        return { ...id }
      }
      case 'computed': {
        const declaration = component.computed.find((c) => c.name === value.name)!
        if (!declaration.dependencies) {
          if (['prop', 'state', 'computed'].includes(declaration.value.kind))
            return identity(declaration.value, span)
          break
        }
        let id = memos.get(value.name)
        if (!id) {
          id = { kind: 'computed', name: nameFor(value.name), type: stringType }
          memos.set(value.name, id)
          component.computed.push({
            name: id.name,
            type: stringType,
            value: identity(declaration.value, span),
            dependencies: declaration.dependencies,
            span,
          })
        }
        return { ...id }
      }
      case 'array':
      case 'concat':
      case 'sequence':
      case 'slice':
      case 'sorted':
      case 'split':
        return freshIdentity()
      case 'conditional':
        return {
          ...value,
          type: stringType,
          then: companion(value.then, span),
          else: companion(value.else, span),
        }
      case 'traverse':
        if (value.method === 'map' || value.method === 'filter') return freshIdentity()
        break
    }
    diagnostics.push({
      code: 'unsupported-dependencies',
      message:
        'To observe this array by reference, use array state, a prop or a memoized map or filter. You can also list the scalar values the hook observes.',
      span,
    })
    return ir.text('')
  }

  function key(value: ir.Expression, span: ir.Span) {
    if (value.type.kind !== 'array') return value
    if (value.kind === 'state' || value.kind === 'prop' || value.kind === 'computed')
      return identity(value, span)
    diagnostics.push({
      code: 'unsupported-dependencies',
      message: 'Give this array a state, prop or memo binding before using it as a hook dependency',
      span,
    })
    return ir.text('')
  }

  function companion(value: ir.Expression, span: ir.Span) {
    const id = identity(value, span)
    if (bindings.captured.has(value)) bindings.captured.add(id)
    return id
  }

  const children = new Map(
    [...imported.values()].flatMap((child) => (child ? [[child.name, child] as const] : [])),
  )
  ir.visitViews([component.view], {
    view(view) {
      if (view.kind !== 'instance') return
      for (const prop of children.get(view.component)?.props ?? []) {
        if (!prop.identityOf) continue
        const arg = view.props.find((p) => p.name === prop.identityOf)
        if (arg) view.props.push({ name: prop.name, value: identity(arg.value, view.span) })
      }
    },
  })
  for (const watcher of component.watchers)
    for (const source of watcher.sources) source.source = key(source.source, watcher.span)

  // Synthetic memo keys share the source memo's dependency array. Resolve it once, in place.
  const resolved = new Set<ir.Expression[]>()
  for (const memo of component.computed) {
    const deps = memo.dependencies
    if (!deps || resolved.has(deps)) continue
    resolved.add(deps)
    for (const [i, dep] of deps.entries()) deps[i] = key(dep, memo.span)
  }
  if (!states.size) return

  // Bind local reads to declarations within their lexical block, including assignments in
  // branches. Reusing one locally created array must pass the same identity every time.
  const writes = new Map<string | ir.Let, ir.Assignment[]>()
  function collect(body: ir.Statement[], scope: Map<string, ir.Let>) {
    for (const statement of body) {
      if (statement.kind === 'loop') {
        collect([statement.variable, ...statement.body, statement.step], new Map(scope))
        continue
      }
      if (statement.kind === 'iterate') {
        const inner = new Map(scope)
        inner.delete(statement.item)
        if (statement.index !== undefined) inner.delete(statement.index)
        collect(statement.body, inner)
        continue
      }
      if (statement.kind === 'if') {
        collect(statement.then, new Map(scope))
        collect(statement.else, new Map(scope))
        continue
      }
      ir.visitStatements([statement], {
        expression(value) {
          if (value.kind !== 'local') return
          const decl = scope.get(value.name)
          if (decl) declarations.set(value, decl)
        },
      })
      if (statement.kind === 'let') scope.set(statement.name, statement)
      if (statement.kind !== 'assign' || statement.target.type.kind !== 'array') continue
      const target = statement.target
      const owner =
        target.kind === 'state'
          ? target.name
          : target.kind === 'local'
            ? scope.get(target.name)
            : undefined
      if (owner !== undefined) {
        const list = writes.get(owner) ?? []
        list.push(statement)
        writes.set(owner, list)
      }
    }
  }
  const bodies = ir.bodies(component)
  for (const body of bodies) collect(body, new Map())
  const companions = new Map<ir.Assignment, ir.Assignment>()
  const initializers = new Map<ir.Let, ir.Let>()
  for (const { owner, target } of pending) {
    if (typeof owner !== 'string') {
      initializers.set(owner, {
        ...owner,
        name: target.name,
        type: stringType,
        value: companion(owner.value, owner.span),
        mutable: writes.has(owner),
      })
    }
    for (const write of writes.get(owner) ?? []) {
      const value = companion(write.value, write.span)
      companions.set(write, {
        kind: 'assign',
        target: { ...target },
        operator: '=',
        value,
        span: write.span,
      })
    }
  }

  function insert(body: ir.Statement[]) {
    for (let i = body.length - 1; i >= 0; i--) {
      const statement = body[i]!
      if (statement.kind === 'loop' || statement.kind === 'iterate') insert(statement.body)
      else if (statement.kind === 'if') {
        insert(statement.then)
        insert(statement.else)
      } else if (statement.kind === 'let') {
        const init = initializers.get(statement)
        if (init) body.splice(i + 1, 0, init)
      } else if (statement.kind === 'assign') {
        const update = companions.get(statement)
        if (update) body.splice(i, 0, update)
      }
    }
  }
  bodies.forEach(insert)
}
