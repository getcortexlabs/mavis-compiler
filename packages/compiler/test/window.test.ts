import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const MAIL = `<script setup lang="ts">
import { computed } from 'vue'
import { windowWidth } from '@getcortexlabs/mavis-compiler/native'

const wide = computed(() => windowWidth() >= 700)
</script>

<template>
  <Column>
    <Row v-if="wide">
      <Text text="List" />
      <Text text="Detail" />
    </Row>
    <Text v-else text="List" />
    <Text :text="\`\${windowWidth()} wide\`" />
  </Column>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-window-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Mail', identifier: 'com.example.mail' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('the width of the window', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'is measured at the root on SwiftUI for %s',
    (platform) => {
      const { result } = build({ 'Mail.vue': MAIL }, 'Mail.vue', 'swiftui', platform)
      expect(result.diagnostics).toEqual([])
      expect(file(result, 'Views/Mail.swift')).toContain('windowWidth() >= 700')
      expect(file(result, 'App/MailApp.swift')).toContain('Mail().modifier(MvMeasured())')
      expect(file(result, 'Support/MvWindow.swift')).toContain('onGeometryChange(for: Double.self)')
    },
  )

  it.each<Platform>(['mobile', 'desktop'])(
    'is measured at the root on Compose for %s',
    (platform) => {
      const { result } = build({ 'Mail.vue': MAIL }, 'Mail.vue', 'compose', platform)
      expect(result.diagnostics).toEqual([])
      expect(file(result, 'ui/Mail.kt')).toContain('windowWidth() >= 700')
      expect(file(result, platform === 'mobile' ? 'MainActivity.kt' : 'Main.kt')).toContain(
        'MvMeasured { Mail() }',
      )
    },
  )

  it('is not measured by an app that does not read it', () => {
    const { result } = build(
      { 'Mail.vue': '<template><Text text="List" /></template>\n' },
      'Mail.vue',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'App/MailApp.swift')).not.toContain('MvMeasured')
  })
})
