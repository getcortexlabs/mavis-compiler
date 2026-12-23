import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname } from 'node:path'
import ts from 'typescript'

export type FunctionNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression

/** A function that a file declares at its top, and the statement that declares it. */
export interface Declared {
  fn: FunctionNode
  owner: ts.Statement
}

/** What a file declares and exports, as far as its components go, read without its types. */
export interface Shape {
  /** Every function of the top of the file, by its name there. */
  functions: Map<string, Declared>
  /** The names in the file of what it exports, by the names they are exported with. */
  exports: Map<string, string>
  /** The default export, when it is a function that has no name. */
  anonymous: Declared | undefined
  /** What the file exports again from another, with the name it has there and here. */
  forwards: { name: string; as: string; from: string }[]
  /** What the file imports, by the name it gives each. */
  imports: Map<string, { name: string; from: string }>
}

export const DEFAULT = 'default'
const EVERY = '*'
const WRAPPERS = /^(?:React\.)?(?:memo|forwardRef)$/

const isFunction = (node: ts.Node | undefined): node is FunctionNode =>
  !!node &&
  (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node))

const has = (node: ts.Statement, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((modifier) => modifier.kind === kind)

/** The function that `memo(…)` and `forwardRef(…)` are given, or the expression itself. */
export function unwrappedFunction(node: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return unwrappedFunction(node.expression)
  const [given] = ts.isCallExpression(node) ? node.arguments : []
  return given && ts.isCallExpression(node) && WRAPPERS.test(node.expression.getText())
    ? unwrappedFunction(given)
    : node
}

/** Whether a function is given a ref, as the one of `forwardRef((props, ref) => …)` is. */
export function forwardsRef(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return forwardsRef(node.expression)
  if (!ts.isCallExpression(node) || !WRAPPERS.test(node.expression.getText())) return false
  const [given] = node.arguments
  return /forwardRef$/.test(node.expression.getText()) || (!!given && forwardsRef(given))
}

export function isComponentName(name: string): boolean {
  return /^[A-Z]/.test(name)
}

export function shapeOf(source: ts.SourceFile): Shape {
  const shape: Shape = {
    functions: new Map(),
    exports: new Map(),
    anonymous: undefined,
    forwards: [],
    imports: new Map(),
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const from = statement.moduleSpecifier.text
      const clause = statement.importClause
      if (!clause || clause.isTypeOnly) continue
      if (clause.name) shape.imports.set(clause.name.text, { name: DEFAULT, from })
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings))
        for (const { name, propertyName, isTypeOnly } of clause.namedBindings.elements)
          if (!isTypeOnly) shape.imports.set(name.text, { name: (propertyName ?? name).text, from })
    } else if (ts.isFunctionDeclaration(statement)) {
      const declared = { fn: statement, owner: statement }
      const isDefault = has(statement, ts.SyntaxKind.DefaultKeyword)
      if (statement.name) {
        shape.functions.set(statement.name.text, declared)
        if (isDefault) shape.exports.set(DEFAULT, statement.name.text)
        else if (has(statement, ts.SyntaxKind.ExportKeyword))
          shape.exports.set(statement.name.text, statement.name.text)
      } else if (isDefault) shape.anonymous = declared
    } else if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(name)) continue
        const given = initializer && unwrappedFunction(initializer)
        if (isFunction(given)) shape.functions.set(name.text, { fn: given, owner: statement })
        if (has(statement, ts.SyntaxKind.ExportKeyword)) shape.exports.set(name.text, name.text)
      }
    } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const value = unwrappedFunction(statement.expression)
      if (isFunction(value)) shape.anonymous = { fn: value, owner: statement }
      else if (ts.isIdentifier(value)) shape.exports.set(DEFAULT, value.text)
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      const from =
        statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined
      const clause = statement.exportClause
      if (!clause) {
        if (from) shape.forwards.push({ name: EVERY, as: EVERY, from })
      } else if (ts.isNamedExports(clause)) {
        for (const { name, propertyName, isTypeOnly } of clause.elements) {
          if (isTypeOnly) continue
          const local = (propertyName ?? name).text
          if (from) shape.forwards.push({ name: local, as: name.text, from })
          else shape.exports.set(name.text, local)
        }
      }
    }
  }
  return shape
}

