import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { vueFrontend } from '@getcortexlabs/mavis-compiler-vue'
import { reactFrontend } from '@getcortexlabs/mavis-compiler-react'
import { dartFrontend } from '@getcortexlabs/mavis-compiler-dart'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, describeApp, targets } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const examples = join(root, 'examples/reading-list')
const sources = [
  [vueFrontend, 'vue/ReadingList.vue'],
  [reactFrontend, 'react/ReadingList.tsx'],
  [dartFrontend, 'dart/reading_list.dart'],
] as const

for (const [frontend, entry] of sources) {
  it.skipIf(frontend === dartFrontend && !hasDart)(
    `builds the persistent reading list from ${entry} for all four destinations`,
    { timeout: 120_000 },
    () => {
      const { module, diagnostics } = frontend.lower({ root, files: [join(examples, entry)] })
      expect(diagnostics).toEqual([])
      const component = module.components.find((c) => c.name === 'ReadingList')!
      expect(component.state.flatMap((s) => s.storageKey ?? [])).toEqual(['books', 'filter'])
      const views: ir.View[] = []
      ir.visitViews([component.view], {
        view(n) {
          views.push(n)
        },
      })
      expect(views).toContainEqual(
        expect.objectContaining({
          kind: 'list',
          rows: expect.objectContaining({ key: expect.objectContaining({ name: 'title' }) }),
        }),
      )
      expect(views).toContainEqual(expect.objectContaining({ kind: 'picker' }))
      expect(views).toContainEqual(
        expect.objectContaining({
          kind: 'screen',
          presentations: [
            expect.objectContaining({ kind: 'sheet' }),
            expect.objectContaining({ kind: 'alert' }),
          ],
        }),
      )

      const app = { ...describeApp('ReadingList'), root: component.name }
      for (const platform of ['mobile', 'desktop'] as const) {
        const swift = targets.swiftui.emit(module, { app, platform })
        expect(swift.diagnostics).toEqual([])
        const source = swift.files.find((f) => f.path.endsWith('/ReadingList.swift'))!.contents
        for (const native of [
          'SwiftUI.List {',
          'SwiftUI.Picker(',
          '.alert(',
          '.sheet(',
          'MavisStorage.read(',
        ])
          expect(source).toContain(native)
        if (hasSwift) {
          const dir = mkdtempSync(join(tmpdir(), 'mavis-reading-'))
          try {
            const paths = swift.files
              .filter((f) => f.path.includes('/Sources/'))
              .map((f) => {
                const path = join(dir, basename(f.path))
                writeFileSync(path, f.contents)
                return path
              })
            const checked = typecheck(paths, platform)
            expect(checked.status, checked.stderr).toBe(0)
          } finally {
            rmSync(dir, { recursive: true, force: true })
          }
        }
        const kotlin = targets.compose.emit(module, { app, platform })
        expect(kotlin.diagnostics).toEqual([])
        const screen = kotlin.files.find((f) => f.path.endsWith('/ReadingList.kt'))!.contents
        for (const native of [
          'LazyColumn(',
          'key = {',
          'MvPicker(',
          'MvAlert(',
          'MvSheet(',
          'MvPersist(',
        ])
          expect(screen).toContain(native)
        expect(
          kotlin.files.find((f) => f.path.endsWith('/designsystem/Presentations.kt'))!.contents,
        ).toContain(platform === 'mobile' ? 'ModalBottomSheet(' : 'Dialog(onDismissRequest')
        expect(kotlin.files.find((f) => f.path.endsWith('/build.gradle.kts'))!.contents).toContain(
          'kotlinx-serialization-json',
        )
      }
    },
  )
}

