import { dirname, resolve } from 'node:path'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import type { Shown } from '../stores.js'
import { TEMPLATE_SCOPE } from '../symbols.js'
import { refuse, type Context } from './context.js'
import { lowerExpression } from './expression.js'
import { conform } from './type.js'

const CODE = 'unsupported-navigation'

/**
 * What a name is declared as, followed from the template to the script: an import, or the
 * function that the module of a NativeScript-Vue template declares.
 */
export function declarationOf(
  name: ts.Identifier,
  checker: ts.TypeChecker,
): ts.Declaration | undefined {
  const declared = checker.getSymbolAtLocation(name)?.declarations?.[0]
  if (!declared || !ts.isBindingElement(declared)) return declared
  const holder = declared.parent.parent
  const isScope =
    ts.isVariableDeclaration(holder) &&
    holder.initializer !== undefined &&
    ts.isIdentifier(holder.initializer) &&
    holder.initializer.text === TEMPLATE_SCOPE
  if (!isScope) return declared
  for (const statement of declared.getSourceFile().statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name.text) return statement
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined
    if (clause?.name?.text === name.text) return clause
    const bound = clause?.namedBindings
    const specifier =
      bound && ts.isNamedImports(bound)
        ? bound.elements.find((element) => element.name.text === name.text)
        : undefined
    if (specifier) return specifier
  }
  return declared
}

/** Whether a name is the `$navigateTo` or `$navigateBack` that nativescript-vue gives. */
function isNavigation(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  const declaration = declarationOf(name, checker)
  if (!declaration) return false
  if (ts.isImportSpecifier(declaration)) {
    const from = declaration.parent.parent.parent.moduleSpecifier
    return ts.isStringLiteral(from) && from.text === 'nativescript-vue'
  }
  return (
    ts.isFunctionDeclaration(declaration) &&
    declaration.body === undefined &&
    declaration.getSourceFile().fileName.endsWith('.vue.ts')
  )
}

/** The component that a name imported from a `.vue` file is, once that file has been read. */
function componentOf(name: ts.Identifier, context: Context): Shown | null | undefined {
  const declaration = declarationOf(name, context.checker)
  const from =
    declaration && ts.isImportClause(declaration) ? declaration.parent.moduleSpecifier : undefined
  if (!from || !ts.isStringLiteral(from) || !from.text.endsWith('.vue')) return undefined
  const file = declaration!.getSourceFile().fileName
  return context.stores?.shownAt(resolve(dirname(file), from.text))
}

/**
 * `$navigateTo(Detail, { props: { expense } })`, which opens a screen over the others in the Frame
 * of a NativeScript app, and `$navigateBack()`, which takes the one on top away.
 */
export function frameUpdates(node: ts.Expression, context: Context): ir.Statement[] | undefined {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined
  const called = node.expression
  if (called.text !== '$navigateTo' && called.text !== '$navigateBack') return undefined
  const stores = context.stores
  if (!stores || !isNavigation(called, context.checker)) return undefined
  const span = context.span(node)
  const path = stores.frame(span)
  const list = path.type as ir.ArrayType
  const fail = (at: ts.Node, message: string) => refuse(context, at, CODE, message)
  if (called.text === '$navigateBack') {
    if (node.arguments.length > 0) throw fail(node, '$navigateBack takes nothing, for now')
    const integer = (value: number): ir.Expression => ({
      kind: 'literal',
      value,
      type: { kind: 'integer' },
    })
    const value: ir.Expression = {
      kind: 'slice',
      of: path,
      start: integer(0),
      end: integer(-1),
      type: list,
    }
    return [{ kind: 'assign', target: path, operator: '=', value, span }]
  }
  const [target, options, ...more] = node.arguments
  if (more.length > 0) throw fail(more[0]!, '$navigateTo takes a component and its props')
  const shown = target && ts.isIdentifier(target) ? componentOf(target, context) : undefined
  if (shown === null) return []
  if (!shown)
    throw fail(
      target ?? node,
      'Open a component imported from a .vue file, as $navigateTo(Detail, { props: { item } })',
    )
  const given = new Map<string, ir.Expression>()
  if (options) {
    if (!ts.isObjectLiteralExpression(options))
      throw fail(options, 'Write the options in place, as { props: { item } }')
    for (const option of options.properties) {
      const named = option.name && ts.isIdentifier(option.name) ? option.name.text : undefined
      if (named !== 'props' || !ts.isPropertyAssignment(option))
        throw fail(
          option,
          '$navigateTo takes props, for now: the Frame animates each screen as the platform does',
        )
      if (!ts.isObjectLiteralExpression(option.initializer))
        throw fail(option.initializer, 'Write the props in place, as { props: { item } }')
      for (const prop of option.initializer.properties) {
        const name = prop.name && ts.isIdentifier(prop.name) ? prop.name.text : undefined
        const written = ts.isPropertyAssignment(prop)
          ? prop.initializer
          : ts.isShorthandPropertyAssignment(prop)
            ? prop.name
            : undefined
        const declared = shown.props.find((each) => each.name === name)
        if (!name || !written) throw fail(prop, 'Give each prop by its name, as { item: expense }')
        if (!declared) throw fail(prop, `${name} is not a prop of ${shown.name}`)
        given.set(name, conform(lowerExpression(written, context), declared.type, written, context))
      }
    }
  }
  const missing = shown.props.filter(
    (prop) =>
      !prop.default && !prop.optional && prop.type.kind !== 'optional' && !given.has(prop.name),
  )
  if (missing.length > 0)
    throw fail(node, `${shown.name} needs ${missing.map(({ name }) => name).join(', ')}`)
  const route = stores.frameRoute(shown, given, span)
  const value: ir.Expression = {
    kind: 'concat',
    parts: [path, { kind: 'array', elements: [route], type: list }],
    type: list,
  }
  return [{ kind: 'assign', target: path, operator: '=', value, span }]
}
