import type { Range } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'

/** A `v-for` as the virtual module's loop: what it goes over and the names it binds. */
export interface Loop {
  source: ts.Expression
  item: ts.Identifier
  index: ts.Identifier | undefined
}

/** The items of a ListView of NativeScript, and the names its template gives `{ item, index }`. */
export interface Rows {
  source: ts.Expression
  pattern: ts.BindingName | undefined
}

/** What an event of a component is answered with: a function, or statements that see `$event`. */
export type Listener =
  | { kind: 'function'; written: ts.Expression }
  | { kind: 'statements'; event: ts.Identifier; body: ts.Block }

type Names = Map<ts.Symbol, string>

/** The function of the virtual module that holds the template's expressions. */
export class TemplateScope {
  /** The script's names as the template sees them. */
  readonly names: Names = new Map()
  /** The props, which a template reads by their names alone. */
  readonly props: Names = new Map()
  private readonly body: ts.Block

  constructor(file: ts.SourceFile, checker: ts.TypeChecker) {
    const last = file.statements.at(-1)
    const scope =
      last && ts.isVariableStatement(last)
        ? last.declarationList.declarations[0]?.initializer
        : unwrap(last)
    if (!scope || !ts.isArrowFunction(scope) || !ts.isBlock(scope.body)) {
      throw new Error(`${file.fileName} has no template scope`)
    }
    this.body = scope.body
    const [names, props] = this.body.statements
    for (const [statement, found] of [
      [names, this.names],
      [props, this.props],
    ] as const) {
      if (!statement || !ts.isVariableStatement(statement)) continue
      const pattern = statement.declarationList.declarations[0]?.name
      if (!pattern || !ts.isObjectBindingPattern(pattern)) continue
      for (const { name } of pattern.elements) {
        const symbol = checker.getSymbolAtLocation(name)
        if (symbol && ts.isIdentifier(name)) found.set(symbol, name.text)
      }
    }
  }

  expression(written: Range): ts.Expression | undefined {
    const around = this.statementAround(written)
    if (around && ts.isIfStatement(around) && isAt(around.expression, written)) {
      return around.expression
    }
    if (around && ts.isReturnStatement(around)) return handed(around, written)
    const found = unwrap(around)
    if (found && isAt(found, written)) return found
    const [given] = found && ts.isCallExpression(found) ? found.arguments : []
    return given && isAt(given, written) ? given : undefined
  }

  /** The names that `#row="{ item }"` gives the values a scoped slot hands. */
  slotValues(written: Range): ts.BindingName | undefined {
    const found = this.statementAround(written)
    if (!found || !ts.isVariableStatement(found)) return undefined
    const [declaration] = found.declarationList.declarations
    return declaration && isAt(declaration.name, written) ? declaration.name : undefined
  }

  handler(written: Range): ts.Block | undefined {
    const found = unwrap(this.statementAround(written))
    return found && ts.isArrowFunction(found) ? blockAt(found, written) : undefined
  }

  listener(written: Range): Listener | undefined {
    const call = unwrap(this.statementAround(written))
    const [given] = call && ts.isCallExpression(call) ? call.arguments : []
    if (!given) return undefined
    if (isAt(given, written)) return { kind: 'function', written: given }
    const [event] = ts.isArrowFunction(given) ? given.parameters : []
    const body = ts.isArrowFunction(given) ? blockAt(given, written) : undefined
    if (!event || !body || !ts.isIdentifier(event.name)) return undefined
    return { kind: 'statements', event: event.name, body }
  }

  loop(source: Range): Loop | undefined {
    const found = this.statementAround(source)
    if (!found || !ts.isForOfStatement(found) || !ts.isCallExpression(found.expression)) {
      return undefined
    }
    const [over] = found.expression.arguments
    const [declaration] = ts.isVariableDeclarationList(found.initializer)
      ? found.initializer.declarations
      : []
    if (!over || !isAt(over, source) || !declaration) return undefined
    if (!ts.isArrayBindingPattern(declaration.name)) return undefined
    const [item, index] = declaration.name.elements.map((element) =>
      ts.isBindingElement(element) && ts.isIdentifier(element.name) ? element.name : undefined,
    )
    return item && { source: over, item, index }
  }

