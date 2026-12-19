import { readFileSync } from 'node:fs'
import type { Module } from '@getcortexlabs/mavis-compiler-ir'
import { expect, it } from 'vitest'
import { fixtures } from '../../../test/support/fixtures.js'
import { compose } from '../src/index.js'

it.each(fixtures)('emits every component and model in $name from the shared IR', (fixture) => {
  const module = JSON.parse(readFileSync(fixture.ir, 'utf8')) as Module
  const { files, diagnostics } = compose.emit(module)
  expect(diagnostics).toEqual([])
  for (const component of module.components) {
    const source = files.find((file) => file.path === `ui/${component.name}.kt`)?.contents
    expect(source).toContain('@Composable')
    expect(source).toContain('fun ' + component.name + '(')
  }
  for (const model of module.models) {
    expect(files.find((file) => file.path === `model/${model.name}.kt`)?.contents).toContain(
      'class ' + model.name,
    )
  }
})

it('rejects Android identifiers before writing an incomplete project', () => {
  const fixture = fixtures.find((f) => f.name === 'counter')!
  const module = JSON.parse(readFileSync(fixture.ir, 'utf8')) as Module
  const output = compose.emit(module, {
    platform: 'mobile',
    app: { name: 'Counter', root: 'Counter', identifier: 'no-dots' },
  })
  expect(output.files).toEqual([])
  expect(output.diagnostics.map((d) => d.code)).toContain('unsupported-app')
})

it('gives a function that every JVM object has a name of its own on the JVM', () => {
  const fixture = fixtures.find((f) => f.name === 'counter')!
  const module = JSON.parse(readFileSync(fixture.ir, 'utf8')) as Module
  const counter = module.components.find((c) => c.name === 'Counter')!
  counter.functions.push({
    name: 'notify',
    parameters: [],
    result: undefined,
    body: [],
    span: counter.span,
  })
  const source = compose.emit(module).files.find((file) => file.path === 'ui/Counter.kt')!.contents
  expect(source).toContain('    @JvmName("mvNotify")\n    fun notify() {')
})
