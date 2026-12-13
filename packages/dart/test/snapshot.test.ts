import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@rafaelaugusto/mavis-compiler'
import { hasDart } from '../../../test/support/dart.js'

const root = mkdtempSync(join(tmpdir(), 'mavis-dart-snapshot-'))
const config = new URL('../../../.dart_tool/package_config.json', import.meta.url)
const kept = join(root, '.dart_tool', 'mavis_compiler')

function resolve(extra: object[] = []) {
  const resolved = JSON.parse(readFileSync(config, 'utf8'))
  for (const pkg of resolved.packages) pkg.rootUri = new URL(pkg.rootUri, config).href
  resolved.packages.push(
    {
      name: 'probe',
      rootUri: pathToFileURL(root + '/').href,
      packageUri: 'lib/',
      languageVersion: '3.10',
    },
    ...extra,
  )
  writeFileSync(join(root, '.dart_tool/package_config.json'), JSON.stringify(resolved))
}

const swift = () => {
  const result = compile({ root, files: ['counter.dart'], target: 'swiftui' })
  expect(result.diagnostics).toEqual([])
  return result.files.find(({ path }) => path.endsWith('Views/Counter.swift'))?.contents
}

const snapshots = () => readdirSync(kept).filter((name) => name.endsWith('.jit'))

describe.skipIf(!hasDart)('the snapshot of the Dart frontend', () => {
  beforeAll(() => {
    mkdirSync(join(root, '.dart_tool'))
    resolve()
    writeFileSync(join(root, 'pubspec.yaml'), 'name: probe\nenvironment:\n  sdk: ^3.10.0\n')
    writeFileSync(
      join(root, 'counter.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Counter extends Component {
  int count = 0;

  @override
  View build() => Button('Count \${count}', onClick: () => count++);
}
`,
    )
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it(
    'is left by the first build in .dart_tool, and the next builds write the same',
    { timeout: 240_000 },
    () => {
      const first = swift()
      expect(first).toContain('Count \\(count)')
      const [snapshot] = snapshots()
      expect(snapshots()).toEqual([expect.stringMatching(/^frontend-[0-9a-f]{16}\.jit$/)])
      expect(readdirSync(kept)).toEqual([snapshot])
      expect(swift()).toBe(first)
      expect(snapshots()).toEqual([snapshot])
    },
  )

  it('is written again when it cannot run', { timeout: 240_000 }, () => {
    const [snapshot] = snapshots()
    const path = join(kept, snapshot!)
    writeFileSync(path, 'not a snapshot')
    const before = swift()
    expect(before).toContain('Count \\(count)')
    expect(snapshots()).toEqual([snapshot])
    expect(statSync(path).size).toBeGreaterThan(1_000_000)
  })

  it(
    'takes another name when the project resolves other packages, and drops the old one',
    { timeout: 240_000 },
    () => {
      const [old] = snapshots()
      resolve([
        {
          name: 'extra',
          rootUri: pathToFileURL(join(root, 'extra') + '/').href,
          packageUri: 'lib/',
          languageVersion: '3.10',
        },
      ])
      expect(swift()).toContain('Count \\(count)')
      expect(snapshots()).toHaveLength(1)
      expect(snapshots()).not.toEqual([old])
    },
  )
})
