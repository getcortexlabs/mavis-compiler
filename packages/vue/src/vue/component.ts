import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import {
  Models,
  typeErrors,
  type Context,
  type Project,
  type Range,
} from '@rafaelaugusto/mavis-compiler-typescript'
import type { Node } from '@rafaelaugusto/mavis-compiler-ui'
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
  const root = lowerTemplate(source, scope, context, imported)
  return (
    root && {
      ...script,
      slots: slotParameters(slotsOf(source.template), root, diagnostics),
      root,
    }
  )
}
