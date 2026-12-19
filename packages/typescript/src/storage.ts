import ts from 'typescript'
import { refuse, type Context } from './lower/context.js'

export const STORAGE_MODULE = '@getcortexlabs/mavis-compiler/storage'

/** Only the exported intrinsic is special. Local functions with the same name remain ordinary calls. */
export function storedInitial(
  node: ts.Expression,
  c: Context,
): { value: ts.Expression; storageKey?: string; secure?: true } {
  if (!ts.isCallExpression(node)) return { value: node }
  const declaration = c.checker.getSymbolAtLocation(node.expression)?.declarations?.[0]
  if (!declaration || !ts.isImportSpecifier(declaration)) return { value: node }
  const source = declaration.parent.parent.parent.moduleSpecifier
  if (
    !ts.isStringLiteral(source) ||
    source.text !== STORAGE_MODULE ||
    (declaration.propertyName ?? declaration.name).text !== 'stored'
  )
    return { value: node }
  const [key, value, options] = node.arguments
  if (!key || !ts.isStringLiteral(key) || !key.text.trim() || !value || node.arguments.length > 3)
    throw refuse(
      c,
      node,
      'invalid-storage',
      'stored needs a nonempty literal key and one default value',
    )
  return { value, storageKey: key.text, ...(options && isSecure(options, c) && { secure: true }) }
}

/** `{ secure: true }`, written as it is so that what is kept where can be seen in the source. */
function isSecure(options: ts.Expression, c: Context): boolean {
  const property = ts.isObjectLiteralExpression(options) ? options.properties : undefined
  const only = property?.length === 1 ? property[0] : undefined
  if (
    !only ||
    !ts.isPropertyAssignment(only) ||
    !ts.isIdentifier(only.name) ||
    only.name.text !== 'secure' ||
    (only.initializer.kind !== ts.SyntaxKind.TrueKeyword &&
      only.initializer.kind !== ts.SyntaxKind.FalseKeyword)
  )
    throw refuse(c, options, 'invalid-storage', 'Write the options of stored as { secure: true }')
  return only.initializer.kind === ts.SyntaxKind.TrueKeyword
}
