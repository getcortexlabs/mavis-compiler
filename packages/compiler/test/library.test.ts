import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, describeApp } from '../src/compile.js'
import type { OutputFile } from '@getcortexlabs/mavis-compiler-ir'
import { hasDart } from '../../../test/support/dart.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const example = join(root, 'examples/library')

for (const entry of ['vue/Library.vue', 'react/Library.tsx', 'dart/library.dart']) {
  it.skipIf(entry.endsWith('.dart') && !hasDart)(
    `generates tabs, screen inputs and assets for all four destinations from ${entry}`,
    { timeout: 180_000 },
    () => {
      const expected = readFileSync(join(example, 'assets/cover.png'))
      for (const platform of ['mobile', 'desktop'] as const) {
        for (const target of ['swiftui', 'compose'] as const) {
          const { files, diagnostics } = compile({
            root: example,
            files: [join(example, entry)],
            target,
            platform,
            app: describeApp('Library'),
          })
          expect(diagnostics).toEqual([])
          const images = files.filter((f) => f.path.endsWith('.png'))
          expect(images).toHaveLength(1)
          expect(images[0]!.path).toContain(
            target === 'swiftui'
              ? '/Sources/Resources/'
              : platform === 'mobile'
                ? '/src/main/assets/mavis/'
                : '/src/main/resources/mavis/',
          )
          expect(Buffer.from(images[0]!.contents, 'base64').equals(expected)).toBe(true)
          const source = (suffix: string) =>
            files.find((f) => f.path.endsWith('/' + suffix))!.contents
          if (target === 'compose') {
            const view = source('Library.kt')
            expect(view.match(/MvNavigation\(/g)).toHaveLength(2)
            for (const call of [
              'MvTabs(',
              'MvSearch(',
              'multiline = true',
              'MvDatePicker(',
              'MvPicture(',
              'enabled = !',
            ])
              expect(view).toContain(call)
            if (platform === 'mobile')
              expect(source('AndroidManifest.xml')).toContain('android.permission.INTERNET')
            else expect(source('designsystem/Tabs.kt')).toContain('PrimaryTabRow(')
          } else {
            const view = source('Library.swift')
            expect(view.match(/NavigationStack\(path:/g)).toHaveLength(2)
            for (const call of [
              'SwiftUI.TabView(selection:',
              '.searchable(',
              'MvTextArea(',
              'MvCivilDatePicker(',
              'MvPicture(',
              '.disabled(',
            ])
              expect(view).toContain(call)
            expect(source('Package.swift')).toContain('.process("Resources")')
            if (hasSwift) checkSwift(files, platform)
          }
        }
      }
    },
  )
}

function checkSwift(files: OutputFile[], platform: 'mobile' | 'desktop') {
  const dir = mkdtempSync(join(tmpdir(), 'mavis-library-'))
  try {
    const sources = files
      .filter((f) => f.path.includes('/Sources/') && f.path.endsWith('.swift'))
      .map((f) => {
        const path = join(dir, basename(f.path))
        writeFileSync(path, f.contents)
        return path
      })
    const accessor = join(dir, 'BundleAccessor.swift')
    writeFileSync(
      accessor,
      'import Foundation\nextension Bundle { static let module = Bundle.main }\n',
    )
    const result = typecheck(platform === 'desktop' ? [...sources, accessor] : sources, platform)
    expect(result.status, result.stderr).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

it.skipIf(!hasSwift)(
  'keeps civil days independent of timezone in the SwiftUI picker',
  { timeout: 60_000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'mavis-civil-day-'))
    try {
      const main = join(dir, 'Day.swift')
      writeFileSync(
        main,
        `import Foundation
@main struct Day {
    static func main() {
        precondition(MvCivilDatePicker.parse("1970-01-01")?.timeIntervalSince1970 == 0)
        precondition(MvCivilDatePicker.format(MvCivilDatePicker.parse("2028-02-29")!) == "2028-02-29")
        precondition(MvCivilDatePicker.parse("2027-02-29") == nil)
        precondition(MvCivilDatePicker.parse("2028-2-29") == nil)
        precondition(MvCivilDatePicker.parse("10000-01-01") == nil)
        precondition(MvCivilDatePicker.parse("0000-01-01") == nil)
    }
}`,
      )
      const probe = join(dir, 'day')
      const built = spawnSync(
        'xcrun',
        [
          '--sdk',
          'macosx',
          'swiftc',
          '-parse-as-library',
          join(root, 'packages/swiftui/templates/MvCivilDatePicker.swift'),
          main,
          '-o',
          probe,
        ],
        { encoding: 'utf8' },
      )
      expect(built.status, built.stderr).toBe(0)
      for (const TZ of ['Pacific/Kiritimati', 'America/Los_Angeles']) {
        const run = spawnSync(probe, [], { env: { ...process.env, TZ }, encoding: 'utf8' })
        expect(run.status, run.stderr).toBe(0)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

it.each([
  ['<Tabs><Text>x</Text></Tabs>', 'unsupported-page'],
  [
    '<Tabs><Tab id="x" title="One"><Screen><Text>A</Text></Screen></Tab><Tab id="x" title="Two"><Screen><Text>B</Text></Screen></Tab></Tabs>',
    'unsupported-page',
  ],
  [
    '<Screen><Search v-model="query" /><Search v-model="query" /><Text>x</Text></Screen>',
    'unsupported-page',
  ],
  ['<Screen><Column><Search v-model="query" /></Column></Screen>', 'unknown-element'],
  ['<DatePicker v-model="flag" label="Day" />', 'unsupported-model'],
  ['<Button text="Save" :disabled="query" />', 'unsupported-value'],
  ['<Image src="ftp://example.org/cover.png" />', 'unsupported-image'],
  ['<Image src="./missing.png" />', 'invalid-image'],
  ['<Image src="./document.txt" />', 'invalid-image'],
])('reports %s with %s at the source', { timeout: 30_000 }, (template, code) => {
  const dir = mkdtempSync(join(root, 'node_modules/.mavis-library-'))
  try {
    const entry = join(dir, 'App.vue')
    writeFileSync(join(dir, 'document.txt'), 'This is text.')
    writeFileSync(
      entry,
      `<script setup lang="ts">\nimport { ref } from 'vue'\nconst query = ref('')\nconst flag = ref(false)\n</script>\n<template>${template}</template>`,
    )
    const result = compile({ root: dir, files: [entry] })
    expect(result.diagnostics, template).toContainEqual(
      expect.objectContaining({ code, span: expect.objectContaining({ file: 'App.vue' }) }),
    )
    expect(result.files).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it(
  'packages an asset relative to an imported tab with its own navigation',
  { timeout: 30_000 },
  () => {
    const dir = mkdtempSync(join(root, 'node_modules/.mavis-library-'))
    try {
      const entry = join(dir, 'App.vue')
      mkdirSync(join(dir, 'detail'))
      writeFileSync(
        join(dir, 'detail', 'cover.png'),
        readFileSync(join(example, 'assets/cover.png')),
      )
      writeFileSync(
        join(dir, 'detail', 'Detail.vue'),
        '<template><Navigation><Screen><Image src="./cover.png" /></Screen></Navigation></template>',
      )
      writeFileSync(
        entry,
        `<script setup lang="ts">\nimport Detail from './detail/Detail.vue'\n</script><template><Tabs><Tab id="detail" title="Detail"><Detail /></Tab></Tabs></template>`,
      )
      for (const target of ['swiftui', 'compose'] as const) {
        const result = compile({ root: dir, files: [entry], target, app: describeApp('Tabs') })
        expect(result.diagnostics).toEqual([])
        expect(result.files.filter((f) => f.path.endsWith('.png'))).toHaveLength(1)
        if (target === 'compose')
          expect(
            result.files.find((f) => f.path.endsWith('AndroidManifest.xml'))!.contents,
          ).not.toContain('android.permission.INTERNET')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
