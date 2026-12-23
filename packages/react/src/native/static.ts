import ts from 'typescript'

/** What an expression comes to before the app runs, as the colors and sizes of a theme do. */
export type Data = string | number | boolean | null | Data[] | Map<string, Data>

const DEEPEST = 32

/** The value a constant is declared with, in the file that reads it or in one that it imports. */
export function initializerOf(node: ts.Node, checker: ts.TypeChecker): ts.Expression | undefined {
  let symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declared = symbol?.valueDeclaration
  const isConstant =
    declared &&
    ts.isVariableDeclaration(declared) &&
    ts.isVariableDeclarationList(declared.parent) &&
    declared.parent.flags & ts.NodeFlags.Const &&
    ts.isVariableStatement(declared.parent.parent) &&
    ts.isSourceFile(declared.parent.parent.parent)
  return isConstant ? declared.initializer : undefined
}

export function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
    ? unwrapped(node.expression)
    : node
}

const ARITHMETIC: { [operator: number]: (left: number, right: number) => number } = {
  [ts.SyntaxKind.PlusToken]: (left, right) => left + right,
  [ts.SyntaxKind.MinusToken]: (left, right) => left - right,
  [ts.SyntaxKind.AsteriskToken]: (left, right) => left * right,
  [ts.SyntaxKind.SlashToken]: (left, right) => left / right,
}

let platform: 'ios' | 'android' | undefined

/** Tells what the app is compiled for, which is what `Platform.OS` is in all of it. */
export function settlePlatform(compiled: 'ios' | 'android' | undefined): void {
  platform = compiled
}

/** Whether an expression is `Platform`, the object of React Native that tells an app where it runs. */
function isPlatform(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === 'Platform'
}

/** The value `Platform.select` chooses among the ones it is given, as written. */
export function selected(node: ts.Expression): ts.Expression | undefined {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return undefined
  const callee = node.expression
  const [given] = node.arguments
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'select') return undefined
  if (!isPlatform(callee.expression) || !given || !platform) return undefined
  const choices = unwrapped(given)
  if (!ts.isObjectLiteralExpression(choices)) return undefined
  const of = (name: string) =>
    choices.properties.find(
      (each): each is ts.PropertyAssignment =>
        ts.isPropertyAssignment(each) && each.name.getText().replace(/['"]/g, '') === name,
    )?.initializer
  return of(platform) ?? of('native') ?? of('default')
}

const EQUALITY: { [operator: number]: boolean } = {
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: true,
  [ts.SyntaxKind.EqualsEqualsToken]: true,
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: false,
  [ts.SyntaxKind.ExclamationEqualsToken]: false,
}

export function evaluate(
  written: ts.Expression,
  checker: ts.TypeChecker,
  depth = 0,
): Data | undefined {
  if (depth > DEEPEST) return undefined
  const node = unwrapped(written)
  const read = (each: ts.Expression) => evaluate(each, checker, depth + 1)
  const chosen = selected(node)
  if (chosen) return read(chosen)
  if (ts.isConditionalExpression(node)) {
    const holds = read(node.condition)
    return typeof holds === 'boolean' ? read(holds ? node.whenTrue : node.whenFalse) : undefined
  }
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (node.kind === ts.SyntaxKind.NullKeyword) return null
  if (ts.isIdentifier(node)) {
    const initial = initializerOf(node, checker)
    return initial && read(initial)
  }
  if (ts.isPropertyAccessExpression(node)) {
    if (node.name.text === 'hairlineWidth' && node.expression.getText() === 'StyleSheet') return 0.5
    if (node.name.text === 'OS' && isPlatform(node.expression)) return platform
    const holder = read(node.expression)
    return holder instanceof Map ? holder.get(node.name.text) : undefined
  }
  if (ts.isElementAccessExpression(node)) {
    const holder = read(node.expression)
    const key = read(node.argumentExpression)
    if (holder instanceof Map) return holder.get(String(key))
    return Array.isArray(holder) && typeof key === 'number' ? holder[key] : undefined
  }
  if (ts.isPrefixUnaryExpression(node)) {
    const operand = read(node.operand)
    if (node.operator === ts.SyntaxKind.ExclamationToken)
      return typeof operand === 'boolean' ? !operand : undefined
    if (typeof operand !== 'number') return undefined
    if (node.operator === ts.SyntaxKind.MinusToken) return -operand
    return node.operator === ts.SyntaxKind.PlusToken ? operand : undefined
  }
  if (ts.isBinaryExpression(node)) {
    const left = read(node.left)
    const right = read(node.right)
    const equal = EQUALITY[node.operatorToken.kind]
    if (equal !== undefined)
      return typeof left === 'string' && typeof right === 'string'
        ? (left === right) === equal
        : undefined
    const joins =
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? false
        : node.operatorToken.kind === ts.SyntaxKind.BarBarToken
          ? true
          : undefined
    if (joins !== undefined && typeof left === 'boolean')
      return left === joins ? joins : typeof right === 'boolean' ? right : undefined
    const isText = typeof left === 'string' || typeof right === 'string'
    if (isText && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
      return typeof left === 'object' || typeof right === 'object' || !left || !right
        ? undefined
        : String(left) + String(right)
    const operate = ARITHMETIC[node.operatorToken.kind]
    return operate && typeof left === 'number' && typeof right === 'number'
      ? operate(left, right)
      : undefined
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text
    for (const { expression, literal } of node.templateSpans) {
      const part = read(expression)
      if (typeof part !== 'string' && typeof part !== 'number') return undefined
      text += String(part) + literal.text
    }
    return text
  }
  if (ts.isArrayLiteralExpression(node)) {
    const items = node.elements.map(read)
    return items.includes(undefined) ? undefined : (items as Data[])
  }
  if (!ts.isObjectLiteralExpression(node)) return undefined
  const fields = new Map<string, Data>()
  for (const property of node.properties) {
    if (ts.isSpreadAssignment(property)) {
      const spread = read(property.expression)
      if (!(spread instanceof Map)) return undefined
      for (const [name, value] of spread) fields.set(name, value)
      continue
    }
    const name = property.name && propertyName(property.name)
    const value = ts.isPropertyAssignment(property)
      ? read(property.initializer)
      : ts.isShorthandPropertyAssignment(property)
        ? read(property.name)
        : undefined
    if (name === undefined || value === undefined) return undefined
    fields.set(name, value)
  }
  return fields
}

/** A constant that comes to text, a number or a boolean, as the value it has where it is read. */
export function settledValue(
  node: ts.Expression,
  checker: ts.TypeChecker,
): { kind: 'literal'; value: string | number | boolean } | undefined {
  if (!(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return undefined
  const value = evaluate(node, checker)
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? { kind: 'literal', value }
    : undefined
}

/** Whether a condition holds, where constants and the platform the app is compiled for settle it. */
export function settledCondition(
  node: ts.Expression,
  checker: ts.TypeChecker,
): boolean | undefined {
  const value = evaluate(node, checker)
  return typeof value === 'boolean' ? value : undefined
}

export function propertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
    ? name.text
    : undefined
}
