import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import ts from 'typescript'

export const REACT_NATIVE = 'react-native'

/** The packages whose views and calls Mavis Compiler reads in a React Native app. */
export const NATIVE_MODULES: ReadonlySet<string> = new Set([
  REACT_NATIVE,
  'react-native-safe-area-context',
  'react-native-gesture-handler',
])

/** What Metro gives an imported picture, for TypeScript to know it by. */
export const PICTURES = ['png', 'jpg', 'jpeg']
  .map(
    (extension) =>
      `declare module '*.${extension}' {\n  const source: import('react-native').ImageSourcePropType\n  export default source\n}\n`,
  )
  .join('')

/** What a project written for Mavis Compiler depends on, though React Navigation brings React Native. */
const OWN = '@getcortexlabs/mavis-compiler-react'

/** The folder of the React Native app that a file is part of: the nearest package.json, if it is one. */
export function reactNativeProject(path: string): string | undefined {
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      const read = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>
      const listed = read['dependencies']
      const depends = typeof listed === 'object' && listed !== null ? listed : {}
      return REACT_NATIVE in depends && !(OWN in depends) ? dir : undefined
    }
    if (dirname(dir) === dir) return undefined
  }
}

/** What a component of a folder of its own is called, as `Button` for `Button/index.tsx`. */
export function folderName(path: string): string | undefined {
  const folder = basename(dirname(path))
  const isOwn = basename(path) === 'index.tsx' && !['src', 'app'].includes(folder)
  return isOwn && reactNativeProject(path) !== undefined ? folder : undefined
}

/** Whether a file starts the app, and is not one of its components. */
export function registers(path: string): boolean {
  return (
    existsSync(path) &&
    /\b(?:registerComponent|registerRootComponent)\s*\(/.test(readFileSync(path, 'utf8'))
  )
}

const STARTERS = new Set(['registerComponent', 'registerRootComponent'])

/**
 * The component that the file that starts a React Native app shows, as `App.tsx` for
 * `AppRegistry.registerComponent(name, () => App)`, or what keeps it from being found.
 */
export function registeredComponent(path: string): { component: string } | { message: string } {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const from = new Map<string, string>()
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue
    const { text } = statement.moduleSpecifier
    const clause = statement.importClause
    if (clause?.name) from.set(clause.name.text, text)
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings))
      for (const { name } of clause.namedBindings.elements) from.set(name.text, text)
  }
  let shown: string | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : node.expression.getText()
      const given = node.arguments.at(-1)
      const component = given && ts.isArrowFunction(given) ? given.body : given
      if (STARTERS.has(callee) && component && ts.isIdentifier(component))
        shown = from.get(component.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const file =
    shown &&
    [shown, `${shown}.tsx`, `${shown}/index.tsx`]
      .map((name) => resolve(dirname(path), name))
      .find((name) => name.endsWith('.tsx') && existsSync(name))
  return file
    ? { component: file }
    : {
        message:
          'Start the app with AppRegistry.registerComponent or registerRootComponent of a component imported from a .tsx file',
      }
}
