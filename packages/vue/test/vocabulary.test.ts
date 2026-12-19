import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { AuthoredFile } from '@getcortexlabs/mavis-compiler-typescript'
import { vueFrontend } from '../src/index.js'
import { readOutline } from '../src/vue/outline.js'

it('keeps imports from other packages in the same npm scope visible to the template', () => {
  const script = `import { request } from '@getcortexlabs/mavis-compiler/http'
import { MapView } from '@getcortexlabs/maps'`
  const file = new AuthoredFile('Example.vue', script)
  const outline = readOutline(file, { start: 0, end: script.length }, [])
  expect(outline.natives).toEqual(['MapView'])
  expect(outline.names).toEqual(['MapView'])
})

function read(template: string, runtime = 'vue') {
  const root = mkdtempSync(join(tmpdir(), 'mavis-vue-'))
  const file = join(root, 'Example.vue')
  try {
    symlinkSync(
      fileURLToPath(new URL('../../../node_modules', import.meta.url)),
      join(root, 'node_modules'),
      'junction',
    )
    writeFileSync(
      file,
      '<script setup lang="ts">\nimport {ref} from "' +
        runtime +
        '"\nconst value = ref(1)\n</script>\n<template>' +
        template +
        '</template>',
    )
    return vueFrontend.lower({ root, files: [file] })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

it('reads Vue text, typed interpolation and click handlers over Mavis Compiler components', () => {
  const { module, diagnostics } = read(
    '<Column><Row><Text>Count {{ value }}!</Text></Row><Button @click="value++">Add one</Button></Column>',
  )
  expect(diagnostics).toEqual([])
  expect(module.components[0]?.view).toMatchObject({
    kind: 'stack',
    axis: 'vertical',
    children: [
      {
        kind: 'stack',
        axis: 'horizontal',
        children: [
          {
            kind: 'text',
            content: {
              kind: 'interpolation',
              parts: [{ value: 'Count ' }, { kind: 'state', name: 'value' }, { value: '!' }],
            },
          },
        ],
      },
      { kind: 'button', label: { value: 'Add one' }, action: [{ kind: 'assign' }] },
    ],
  })
})

it('points to the Vue source when an interpolated name is unknown', () => {
  const { diagnostics } = read('<Text>Count {{ missing }}</Text>')
  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        span: expect.objectContaining({
          file: 'Example.vue',
          start: expect.objectContaining({ line: 5 }),
        }),
      }),
    ]),
  )
})

it("reports ambiguous labels, unknown tags and imports other than Vue's", () => {
  expect(read('<Text text="a">b</Text>').diagnostics.map((d) => d.code)).toContain(
    'invalid-template',
  )
  expect(read('<VerticalBox />').diagnostics.map((d) => d.code)).toContain('unknown-element')
  expect(read('<Text />', '@vue/reactivity').diagnostics.length).toBeGreaterThan(0)
})

it('accepts kebab-case component props and shorthand Vue booleans', () => {
  const { module, diagnostics } = read(
    '<Screen><Toolbar title="Expenses" large-title/><Box><Text vertical-alignment="bottom">Total</Text></Box></Screen>',
  )
  expect(diagnostics).toEqual([])
  expect(module.components[0]?.view).toMatchObject({
    kind: 'screen',
    bar: { isLarge: true },
    content: { kind: 'layers', children: [{ style: { vertical: 'end' } }] },
  })
})
