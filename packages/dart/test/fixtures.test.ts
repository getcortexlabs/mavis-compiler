import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { Module } from '@getcortexlabs/mavis-compiler-ir'
import { compose } from '@getcortexlabs/mavis-compiler-compose'
import { swiftui } from '@getcortexlabs/mavis-compiler-swiftui'
import { expect, it } from 'vitest'
import { fixtures } from '../../../test/support/fixtures.js'
import { layout } from '../../../test/support/layout.js'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { dartFrontend } from '../src/index.js'

function contract(module: Module) {
  const declarations = (items: { name: string; type: unknown }[]) =>
    items.map(({ name, type }) => [name, type])
  return Object.fromEntries(
    module.components.map((c) => [
      c.name,
      {
        view: layout(c.view),
        props: declarations(c.props),
        events: c.events.map((e) => [e.name, e.parameters.map((p) => p.type)]),
        state: declarations(c.state),
        computed: declarations(c.computed),
        functions: c.functions.map((f) => [f.name, f.parameters.map((p) => p.type), f.result]),
        watchers: c.watchers.map((w) => [w.immediate, w.sources.map((s) => s.source.type)]),
        effects: c.effects.length,
      },
    ]),
  )
}

it.skipIf(!hasDart).each(fixtures)(
  'compiles the $name layout from Dart to both targets',
  { timeout: 120_000 },
  (fixture) => {
    const files = fixture.sources('dart', '.dart').filter((f) => basename(f) !== 'models.dart')
    const result = dartFrontend.lower({ root: fixture.root, files })
    expect(result.diagnostics).toEqual([])
    const reference: Module = JSON.parse(readFileSync(fixture.ir, 'utf8'))
    expect(contract(result.module)).toEqual(contract(reference))
    for (const backend of [swiftui, compose]) {
      const generated = backend.emit(result.module)
      expect(generated.diagnostics).toEqual([])
      if (backend === swiftui && hasSwift) {
        const dir = mkdtempSync(join(tmpdir(), 'mavis-dart-swift-'))
        try {
          const paths = generated.files.map((f) => {
            const path = join(dir, f.path)
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, f.contents)
            return path
          })
          const checked = typecheck(paths)
          expect(checked.status, checked.stderr).toBe(0)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      }
      for (const c of result.module.components)
        expect(generated.files.some((f) => f.contents.includes(c.span.file))).toBe(true)
    }
  },
)