  rows(source: Range): Rows | undefined {
    const found = this.statementAround(source)
    if (!found || !ts.isForOfStatement(found) || !ts.isCallExpression(found.expression)) {
      return undefined
    }
    const [over] = found.expression.arguments
    if (!over || !isAt(over, source)) return undefined
    const [first] = ts.isBlock(found.statement) ? found.statement.statements : []
    const given =
      first && ts.isVariableStatement(first)
        ? first.declarationList.declarations[0]?.name
        : undefined
    return { source: over, pattern: given }
  }

  /** The statement written for a range, inside however many loops and conditions. */
  private statementAround(written: Range): ts.Statement | undefined {
    let statements: readonly ts.Statement[] = this.body.statements
    for (;;) {
      const found = statements.find((statement) => holds(statement, written))
      const inner = found && within(found, written)
      if (!found || !inner) return found
      statements = inner
    }
  }
}

function holds(node: ts.Node, range: Range): boolean {
  return node.getStart() <= range.start && range.end <= node.getEnd()
}

/**
 * The statements inside a loop or a condition that a range is in, the template's own: not the
 * expression that the loop goes over or the condition checks.
 */
function within(statement: ts.Statement, written: Range): readonly ts.Statement[] | undefined {
  if (ts.isBlock(statement)) return statement.statements
  if (ts.isForOfStatement(statement)) {
    const body = statement.statement
    return ts.isBlock(body) && written.start >= body.getStart() ? body.statements : undefined
  }
  if (!ts.isIfStatement(statement) || holds(statement.expression, written)) return undefined
  const branch = [statement.thenStatement, statement.elseStatement].find(
    (candidate) => candidate && holds(candidate, written),
  )
  if (!branch) return undefined
  return ts.isBlock(branch) ? branch.statements : [branch]
}

/** A value that a `<slot>` hands, in the object that the template returns for its types. */
function handed(statement: ts.ReturnStatement, written: Range): ts.Expression | undefined {
  const slots = statement.expression
  if (!slots || !ts.isObjectLiteralExpression(slots)) return undefined
  for (const slot of slots.properties) {
    if (!ts.isPropertyAssignment(slot) || !ts.isObjectLiteralExpression(slot.initializer)) continue
    for (const value of slot.initializer.properties) {
      if (!ts.isPropertyAssignment(value)) continue
      const inner = ts.isParenthesizedExpression(value.initializer)
        ? value.initializer.expression
        : value.initializer
      if (isAt(inner, written)) return inner
    }
  }
  return undefined
}

function isAt(node: ts.Node, range: Range): boolean {
  return node.getStart() === range.start && node.getEnd() === range.end
}

/** The body of a function that the module wrote around a range, when the range is all it holds. */
function blockAt(wrapper: ts.ArrowFunction, written: Range): ts.Block | undefined {
  if (!ts.isBlock(wrapper.body)) return undefined
  const inside = wrapper.body.statements.every(
    (statement) => statement.getStart() >= written.start && statement.getEnd() <= written.end,
  )
  return inside ? wrapper.body : undefined
}

/**
 * What a statement of the module holds: an expression in parentheses, a call that types one, or
 * the place that a model given to a component is assigned to.
 */
function unwrap(statement: ts.Statement | undefined): ts.Expression | undefined {
  if (!statement || !ts.isExpressionStatement(statement)) return undefined
  const { expression } = statement
  if (ts.isCallExpression(expression)) return expression
  if (
    ts.isBinaryExpression(expression) &&
    expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isArrayLiteralExpression(expression.left)
  ) {
    const [place, ...more] = expression.left.elements
    return more.length === 0 ? place : undefined
  }
  return ts.isParenthesizedExpression(expression) ? expression.expression : undefined
}
