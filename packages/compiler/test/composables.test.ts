import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-composables-'))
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
  'useCounter.ts': `import { computed, ref, watch } from 'vue'

export function useCounter(start: number, step = 1) {
  const count = ref(start)
  const changes = ref(0)
  const double = computed(() => count.value * 2)

  function increment() {
    count.value += step
  }

  function reset() {
    count.value = start
  }

  watch(count, () => {
    changes.value++
  })

  return { count, double, changes, increment, reset }
}
`,
  'useToggle.ts': `import { ref } from 'vue'
import { useCounter } from './useCounter'

export function useToggle() {
  const on = ref(false)
  const { count: flips, increment } = useCounter(0)

  function toggle() {
    on.value = !on.value
    increment()
  }

  return { on, flips, toggle }
}
`,
  'App.vue': `<script setup lang="ts">
import { computed } from 'vue'
import { useCounter } from './useCounter'
import { useToggle } from './useToggle'

const { count, double, increment, reset } = useCounter(10)
const { count: laps, increment: lap } = useCounter(0, 5)
const { on, flips, toggle } = useToggle()
const summary = computed(() => count.value + laps.value + flips.value)

function both() {
  increment()
  lap()
}
</script>

<template>
  <Column>
    <Text :text="'Count ' + count + ', double ' + double + ', laps ' + laps" />
    <Text :text="(on ? 'On' : 'Off') + ' after ' + flips + ', ' + summary" />
    <Button text="Add" @click="increment" />
    <Button text="Both" @click="both" />
    <Button text="Toggle" @click="toggle" />
    <Button text="Reset" @click="reset" />
  </Column>
</template>
`,
}

const react: Record<string, string> = {
  'useCounter.ts': `import { useEffect, useMemo, useState } from 'react'

export function useCounter(start: number, step = 1) {
  const [count, setCount] = useState(start)
  const [changes, setChanges] = useState(0)
  const double = useMemo(() => count * 2, [count])

  useEffect(() => {
    setChanges(changes + 1)
  }, [count])

  function increment() {
    setCount(count + step)
  }

  return { count, double, changes, increment }
}
`,
  'useToggle.ts': `import { useState } from 'react'

export function useToggle(initial: boolean) {
  const [on, setOn] = useState(initial)

  function toggle() {
    setOn(!on)
  }

  return [on, toggle] as const
}
`,
  'App.tsx': `import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCounter } from './useCounter'
import { useToggle } from './useToggle'

export default function App() {
  const { count, double, increment } = useCounter(10)
  const { count: laps, increment: lap } = useCounter(0, 5)
  const [on, toggle] = useToggle(true)
  return (
    <Column>
      <Text>{'Count ' + count + ', double ' + double + ', laps ' + laps + (on ? ' on' : ' off')}</Text>
      <Button onClick={increment}>Add</Button>
      <Button onClick={lap}>Lap</Button>
      <Button onClick={toggle}>Toggle</Button>
    </Column>
  )
}
`,
}

describe('composables', () => {
  it('expands each call into state of the component', () => {
    const result = build(vue, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('@State private var count: Int = 10')
    expect(swift).toContain('@State private var laps: Int = 0')
    expect(swift).toContain('@State private var counterChanges')
    expect(swift).toContain('@State private var counterChanges2')
    expect(swift).toContain('@State private var on: Bool = false')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(vue)
    expect(typecheck(swiftSources(dir, build(vue, 'App.vue', 'swiftui', dir))).stderr).toBe('')
  })

  it('writes them in Kotlin', () => {
    const result = build(vue, 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('var laps: Long by mutableStateOf(0L)')
    expect(kotlin).toContain('this.laps += 5L')
  })
})

describe('refusals', () => {
  it('asks for what a composable or a hook gives to be destructured', () => {
    const vueResult = build(
      {
        ...vue,
        'App.vue': `<script setup lang="ts">
import { useCounter } from './useCounter'
const counter = useCounter(1)
</script>

<template>
  <Column />
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(vueResult.diagnostics.map(({ message }) => message)).toContain(
      'Destructure what a composable gives by name, as in const { count, increment } = useCounter()',
    )
    const reactResult = build(
      {
        ...react,
        'App.tsx': `import { Column } from '@getcortexlabs/mavis-compiler-react/ui'
import { useToggle } from './useToggle'

export default function App() {
  const toggle = useToggle(false)
  return <Column />
}
`,
      },
      'App.tsx',
      'swiftui',
    )
    expect(reactResult.diagnostics.map(({ message }) => message)).toContain(
      'Destructure what a hook gives, as in const { count, increment } = useCounter() or const [on, toggle] = useToggle()',
    )
  })
})

describe('hooks', () => {
  it('expands each call into state of the component', () => {
    const result = build(react, 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('@State private var count: Int = 10')
    expect(swift).toContain('@State private var laps: Int = 0')
    expect(swift).toContain('@State private var on: Bool = true')
    expect(swift).toContain('laps = render_laps + 5')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(react)
    expect(typecheck(swiftSources(dir, build(react, 'App.tsx', 'swiftui', dir))).stderr).toBe('')
  })
})
