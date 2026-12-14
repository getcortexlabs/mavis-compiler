import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import ts from 'typescript'

/** The package that a NativeScript app written in Vue depends on, which gives what Vue gives. */
/** The modules of `@nativescript/core` whose calls Mavis Compiler reads, as ApplicationSettings. */
export const NATIVESCRIPT_CORE: readonly string[] = [
  '@nativescript/core',
  '@nativescript/core/application-settings',
]

export const NATIVESCRIPT_VUE = 'nativescript-vue'

/**
 * The folder of the NativeScript app that a file is part of: the nearest package.json, when it
 * depends on nativescript-vue, whose templates hold the elements of NativeScript.
 */
export function nativeScriptProject(path: string): string | undefined {
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      const read = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>
      const depends = ['dependencies', 'devDependencies'].some((field) => {
        const listed = read[field]
        return typeof listed === 'object' && listed !== null && NATIVESCRIPT_VUE in listed
      })
      return depends ? dir : undefined
    }
    if (dirname(dir) === dir) return undefined
  }
}

export function isNativeScript(path: string): boolean {
  return nativeScriptProject(path) !== undefined
}

/** The folder that holds the code of the app: the `appPath` of nativescript.config.ts, or `app`. */
function appPath(project: string): string {
  for (const name of ['nativescript.config.ts', 'nativescript.config.js']) {
    const config = join(project, name)
    if (!existsSync(config)) continue
    const [, written] = /appPath\s*:\s*['"`]([^'"`]+)['"`]/.exec(readFileSync(config, 'utf8')) ?? []
    if (written) return join(project, written)
  }
  return join(project, 'app')
}

export function nativeScriptRoot(path: string): string | undefined {
  const project = nativeScriptProject(path)
  return project && appPath(project)
}

/** The app.css that NativeScript applies to every view of the app, if the app has one. */
export function globalSheet(path: string): string | undefined {
  const root = nativeScriptRoot(path)
  const sheet = root && join(root, 'app.css')
  return sheet && existsSync(sheet) ? sheet : undefined
}

/**
 * The component that the file that starts a NativeScript app shows, as `App.vue` for
 * `createApp(App).start()`, or what keeps it from being found.
 */
export function startedComponent(path: string): { component: string } | { message: string } {
  if (!nativeScriptProject(path))
    return { message: 'A .ts file is built when it starts a NativeScript-Vue app' }
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  const imported = new Map<string, string>()
  for (const statement of source.statements) {
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined
    const from = ts.isImportDeclaration(statement) ? statement.moduleSpecifier : undefined
    if (clause?.name && from && ts.isStringLiteral(from)) imported.set(clause.name.text, from.text)
  }
  let shown: string | undefined
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'createApp'
    ) {
      const [component] = node.arguments
      if (component && ts.isIdentifier(component)) shown = imported.get(component.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  if (!shown?.endsWith('.vue'))
    return { message: 'Start the app with createApp of a component imported from a .vue file' }
  return { component: resolve(dirname(path), shown) }
}
