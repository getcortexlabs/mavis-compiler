import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import {
  AuthoredFile,
  createProject,
  declareLocal,
  lowerBody,
  lowerExpression,
  lowerType,
  MappedText,
  Models,
  recover,
  typeErrors,
  type Context,
  type Signature,
} from '../../src/index.js'

const PATH = '/mavis-compiler/module.ts'

export interface Lowered {
  models: ir.Model[]
  state: ir.State[]
  functions: ir.FunctionDeclaration[]
  diagnostics: ir.Diagnostic[]
}

/**
 * A framework for the tests alone: every top-level `let` is state, read and written by name,
 * and every interface is a model. Like a real one, it lowers nothing that does not type-check.
 */
export function lower(source: string): Lowered {
  const mapped = new MappedText(new AuthoredFile('module.ts', source))
  mapped.copy({ start: 0, end: source.length })
  mapped.add('\nexport {}\n')
  const { text, origin } = mapped.finish()
  const project = createProject([{ path: PATH, text }])
  const { checker } = project
  const file = project.program.getSourceFile(PATH)!
  const symbol = (node: ts.Node) => checker.getSymbolAtLocation(node)

  const states = new Map<ts.Symbol | undefined, ir.StateReference>()
  const functions = new Map<ts.Symbol | undefined, Signature>()
  const models = new Models(checker)
  const context: Context = {
    program: project.program,
    checker,
    bindings: {
      read: (node) => states.get(symbol(node)),
      function: (node) => functions.get(symbol(node)),
      emission: () => undefined,
    },
    models,
    locals: new Map(),
    variables: new Map(),
    diagnostics: typeErrors(project, file, (range) => origin.locate(range)!),
    span: (node) => origin.locate({ start: node.getStart(), end: node.getEnd() })!,
  }

  if (context.diagnostics.length > 0) {
    return { models: [], state: [], functions: [], diagnostics: context.diagnostics }
  }

  const interfaces = file.statements.filter(ts.isInterfaceDeclaration).map((declaration) => {
    const model: ir.Model = {
      name: declaration.name.text,
      fields: [],
      span: context.span(declaration),
    }
    const type = checker.getTypeAtLocation(declaration.name)
    models.declare(declaration, type, model)
    return { model, type, declaration }
  })
  for (const { model, type, declaration } of interfaces) {
    model.fields = checker.getPropertiesOfType(type).flatMap(
      (property) =>
        recover(context.diagnostics, () => [
          {
            name: property.name,
            type: lowerType(checker.getTypeOfSymbol(property), declaration, context),
          },
        ]) ?? [],
    )
  }

  const variables = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
  const declarations = file.statements.filter(ts.isFunctionDeclaration)
  for (const { name } of variables) {
    recover(context.diagnostics, () => {
      const type = lowerType(checker.getTypeAtLocation(name), name, context)
      states.set(symbol(name), { kind: 'state', name: name.getText(), type })
    })
  }
  for (const declaration of declarations) {
    recover(context.diagnostics, () => {
      const returned = checker.getReturnTypeOfSignature(
        checker.getSignatureFromDeclaration(declaration)!,
      )
      functions.set(symbol(declaration.name!), {
        name: declaration.name!.text,
        parameters: declaration.parameters.map(({ name }) => ({
          name: name.getText(),
          type: lowerType(checker.getTypeAtLocation(name), name, context),
        })),
        result:
          returned.flags & ts.TypeFlags.Void
            ? undefined
            : lowerType(returned, declaration, context),
      })
    })
  }

  return {
    models: models.all,
    state: variables.flatMap((variable) => {
      const reference = states.get(symbol(variable.name))
      const initial =
        reference &&
        recover(context.diagnostics, () => lowerExpression(variable.initializer!, context))
      return initial
        ? [{ name: reference.name, type: reference.type, initial, span: context.span(variable) }]
        : []
    }),
    functions: declarations.flatMap((declaration) => {
      const signature = functions.get(symbol(declaration.name!))
      if (!signature) return []
      declaration.parameters.forEach(({ name }, position) => {
        if (ts.isIdentifier(name)) declareLocal(context, name, signature.parameters[position]!.type)
      })
      return [
        {
          ...signature,
          body: lowerBody(declaration.body!, { ...context, result: signature.result }),
          span: context.span(declaration),
        },
      ]
    }),
    diagnostics: context.diagnostics,
  }
}
