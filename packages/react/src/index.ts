import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { readReactRoutes } from './router.js'
import { componentFrontend, type Source } from '@getcortexlabs/mavis-compiler-frontend'
import {
  AuthoredFile,
  Models,
  typeErrors,
  type Context,
} from '@getcortexlabs/mavis-compiler-typescript'
import { readSheet, type Sheet } from '@getcortexlabs/mavis-compiler-ui'
import { ReactBindings } from './bindings.js'
import { lowerComponent } from './component.js'
import {
  componentAt,
  componentsOf,
  declaredIn,
  DEFAULT,
  namesIn,
  primaryOf,
  shapeAt,
  shapeOf,
} from './components.js'
import { folderName, PICTURES, reactNativeProject } from './native/project.js'
import { settledExpression } from './native/settled.js'
import { settledCondition, settledValue, settlePlatform } from './native/static.js'
import { snapshotHandlers } from './snapshots.js'

export { reactNativeProject, registeredComponent, registers } from './native/project.js'

const makesContext = (path: string) => /\bcreateContext\b/.test(readFileSync(path, 'utf8'))

/** Whether a file declares several components, whose types are then for all of them. */
function declaresSeveral(path: string): boolean {
  const shape = extname(path) === '.tsx' ? shapeAt(path) : undefined
  return shape !== undefined && componentsOf(shape).size > 1
}

export const reactFrontend = componentFrontend({
  name: 'react',
  targets: settlePlatform,
  modulePath: (path) => path,
  named: folderName,
  shares: declaresSeveral,
  settles({ checker }) {
    const projects = new Map<string, boolean>()
    const isNative = (node: ts.Node) => {
      const { fileName } = node.getSourceFile()
      if (!projects.has(fileName))
        projects.set(fileName, reactNativeProject(fileName) !== undefined)
      return projects.get(fileName) === true
    }
    return {
      holds: (node) => (isNative(node) ? settledCondition(node, checker) : undefined),
      expression(node, context) {
        if (!isNative(node)) return undefined
        const known = settledExpression(node, context)
        if (known) return known
        const settled = settledValue(node, checker)
        if (!settled) return undefined
        return typeof settled.value === 'string'
          ? ir.text(settled.value)
          : {
              ...settled,
              type: { kind: typeof settled.value === 'number' ? 'double' : 'boolean' },
            }
      },
    }
  },
  unreadable: 'export default function Invalid(props: any): any { return null }',
  options: {
    jsx: ts.JsxEmit.ReactJSX,
    allowImportingTsExtensions: true,
    noUncheckedSideEffectImports: false,
  },
  read(file, path, diagnostics, paths, theme, component) {
    const syntax = ts.createSourceFile(
      path,
      file.text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    )
    const imports: Source['imports'] = []
    const sheet: Sheet = theme ? { rules: [], variables: theme } : { rules: [] }
    const sheets = new Set<string>()
    const app = reactNativeProject(path)
    const shape = shapeOf(syntax)
    const declared = makesContext(path) ? new Map<string, unknown>() : componentsOf(shape)
    const primary = primaryOf(shape, path)
    const own = component ?? primary
    const shown = own === undefined ? undefined : declaredIn(shape, own)
    /** What the component reads, so that it imports only what it shows of what its file does. */
    const used = shown && namesIn(shown.fn)
    /** Every component that the file names, whichever of its components shows it. */
    const known = new Set<string>()
    const resolveModule = (specifier: string, from: string) =>
      ts.resolveModuleName(
        specifier,
        from,
        { moduleResolution: ts.ModuleResolutionKind.Bundler, ...paths.options },
        ts.sys,
      ).resolvedModule?.resolvedFileName
    const resolveLocal = (specifier: string, from: string) =>
      paths.isLocal(specifier) ? resolveModule(specifier, from) : undefined
    for (const statement of syntax.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
        continue
      const specifier = statement.moduleSpecifier.text
      const absolute = paths.isLocal(specifier) ? paths.resolve(specifier, path) : undefined
      if (!absolute) continue
      const span = file.span(statement.moduleSpecifier.getStart(), statement.moduleSpecifier.end)
      if (specifier.endsWith('.css') && !statement.importClause) {
        if (!statSync(absolute, { throwIfNoEntry: false })?.isFile()) {
          diagnostics.push({
            code: 'missing-stylesheet',
            message: `${specifier} was not found`,
            span,
          })
          continue
        }
        const css = new AuthoredFile(
          join(dirname(file.path), relative(dirname(path), absolute))
            .split(sep)
            .join('/'),
          readFileSync(absolute, 'utf8'),
        )
        const read = readSheet([{ text: css.text, offset: 0 }], css, diagnostics, theme)
        sheet.rules.push(...read.rules)
        if (read.variables) sheet.variables = read.variables
        sheets.add(specifier)
        continue
      }
      const clause = statement.importClause
      if (!clause || clause.isTypeOnly) continue
      const wanted = [
        ...(clause.name ? [{ local: clause.name.text, name: DEFAULT }] : []),
        ...(clause.namedBindings && ts.isNamedImports(clause.namedBindings)
          ? clause.namedBindings.elements
              .filter(({ isTypeOnly }) => !isTypeOnly)
              .map(({ name, propertyName }) => ({
                local: name.text,
                name: (propertyName ?? name).text,
              }))
          : []),
      ]
      const resolved = resolveModule(specifier, path)
      if (!resolved) {
        if (clause.name && (specifier.endsWith('.tsx') || !extname(specifier)))
          imports.push({ name: clause.name.text, from: specifier, span })
        continue
      }
      for (const { local, name } of wanted) {
        const found =
          componentAt(resolved, name, resolveLocal) ??
          (name === DEFAULT && extname(resolved) === '.tsx'
            ? { file: resolved, component: undefined }
            : undefined)
        if (!found || (name !== DEFAULT && makesContext(found.file))) continue
        known.add(local)
        if (used && !used.has(local)) continue
        imports.push({
          name: local,
          from: found.file,
          span,
          ...(found.component !== undefined && { component: found.component }),
        })
      }
    }
    for (const name of declared.keys()) {
      known.add(name)
      if (name === own || !used?.has(name)) continue
      imports.push({
        name,
        from: path,
        span: file.span(0, 0),
        ...(name !== primary && { component: name }),
      })
    }
    const routes = file.text.includes('RouterProvider') ? readReactRoutes(path) : undefined
    if (routes && 'routes' in routes)
      for (const { component, file: shown } of routes.routes)
        imports.push({ name: component, from: shown, span: file.span(0, 0) })
    return {
      text: file.text,
      imports,
      sheet,
      ...(app && {
        modules: new Map([[join(app, '__mavis-pictures.d.ts'), PICTURES]]),
      }),
      draft(name, project, shared, imported, diagnostics) {
        const source = project.program.getSourceFile(path)!
        const errors = typeErrors(project, source, ({ start, end }) => file.span(start, end))
        diagnostics.push(...errors)
        if (errors.length) return undefined
        const bindings = new ReactBindings(project.checker)
        bindings.routes = routes
        bindings.isNative = app !== undefined
        const context: Context = {
          ...project,
          bindings,
          diagnostics,
          models: new Models(project.checker, shared),
          locals: new Map(),
          variables: new Map(),
          span: (node) => file.span(node.getStart(source), node.end),
        }
        const draft = lowerComponent(name, source, imported, sheets, bindings, context, {
          component,
          known,
          shares: declared.size > 1,
        })
        return {
          ...draft,
          finish(component) {
            draft.finish?.(component)
            snapshotHandlers(component, bindings, source, imported, diagnostics)
          },
        }
      },
    }
  },
})