describe('native storage', () => {
  it.skipIf(!hasSwift)(
    'restores a generated Swift model in a second process and falls back for incompatible data',
    { timeout: 120_000 },
    () => {
      const { module } = vueFrontend.lower({ root, files: [join(examples, 'vue/ReadingList.vue')] })
      const identifier = 'dev.mavis.tests.' + randomUUID()
      const app = { ...describeApp('ReadingList', identifier), root: 'ReadingList' }
      const dir = mkdtempSync(join(tmpdir(), 'mavis-storage-'))
      try {
        const built = targets.swiftui.emit(module, { platform: 'desktop', app })
        const paths = ['MvJSONField.swift', 'MavisStorage.swift', 'Book.swift'].map((filename) => {
          const path = join(dir, filename)
          writeFileSync(path, built.files.find((f) => basename(f.path) === filename)!.contents)
          return path
        })
        const binary = join(dir, 'probe')
        const main = fileURLToPath(
          new URL('../../swiftui/test/native/StorageProbe.swift', import.meta.url),
        )
        const compiler = spawnSync(
          'xcrun',
          ['--sdk', 'macosx', 'swiftc', '-parse-as-library', ...paths, main, '-o', binary],
          { encoding: 'utf8' },
        )
        expect(compiler.status, compiler.stderr).toBe(0)
        for (const action of ['write', 'restore', 'fallback']) {
          const run = spawnSync(binary, [action, identifier], { encoding: 'utf8' })
          expect(run.status, run.stderr).toBe(0)
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
})

it.each([
  [
    "const a = ref(persist('key', 'x'))\nconst b = ref(persist('key', 'y'))",
    '<Text>{{ a }}{{ b }}</Text>',
    'invalid-storage',
  ],
  [
    "const key = 'choice'\nconst value = ref(persist(key, 'All'))",
    '<Text>{{ value }}</Text>',
    'invalid-storage',
  ],
  [
    "const value = ref('A')",
    `<Picker label="Pick" v-model="value" :options="['A', 'A']" />`,
    'unsupported-value',
  ],
  [
    "const items = ref(['one'])",
    '<List><Text v-for="item in items">{{ item }}</Text></List>',
    'unsupported-layout',
  ],
  [
    "const items = ref(['one'])",
    '<List><Text v-for="(item, index) in items" :key="index">{{ item }}</Text></List>',
    'unsupported-key',
  ],
  [
    'const open = ref(false)',
    '<Screen><Text>Home</Text><Sheet v-model="open"><Text>Detail</Text></Sheet></Screen>',
    'unsupported-page',
  ],
] as const)('rejects %s in %s with %s', { timeout: 30_000 }, (code, template, diagnostic) => {
  const dir = mkdtempSync(join(root, 'node_modules/.mavis-reading-'))
  try {
    const entry = join(dir, 'Sample.vue')
    writeFileSync(
      entry,
      `<script setup lang="ts">\nimport { ref } from 'vue'\nimport { stored as persist } from '@getcortexlabs/mavis-compiler/storage'\n${code}\n</script>\n<template>${template}</template>`,
    )
    const result = compile({ root: dir, files: [entry] })
    expect(result.files).toEqual([])
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: diagnostic,
        span: expect.objectContaining({ file: 'Sample.vue' }),
      }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it(
  'presents an imported screen from the app that owns its stored model tree',
  { timeout: 30_000 },
  () => {
    const dir = mkdtempSync(join(root, 'node_modules/.mavis-sheet-'))
    try {
      const entry = join(dir, 'Library.vue')
      const child = join(dir, 'Details.vue')
      writeFileSync(
        entry,
        `<script setup lang="ts">
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import Details from './Details.vue'
interface Book { title: string }
interface Shelf { name: string; books: Book[] }
const shelf = ref<Shelf>(stored('shelf', { name: 'Now', books: [] }))
const open = ref(false)
</script>
<template><Screen><Button :text="shelf.name" @click="open = true" /><Sheet v-model="open"><Details :title="shelf.name" @close="open = false" /></Sheet></Screen></template>`,
      )
      writeFileSync(
        child,
        `<script setup lang="ts">
defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()
</script>
<template><Screen><Column><Text>{{ title }}</Text><Button text="Close" @click="emit('close')" /></Column></Screen></template>`,
      )
      for (const target of ['swiftui', 'compose'] as const) {
        const result = compile({ root: dir, files: [entry], target })
        expect(result.diagnostics).toEqual([])
        const file = result.files.find((f) => /^(Views|ui)\/Library\./.test(f.path))!
        expect(file.contents).toContain('Details(')
        expect(file.contents).toContain(
          target === 'swiftui' ? 'decode([Book].self' : 'MvCodecs.list(Library_Book.__mvCodec)',
        )
      }
      writeFileSync(
        child,
        `<script setup lang="ts">
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
defineProps<{ title: string }>()
defineEmits<{ close: [] }>()
const childState = ref(stored('detail', ''))
</script><template><Screen><Text>{{ childState }}</Text></Screen></template>`,
      )
      expect(compile({ root: dir, files: [entry] }).diagnostics).toContainEqual(
        expect.objectContaining({ code: 'invalid-storage' }),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
