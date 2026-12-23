import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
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
import { folderName, PICTURES, reactNativeProject } from './native/project.js'
import { snapshotHandlers } from './snapshots.js'

export { reactNativeProject, registeredComponent, registers } from './native/project.js'

export const reactFrontend = componentFrontend({
  name: 'react',
  modulePath: (path) => path,
  named: folderName,
  unreadable: 'export default function Invalid(props: any): any { return null }',
  options: {
    jsx: ts.JsxEmit.ReactJSX,
    allowImportingTsExtensions: true,
    noUncheckedSideEffectImports: false,
  },
  read(file, path, diagnostics, paths, theme) {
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
      const named =
        clause?.namedBindings && ts.isNamedImports(clause.namedBindings)
          ? clause.namedBindings.elements.filter(
              ({ isTypeOnly, name }) => !isTypeOnly && /^[A-Z]/.test(name.text),
            )
          : []
      const names = [...(clause?.name ? [clause.name] : []), ...named.map(({ name }) => name)]
      if (!clause || clause.isTypeOnly || !names.length) continue
      const resolved = ts.resolveModuleName(
        specifier,
        path,
        { moduleResolution: ts.ModuleResolutionKind.Bundler, ...paths.options },
        ts.sys,
      ).resolvedModule?.resolvedFileName
      if (
        (resolved && extname(resolved) === '.tsx') ||
        specifier.endsWith('.tsx') ||
        (!resolved && !extname(specifier) && clause.name)
      ) {
        const isContext = !!resolved && /\bcreateContext\b/.test(readFileSync(resolved, 'utf8'))
        for (const { text } of isContext ? names.slice(0, clause.name ? 1 : 0) : names)
          imports.push({ name: text, from: resolved ?? specifier, span })
      }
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
        const draft = lowerComponent(name, source, imported, sheets, bindings, context)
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
