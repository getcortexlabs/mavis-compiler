import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Module, NativeSource, NativeSources } from '@getcortexlabs/mavis-compiler-ir'

const EXTENSIONS: Record<keyof NativeSources, string> = {
  swift: '.swift',
  kotlin: '.kt',
  android: '.android.kt',
  desktop: '.desktop.kt',
}

/** The files that implement the natives of each declaration, beside it and named as it is. */
export function nativeSources(module: Module, root: string): Map<string, NativeSources> {
  const found = new Map<string, NativeSources>()
  for (const { span } of (module.natives ?? []).filter(
    (native) => native.kind === 'view' || !native.builtIn,
  )) {
    if (found.has(span.file)) continue
    const stem = span.file.replace(/\.(tsx?|dart)$/, '')
    const sources: NativeSources = {}
    for (const [kind, extension] of Object.entries(EXTENSIONS) as [keyof NativeSources, string][]) {
      const path = stem + extension
      const absolute = resolve(root, path)
      if (!statSync(absolute, { throwIfNoEntry: false })?.isFile()) continue
      const source: NativeSource = { path, contents: readFileSync(absolute, 'utf8') }
      sources[kind] = source
    }
    found.set(span.file, sources)
  }
  return found
}
