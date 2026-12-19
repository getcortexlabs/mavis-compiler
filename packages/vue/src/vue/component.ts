import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  Models,
  typeErrors,
  type Context,
  type Project,
  type Range,
} from '@getcortexlabs/mavis-compiler-typescript'
import type { Node } from '@getcortexlabs/mavis-compiler-ui'
import { ComponentBindings } from './bindings.js'
import { lowerScript, type Script } from './script.js'
import { TemplateScope } from './scope.js'
import type { Source } from './source.js'
import { lowerTemplate, slotParameters, slotsOf, type Imported } from './template.js'

export interface VueComponent extends Script {
  slots: ir.SlotDeclaration[]
  root: Node
}

/** Where the module of a component is in a project that holds those of all of them. */
export function virtualPath(path: string): string {
  return `${path}.ts`
}

export function lowerSource(
  source: Source,
  project: Project,
  shared: Models,
  imported: Imported,
  diagnostics: ir.Diagnostic[],
): VueComponent | undefined {
  const { file, module } = source
  const typed = project.program.getSourceFile(virtualPath(source.path))
  if (!typed) throw new Error(`${virtualPath(source.path)} is not in the program`)

  const nowhere = file.span(0, 0)
  const locate = (range: Range) => module.origin.locate(range) ?? nowhere
  const errors = typeErrors(project, typed, locate)
  if (errors.length > 0) {
    const written = errors.filter((error) => error.span !== nowhere)
    diagnostics.push(...(written.length > 0 ? written : errors))
    return undefined
  }

  const scope = new TemplateScope(typed, project.checker)
  const bindings = new ComponentBindings(project.checker, scope)
  const context: Context = {
    program: project.program,
    checker: project.checker,
    natives: project.natives,
    shared: project.shared,
    stores: project.stores,
    bindings,
    models: new Models(project.checker, shared),
    locals: new Map(),
    variables: new Map(),
    diagnostics,
    span: (node) => locate({ start: node.getStart(), end: node.getEnd() }),
  }
  const script = lowerScript(
    typed.statements.filter((statement) => statement.getStart() < module.scriptEnd),
    bindings,
    context,
  )
  // Staging refs only transport arguments to the router. A mounted form reads
  // immutable props, even when another instance opens on top of it.
  const inputs = source.setup?.formInputs
  if (inputs)
    for (const field of [...script.state, ...script.computed]) {
      // State references may be interned and shared with the presenting component.
      if ('initial' in field) field.initial = structuredClone(field.initial)
      else {
        field.value = structuredClone(field.value)
        if (field.dependencies) field.dependencies = structuredClone(field.dependencies)
      }
      const expressions =
        'initial' in field ? [field.initial] : [field.value, ...(field.dependencies ?? [])]
      for (const value of expressions)
        ir.visitExpression(value, field.span, {
          expression(e) {
            if (e.kind !== 'state' || !e.store || !inputs.names.includes(e.name)) return
            if (!script.props.some((p) => p.name === e.name))
              script.props.push({
                name: e.name,
                type: e.type,
                span: field.span,
                routeInput: { source: { ...e }, pattern: inputs.pattern },
              })
            delete e.store
            Object.assign(e, { kind: 'prop' })
          },
        })
    }
  const draft = source.setup?.draft
  if (draft && project.stores) {
    const state = script.state.find((s) => s.name === draft.ref)
    if (state && state.type.kind === 'object') {
      state.pageState = {
        key: draft.key,
        field: 'model',
        limit: 8192,
        restoreModel: 'mvRestoreDraft',
      }
      project.stores.pageState = state.span
      if (!script.props.some((p) => p.routeEntry))
        script.props.push({
          name: 'mvRouteEntry',
          routeEntry: true,
          type: { kind: 'string' },
          span: state.span,
        })
    }
  }
  const index = source.setup?.index
  if (index && project.stores) {
    const state = script.state.find((s) => s.name === index.ref)
    if (state && state.type.kind === 'double') {
      state.pageState = { key: index.key, field: index.field, limit: 10, indexCount: index.count }
      project.stores.pageState = state.span
      if (!script.props.some((p) => p.routeEntry))
        script.props.push({
          name: 'mvRouteEntry',
          routeEntry: true,
          type: { kind: 'string' },
          span: state.span,
        })
    } else
      diagnostics.push({
        code: 'unsupported-route',
        message: 'A restored index needs a numeric ref',
        span: nowhere,
      })
  }
  if (
    source.nativeScript &&
    [...imported.values()].some((c) => c?.props.some((p) => p.routeEntry)) &&
    !source.router &&
    !script.props.some((p) => p.routeEntry)
  )
    script.props.push({
      name: 'mvRouteEntry',
      routeEntry: true,
      type: { kind: 'string' },
      span: nowhere,
    })
  const root = lowerTemplate(source, scope, context, imported)
  return (
    root && {
      ...script,
      slots: slotParameters(slotsOf(source.template), root, diagnostics),
      root,
    }
  )
}
