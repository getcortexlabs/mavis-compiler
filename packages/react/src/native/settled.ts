import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { lowerExpression, refuse, type Context } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { selected, settledCondition } from './static.js'

/**
 * What an expression is once the platform the app is compiled for is known: what
 * `Platform.select` chooses, a condition that holds or does not, and the side of `&&` and `||`
 * that is left when the other is settled.
 */
export function settledExpression(
  node: ts.Expression,
  context: Context,
): ir.Expression | undefined {
  const chosen = selected(node)
  if (chosen) return lowerExpression(chosen, context)
  if (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'Platform' &&
    node.name.text !== 'OS' &&
    node.name.text !== 'select'
  )
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `Platform.${node.name.text} is not read yet: Platform.OS and Platform.select tell an app the platform it is compiled for`,
    )
  if (!ts.isBinaryExpression(node) && !ts.isPrefixUnaryExpression(node)) return undefined
  const holds = settledCondition(node, context.checker)
  if (holds !== undefined) return { kind: 'literal', value: holds, type: { kind: 'boolean' } }
  if (!ts.isBinaryExpression(node)) return undefined
  const { kind } = node.operatorToken
  if (kind !== ts.SyntaxKind.AmpersandAmpersandToken && kind !== ts.SyntaxKind.BarBarToken)
    return undefined
  return settledCondition(node.left, context.checker) === undefined
    ? undefined
    : lowerExpression(node.right, context)
}
