import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { compile, type Target } from '../../packages/compiler/src/compile.js'
import { REACT_NATIVE_TYPES } from './react-native.js'
import { typecheck } from './swift.js'

export const root = fileURLToPath(new URL('../../', import.meta.url))
const made: string[] = []

/** Removes the apps that the tests of a file made: call it after each of them. */
export function removeProjects(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

/** A React Native app, whose packages are only their types. */
export function project(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(root, '.mavis-react-native-'))
  made.push(dir)
  const all = {
    'package.json': JSON.stringify({ name: 'app', dependencies: { 'react-native': '0.88.1' } }),
    ...REACT_NATIVE_TYPES,
    ...files,
  }
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), contents)
  }
  return dir
}

export type Built = ReturnType<typeof compile>

export function build(
  dir: string,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
): Built {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Sample', identifier: 'com.example.sample' },
  })
}

export const file = (result: Built, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

export const messages = (result: Built) => result.diagnostics.map(({ message }) => message)

/** What the Swift compiler says of the views that were generated, which is nothing when they are right. */
export function check(dir: string, result: Built, platform: Platform = 'mobile'): string {
  const out = join(dir, 'swift', platform)
  const paths = result.files.flatMap(({ path, contents }) => {
    if (!path.endsWith('.swift') || path.endsWith('Package.swift')) return []
    const written = join(out, path)
    mkdirSync(dirname(written), { recursive: true })
    writeFileSync(written, contents)
    return [written]
  })
  return typecheck(paths, platform).stderr
}
