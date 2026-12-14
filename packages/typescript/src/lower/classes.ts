import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { refuse, type Context } from './context.js'
import { lowerCondition, lowerExpression } from './expression.js'

const CODE = 'unsupported-style'

function either(condition: ir.Expression, then: ir.Expression, otherwise: ir.Expression) {
  return {
    kind: 'conditional',
    condition,
    then,
    else: otherwise,
    type: { kind: 'string' },
  } as const satisfies ir.Expression
}

function apart(parts: ir.Expression[]): ir.Expression {
  return ir.interpolate(parts.flatMap((part, at) => (at === 0 ? [part] : [ir.text(' '), part])))
}

/** `[…].join(' ')`, and `[…].filter(Boolean).join(' ')`, around the array of names. */
function joinedNames(node: ts.Expression): ts.ArrayLiteralExpression | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
  const { expression: joined, name } = node.expression
  const [separator] = node.arguments
  if (name.text !== 'join' || !separator || !ts.isStringLiteralLike(separator)) return
  if (separator.text !== ' ') return
  let array = joined
  if (
    ts.isCallExpression(array) &&
    ts.isPropertyAccessExpression(array.expression) &&
    array.expression.name.text === 'filter' &&
    array.arguments.length === 1 &&
    array.arguments[0]!.getText() === 'Boolean'
  ) {
    array = array.expression.expression
  }
  return ts.isArrayLiteralExpression(array) ? array : undefined
}

/**
 * The classes of an element as text that names them, where each name may be there only while a
 * condition holds: from an object of names and conditions, an array of names, `condition &&
 * 'name'`, a choice between names, and a template literal, as Vue and React write them.
 */
export function lowerClasses(node: ts.Expression, context: Context): ir.Expression {
  if (ts.isParenthesizedExpression(node)) return lowerClasses(node.expression, context)
  if (ts.isObjectLiteralExpression(node)) {
    return apart(
      node.properties.map((property) => {
        if (ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer) {
          return either(
            lowerCondition(property.name, context),
            ir.text(property.name.text),
            ir.text(''),
          )
        }
        if (
          !ts.isPropertyAssignment(property) ||
          !(ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))
        ) {
          throw refuse(
            context,
            property,
            CODE,
            'Name each class with its condition, as in { active: isActive }',
          )
        }
        const condition = lowerCondition(property.initializer, context)
        return either(condition, ir.text(property.name.text), ir.text(''))
      }),
    )
  }
  const names = ts.isArrayLiteralExpression(node) ? node : joinedNames(node)
  if (names) return apart(names.elements.map((element) => lowerClasses(element, context)))
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  ) {
    const condition = lowerCondition(node.left, context)
    return either(condition, lowerClasses(node.right, context), ir.text(''))
  }
  if (ts.isConditionalExpression(node)) {
    const condition = lowerCondition(node.condition, context)
    return either(
      condition,
      lowerClasses(node.whenTrue, context),
      lowerClasses(node.whenFalse, context),
    )
  }
  if (ts.isTemplateExpression(node)) {
    return ir.interpolate([
      ir.text(node.head.text),
      ...node.templateSpans.flatMap((span) => [
        lowerClasses(span.expression, context),
        ir.text(span.literal.text),
      ]),
    ])
  }
  return lowerExpression(node, context)
}
