import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** The package that a NativeScript app written in Vue depends on, which gives what Vue gives. */
export const NATIVESCRIPT_VUE = 'nativescript-vue'

/**
 * Whether the project of a file depends on nativescript-vue, whose templates hold the elements of
 * NativeScript: the nearest package.json says.
 */
export function isNativeScript(path: string): boolean {
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      const read = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>
      return ['dependencies', 'devDependencies'].some((field) => {
        const listed = read[field]
        return typeof listed === 'object' && listed !== null && NATIVESCRIPT_VUE in listed
      })
    }
    if (dirname(dir) === dir) return false
  }
}