/** The components that a file declares: the functions of its top that are named as one is. */
export function componentsOf(shape: Shape): Map<string, Declared> {
  return new Map([...shape.functions].filter(([name]) => isComponentName(name)))
}

const letters = (name: string) => name.replace(/[^A-Za-z0-9]/g, '').toLowerCase()

/** What a file is called as a component: the folder of an `index.tsx`, or the file itself. */
function stem(path: string): string {
  const name = basename(path, extname(path))
  return name === 'index' ? basename(dirname(path)) : name
}

/**
 * The component that a file is known by: its default export, the only one it exports, or the one
 * it exports under the name of the file. The name it has in the file, or `default` when it has
 * none. Nothing when the file exports several and none is the one.
 */
export function primaryOf(shape: Shape, path: string): string | undefined {
  if (shape.anonymous) return DEFAULT
  const byDefault = shape.exports.get(DEFAULT)
  if (byDefault !== undefined) return shape.functions.has(byDefault) ? byDefault : undefined
  const exported = [...new Set(shape.exports.values())].filter(
    (name) => isComponentName(name) && shape.functions.has(name),
  )
  if (exported.length < 2) return exported[0]
  return exported.find((name) => letters(name) === letters(stem(path)))
}

/** The function of a component of a file, by the name it has there. */
export function declaredIn(shape: Shape, name: string): Declared | undefined {
  return name === DEFAULT ? shape.anonymous : shape.functions.get(name)
}

const read = new Map<string, { stamp: string; shape: Shape }>()

/** The shape of a file of the app, read once for as long as the file stays as it is. */
export function shapeAt(path: string): Shape | undefined {
  const found = statSync(path, { throwIfNoEntry: false })
  if (!found?.isFile() || !/\.(tsx?|jsx?)$/.test(path)) return undefined
  const stamp = `${found.mtimeMs}:${found.size}`
  const known = read.get(path)
  if (known?.stamp === stamp) return known.shape
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    /\.[tj]sx$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const shape = shapeOf(source)
  read.set(path, { stamp, shape })
  return shape
}

/** Where a component is declared, and the name it has there when it is not the one of the file. */
export interface Found {
  file: string
  component: string | undefined
}

const DEEPEST = 16

/**
 * The file that declares the component that another exports under a name, through every file
 * that only exports it again, as the `index.ts` of a folder of components does.
 */
export function componentAt(
  file: string,
  name: string,
  resolve: (specifier: string, from: string) => string | undefined,
  depth = 0,
): Found | undefined {
  const shape = depth < DEEPEST ? shapeAt(file) : undefined
  if (!shape) return undefined
  const follow = (specifier: string, next: string) => {
    const target = resolve(specifier, file)
    return target === undefined ? undefined : componentAt(target, next, resolve, depth + 1)
  }
  if (name === DEFAULT && shape.anonymous) return { file, component: undefined }
  const local = shape.exports.get(name)
  if (local !== undefined) {
    if (shape.functions.has(local) && (name === DEFAULT || isComponentName(local)))
      return { file, component: local === primaryOf(shape, file) ? undefined : local }
    const origin = shape.imports.get(local)
    return origin && follow(origin.from, origin.name)
  }
  for (const forward of shape.forwards) {
    if (forward.as === name) return follow(forward.from, forward.name)
    if (forward.as !== EVERY || name === DEFAULT) continue
    const found = follow(forward.from, name)
    if (found) return found
  }
  return undefined
}

/** Every name that a function reads, calls or shows. */
export function namesIn(fn: FunctionNode): Set<string> {
  const names = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) names.add(node.text)
    ts.forEachChild(node, visit)
  }
  visit(fn)
  return names
}
