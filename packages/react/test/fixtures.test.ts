import { readFileSync } from 'node:fs'
import type { Module } from '@getcortexlabs/mavis-compiler-ir'
import { compose } from '@getcortexlabs/mavis-compiler-compose'
import { swiftui } from '@getcortexlabs/mavis-compiler-swiftui'
import { describe, expect, it } from 'vitest'
import { fixtures } from '../../../test/support/fixtures.js'
import { reactFrontend } from '../src/index.js'

import { layout } from '../../../test/support/layout.js'

describe.each(fixtures)('React $name', (fixture) => {
  it('reproduces the Vue layout and emits both native targets', () => {
    const files = fixture.sources('react', '.tsx')
    const { module, diagnostics } = reactFrontend.lower({ root: fixture.root, files })
    expect(diagnostics).toEqual([])
    const reference = JSON.parse(readFileSync(fixture.ir, 'utf8')) as Module
    const layouts = (m: Module) =>
      Object.fromEntries(m.components.map((c) => [c.name, layout(c.view)]))
    expect(layouts(module)).toEqual(layouts(reference))
    for (const backend of [swiftui, compose]) {
      const result = backend.emit(module)
      expect(result.diagnostics).toEqual([])
      for (const component of module.components)
        expect(result.files.some((f) => f.contents.includes(component.span.file))).toBe(true)
    }
  })
})

describe('React effects on Compose', () => {
  it('hands the values of the render that an effect reads to its method', () => {
    const root = new URL('../../..', import.meta.url).pathname
    const files = ['packages/react/test/native/StateProbe.tsx']
    const { module, diagnostics } = reactFrontend.lower({ root, files })
    expect(diagnostics).toEqual([])
    const kotlin = compose.emit(module).files.find((f) => f.path.endsWith('StateProbe.kt'))!
    expect(kotlin.contents).toContain('fun __mvWatch0(render_count: Long) {')
    expect(kotlin.contents).toContain('val render_count = __mvState.count')
    expect(kotlin.contents).toContain('__mvState.__mvWatch0(render_count)')
  })
})
