import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { AuthoredFile } from '@rafaelaugusto/mavis-compiler-typescript'
import { readSheet, type Sheet } from '@rafaelaugusto/mavis-compiler-ui'
import { readOutline, type Outline } from './outline.js'
import { readSfc } from './sfc.js'
import { readTemplate, type TemplateNode } from './template-tree.js'
import type { Routes } from '@rafaelaugusto/mavis-compiler-frontend'
import { readRoutes } from './router.js'
import { buildVirtualModule, type VirtualModule } from './virtual.js'
import { NativeSetup } from './native-setup.js'
import { pageActions } from './page-actions.js'
import { nativeAdapters } from './native-adapters.js'
import { isNativeScript } from './nativescript.js'

/** A component as it is read before any of it is typed. */
export interface Source {
  file: AuthoredFile
  setup?: NativeSetup
  path: string
  outline: Outline
  template: TemplateNode
  module: VirtualModule
  sheet: Sheet
  /** The routes of vue-router that its `<RouterView>` shows, and where that is written. */
  router?: { read: Routes; span: ir.Span }
  /** Whether it is a component of a NativeScript app, whose `<Frame>` opens screens over its first. */
  nativeScript?: true
}

export function readSource(
  file: AuthoredFile,
  path: string,
  diagnostics: ir.Diagnostic[],
  theme?: ir.ThemeVariables,
): Source | undefined {
  let sfc = readSfc(file)
  const setup = sfc.script && isNativeScript(path) ? new NativeSetup(file, path, sfc) : undefined
  if (setup) {
    const actions = pageActions(setup)
    nativeAdapters(setup, actions)
    const adapted = setup.finish()
    if (adapted !== file) {
      file = adapted
      sfc = readSfc(file)
    }
  }
  const outline = readOutline(file, sfc.script, diagnostics)
  const template = readTemplate(sfc.template, file, diagnostics)
  const sheet = readSheet(sfc.styles, file, diagnostics, theme)
  if (!template || diagnostics.length > 0) return undefined
  const nativeScript = isNativeScript(path)
  const view = routerView(template)
  const router = view && { read: readRoutes(path), span: view.span }
  const guarded = !!(router && 'routes' in router.read && (router.read.guard || router.read.after))
  const module = buildVirtualModule(
    file,
    path,
    sfc.script,
    template,
    outline,
    nativeScript,
    guarded,
  )
  return {
    file,
    setup,
    path,
    outline,
    template,
    module,
    sheet,
    ...(router && { router }),
    ...(nativeScript && { nativeScript: true as const }),
  }
}

/** The `<RouterView>` of a template, which shows the screens of vue-router. */
function routerView(node: unknown): { span: ir.Span } | undefined {
  if (!node || typeof node !== 'object') return undefined
  const held = node as { kind?: string; tag?: string; span?: ir.Span }
  if (held.kind === 'element' && (held.tag === 'RouterView' || held.tag === 'router-view'))
    return { span: held.span! }
  for (const value of Object.values(node)) {
    const found = Array.isArray(value)
      ? value.map(routerView).find(Boolean)
      : typeof value === 'object' && value !== null && 'kind' in value
        ? routerView(value)
        : undefined
    if (found) return found
  }
  return undefined
}
