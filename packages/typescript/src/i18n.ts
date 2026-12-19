import ts from 'typescript'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { refuse, type Context } from './lower/context.js'
import { lowerExpression } from './lower/expression.js'
import { describeType } from './lower/type.js'

export const I18N_MODULE = '@getcortexlabs/mavis-compiler/i18n'

const USE =
  "t takes the key of a translation as a string, and its values in an object, as t('cart.items', { count: items.length })"

/** Whether a call is `t(…)` of the translations module, and not a function of the same name. */
export function isTranslation(node: ts.CallExpression, c: Context): boolean {
  const declaration = c.checker.getSymbolAtLocation(node.expression)?.declarations?.[0]
  if (!declaration || !ts.isImportSpecifier(declaration)) return false
  const source = declaration.parent.parent.parent.moduleSpecifier
  return (
    ts.isStringLiteral(source) &&
    source.text === I18N_MODULE &&
    (declaration.propertyName ?? declaration.name).text === 't'
  )
}

/**
 * `t(key, values)`: the text of the key in the person's language. Each value is written as a
 * template literal writes it, and `count`, a number, chooses the plural form too.
 */
export function lowerTranslation(call: ts.CallExpression, c: Context): ir.Translation {
  const [key, given, ...others] = call.arguments
  if (!key || !ts.isStringLiteralLike(key) || others.length)
    throw refuse(c, call, 'unsupported-translation', USE)
  if (given && !ts.isObjectLiteralExpression(given))
    throw refuse(c, given, 'unsupported-translation', USE)
  const values: ir.Translation['values'] = []
  let count: ir.Expression | undefined
  for (const property of given?.properties ?? []) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
      throw refuse(c, property, 'unsupported-translation', USE)
    if (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name))
      throw refuse(c, property.name, 'unsupported-translation', USE)
    const name = property.name.text
    const written = ts.isPropertyAssignment(property) ? property.initializer : property.name
    const value = lowerExpression(written, c)
    const kind = value.type.kind
    if (kind !== 'string' && kind !== 'integer' && kind !== 'double' && kind !== 'boolean')
      throw refuse(
        c,
        written,
        'unsupported-translation',
        `A value of a translation is text, a number or a boolean, and ${name} is ${describeType(value.type)}`,
      )
    if (name === 'count') {
      if (!ir.isNumeric(value.type))
        throw refuse(c, written, 'unsupported-translation', 'count is the number a plural counts')
      count = value
    }
    values.push({ name, value: ir.interpolate([value]) })
  }
  return {
    kind: 'translate',
    key: key.text,
    values,
    ...(count && { count }),
    span: c.span(call),
    type: { kind: 'string' },
  }
}
