import ts from 'typescript'

/** Match a small syntax tree including all operators and statements. $names bind
 * identifiers and '$names' bind string literals. Repeated captures must agree.
 * Ignore types, formatting, comments and optional statement punctuation. */
export function shape(actual: ts.Node, pattern: string, names = new Map<string, string>()) {
  const file = ts.createSourceFile(
    'shape.ts',
    'const example = ' + pattern,
    ts.ScriptTarget.Latest,
    true,
  )
  const expression = (file.statements[0] as ts.VariableStatement).declarationList.declarations[0]!
    .initializer!
  const body = ts.isArrowFunction(expression) ? expression.body : undefined
  const sample =
    (ts.isStatement(actual) || ts.isBlock(actual)) && body && ts.isBlock(body)
      ? ts.isBlock(actual)
        ? body
        : body.statements[0]!
      : expression
  function parts(n: ts.Node) {
    return n
      .getChildren()
      .filter(
        (c) =>
          !(
            ts.isArrowFunction(n) &&
            (c.kind === ts.SyntaxKind.OpenParenToken || c.kind === ts.SyntaxKind.CloseParenToken)
          ) &&
          !ts.isTypeNode(c) &&
          c.kind !== ts.SyntaxKind.SemicolonToken &&
          c.kind !== ts.SyntaxKind.CommaToken &&
          !(
            c.kind === ts.SyntaxKind.ColonToken &&
            (ts.isParameter(n) || ts.isMethodDeclaration(n) || ts.isVariableDeclaration(n))
          ),
      )
  }
  function match(a: ts.Node, b: ts.Node): boolean {
    if (
      ts.isIdentifier(b) &&
      ['$limit', '$delay', '$gap'].includes(b.text) &&
      ts.isNumericLiteral(a)
    ) {
      if (names.has(b.text)) return names.get(b.text) === a.text
      names.set(b.text, a.text)
      return true
    }
    if (a.kind !== b.kind) return false
    if (
      (ts.isIdentifier(a) && ts.isIdentifier(b)) ||
      (ts.isStringLiteral(a) && ts.isStringLiteral(b))
    ) {
      if (!b.text.startsWith('$')) return a.text === b.text
      if (names.has(b.text)) return names.get(b.text) === a.text
      names.set(b.text, a.text)
      return true
    }
    const left = parts(a),
      right = parts(b)
    if (!left.length) return !right.length && a.getText() === b.getText()
    return left.length === right.length && right.every((child, i) => match(left[i]!, child))
  }
  return match(actual, sample) ? names : undefined
}
