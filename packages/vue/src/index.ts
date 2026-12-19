import { componentFrontend } from '@getcortexlabs/mavis-compiler-frontend'
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { AuthoredFile } from '@getcortexlabs/mavis-compiler-typescript'
import { fromNativeScript, readSheet, type Sheet } from '@getcortexlabs/mavis-compiler-ui'
import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { globalSheet, isNativeScript } from './vue/nativescript.js'

export { startedComponent, nativeScriptRoot } from './vue/nativescript.js'
import { lowerSource, virtualPath } from './vue/component.js'
import { readSource } from './vue/source.js'
import { UNREADABLE } from './vue/virtual.js'

export const vueFrontend = componentFrontend({
  name: 'vue',
  modulePath: virtualPath,
  unreadable: UNREADABLE,
  read(file, path, diagnostics, _paths, theme) {
    const source = readSource(file, path, diagnostics, theme)
    if (!source) return undefined
    const nativeScript = isNativeScript(path)
    const global = nativeScript ? globalSheet(path) : undefined
    const sheet = global
      ? withGlobal(
          source.sheet,
          global,
          join(dirname(file.path), relative(dirname(path), global)),
          diagnostics,
          theme,
        )
      : source.sheet
    return {
      nativeScript,
      focus: source.setup?.focus,
      provides: source.setup?.provides,
      needs: source.setup?.needs,
      modules: source.setup?.modules,
      presentations: source.setup?.presentations,
      text: source.module.text,
      imports: [
        ...source.outline.components,
        ...(source.router && 'routes' in source.router.read
          ? source.router.read.routes.map(({ component, file }) => ({
              name: component,
              from: file,
              span: source.router!.span,
            }))
          : []),
      ],
      sheet,
      routeLimits: source.router?.read.limits,
      routeBudgets:
        source.router && 'routes' in source.router.read
          ? { preload: source.router.read.preload, preloadData: source.router.read.preloadData }
          : undefined,
      ...(source.router && 'routes' in source.router.read && { routes: source.router.read.routes }),
      draft(name, project, models, imported, diagnostics) {
        const lowered = lowerSource(source, project, models, imported, diagnostics)
        if (!lowered) return undefined
        const { root: written, slots, ...script } = lowered
        const span = file.span(0, file.text.length)
        const [root, ...more] = nativeScript ? fromNativeScript(written, diagnostics) : [written]
        if (!root || more.length > 0) return undefined
        return {
          declared: {
            name,
            ...script,
            ...(source.setup?.guard && { leaveGuard: source.setup.guard }),
            ...(source.setup?.pageEvents && { pageEvents: source.setup.pageEvents }),
            ...(slots.length && { slots }),
            span,
          },
          root,
        }
      },
    }
  },
})

/** The rules of the app.css of a NativeScript app ahead of those of the component, which win. */
function withGlobal(
  own: Sheet,
  path: string,
  shown: string,
  diagnostics: ir.Diagnostic[],
  theme?: ir.ThemeVariables,
): Sheet {
  const file = new AuthoredFile(shown, readFileSync(path, 'utf8'))
  const global = readSheet([{ text: file.text, offset: 0 }], file, diagnostics, theme)
  return { ...own, rules: [...global.rules, ...own.rules] }
}
