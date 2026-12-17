import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { Context } from '@rafaelaugusto/mavis-compiler-typescript'
import ts from 'typescript'
import { shape } from './route-adapters.js'

/** Only accept label callbacks expressible as ordered path tests and a static catalog lookup. */
export function backHistory(call: ts.CallExpression, context: Context): ir.HistoryMenu | undefined {
  const options = call.arguments[0]
  if (
    !context.stores ||
    context.stores.imported(call.expression, 'vue-router-ns') !== 'useBackHistoryMenu' ||
    call.arguments.length !== 1 ||
    !options ||
    !ts.isObjectLiteralExpression(options)
  )
    return
  const fields = new Map<string, ts.Expression>()
  for (const prop of options.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name) || fields.has(prop.name.text))
      return
    fields.set(prop.name.text, prop.initializer)
  }
  const title = fields.get('title'),
    cancel = fields.get('cancelTitle'),
    label = fields.get('label')
  if (
    fields.size !== 3 ||
    !title ||
    !ts.isStringLiteral(title) ||
    !cancel ||
    !ts.isStringLiteral(cancel) ||
    !label ||
    !ts.isArrowFunction(label) ||
    label.modifiers?.length ||
    !ts.isBlock(label.body) ||
    label.parameters.length !== 1 ||
    !routeParameter(label.parameters[0]!)
  )
    return
  const rules: ir.HistoryMenu['rules'] = []
  const body = label.body.statements
  for (const statement of body.slice(0, -1)) {
    if (
      !ts.isIfStatement(statement) ||
      statement.elseStatement ||
      !ts.isReturnStatement(statement.thenStatement)
    )
      return
    const label = statement.thenStatement.expression
    if (!label || !ts.isStringLiteral(label)) return
    const path = shape(statement.expression, "route.path==='$path'")
    const match = path ? 'path' : 'suffix'
    const bound = path ?? shape(statement.expression, "route.path.endsWith('$path')")
    if (!bound) return
    rules.push({ match, value: bound.get('$path')!, label: label.text })
  }
  const last = body.at(-1)
  if (!last || !ts.isReturnStatement(last) || !last.expression) return
  const menu = { title: title.text, cancel: cancel.text, rules }
  if (ts.isStringLiteral(last.expression)) return { ...menu, fallback: last.expression.text }
  const names = shape(
    last.expression,
    "$items.find(($item)=>$item.$key===route.params.$param)?.$field ?? '$fallback'",
  )
  if (!names || names.get('$item') === 'route') return
  let items: ts.Node = last.expression
  while (!ts.isIdentifier(items)) {
    const child = items.getChildAt(0)
    if (!child) return
    items = child
  }
  const keys = context.stores.catalogChoices(items, names.get('$key')!)
  const values = context.stores.catalogChoices(items, names.get('$field')!)
  if (!keys || !values || keys.length !== values.length) return
  return {
    ...menu,
    fallback: names.get('$fallback')!,
    catalog: { param: names.get('$param')!, entries: keys.map((key, i) => [key, values[i]!]) },
  }
}

function routeParameter(node: ts.ParameterDeclaration) {
  if (
    node.initializer ||
    node.dotDotDotToken ||
    !ts.isObjectBindingPattern(node.name) ||
    node.name.elements.length !== 1
  )
    return false
  const [route] = node.name.elements
  return (
    route &&
    !route.propertyName &&
    !route.initializer &&
    !route.dotDotDotToken &&
    ts.isIdentifier(route.name) &&
    route.name.text === 'route'
  )
}
