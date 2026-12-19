import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-transitions-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(files: Record<string, string>, entry: string, target: Target, dir = project(files)) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Counters', identifier: 'com.example.counters' },
  })
}

function file(result: ReturnType<typeof build>, end: string): string {
  return result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''
}

function swiftSources(dir: string, result: ReturnType<typeof build>): string[] {
  return result.files
    .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
    .map(({ path, contents }) => {
      const written = join(dir, 'out', path)
      mkdirSync(dirname(written), { recursive: true })
      writeFileSync(written, contents)
      return written
    })
}

const vue: Record<string, string> = {
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const step = ref(0)
const note = ref<string | null>(null)
</script>

<template>
  <Column>
    <Button text="Toggle" @click="open = !open" />
    <Transition name="slide">
      <Text v-if="open" text="Details" />
    </Transition>
    <Transition name="scale">
      <Text v-if="step === 0" text="First" />
      <Text v-else-if="step === 1" text="Second" />
      <Column v-else>
        <Text text="Last" />
        <Text text="Done" />
      </Column>
    </Transition>
    <Transition>
      <Text v-if="note !== null" :text="note" />
    </Transition>
  </Column>
</template>
`,
}

const react: Record<string, string> = {
  'App.tsx': `import { useState } from 'react'
import { Button, Column, Text, Transition } from '@getcortexlabs/mavis-compiler-react/ui'

export default function App() {
  const [open, setOpen] = useState(false)
  return (
    <Column>
      <Button onClick={() => setOpen(!open)}>Toggle</Button>
      <Transition name="fade">{open ? <Text>Open</Text> : <Text>Closed</Text>}</Transition>
    </Column>
  )
}
`,
}

describe('transitions', () => {
  it('animate a condition in SwiftUI', () => {
    const result = build(vue, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('.transition(.slide.combined(with: .opacity))')
    expect(swift).toContain('.animation(.default, value: `open`)')
    expect(swift).toContain('.animation(.default, value: [step == 0, step == 1])')
    expect(swift).toContain('.transition(.opacity)')
  })

  it('animate a condition in Compose', () => {
    const result = build(vue, 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('import androidx.compose.animation.*')
    expect(kotlin).toContain(
      'AnimatedVisibility(visible = __mvState.open, enter = slideInHorizontally { -it } + fadeIn() + expandVertically(), exit = slideOutHorizontally { it } + fadeOut() + shrinkVertically()) {',
    )
    expect(kotlin).toContain(
      'transitionSpec = { (scaleIn() + fadeIn()) togetherWith (scaleOut() + fadeOut()) },',
    )
    expect(kotlin).toContain('if ((__mvState.note != null)) {')
  })

  it('animate a condition of React', () => {
    const result = build(react, 'App.tsx', 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'ui/App.kt')).toContain('AnimatedContent(')
  })

  it('refuses a transition around anything but one condition', () => {
    const result = build(
      {
        'App.vue': `<template>
  <Transition name="spin">
    <Text text="Always" />
  </Transition>
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message).sort()).toEqual([
      'A <Transition> holds one condition, as a v-if with its v-else, or {open && <Card />}',
      'name must be written as fade or slide or scale',
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 120_000 }, () => {
    for (const [files, entry] of [
      [vue, 'App.vue'],
      [react, 'App.tsx'],
    ] as const) {
      const dir = project(files)
      expect(typecheck(swiftSources(dir, build(files, entry, 'swiftui', dir))).stderr).toBe('')
    }
  })
})
