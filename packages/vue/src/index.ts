import { componentFrontend } from '@rafaelaugusto/mavis-compiler-frontend'
import { fromNativeScript } from '@rafaelaugusto/mavis-compiler-ui'
import { isNativeScript } from './vue/nativescript.js'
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
    return {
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
      sheet: source.sheet,
      ...(source.router && 'routes' in source.router.read && { routes: source.router.read.routes }),
      draft(name, project, models, imported, diagnostics) {
        const lowered = lowerSource(source, project, models, imported, diagnostics)
        if (!lowered) return undefined
        const { root: written, slots, ...script } = lowered
        const span = file.span(0, file.text.length)
        const [root, ...more] = nativeScript ? fromNativeScript(written, diagnostics) : [written]
        if (!root || more.length > 0) return undefined
        return { declared: { name, ...script, ...(slots.length && { slots }), span }, root }
      },
    }
  },
})
