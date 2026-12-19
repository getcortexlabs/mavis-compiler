import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-shared-'))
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

function build(dir: string, entry: string, target: Target) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Cart', identifier: 'com.example.cart' },
  })
}

const view = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const money = `import type { Line } from './line'

export function price(cents: number): string {
  return 'R$ ' + (cents / 100).toFixed(2)
}

export function subtotal(lines: Line[]): number {
  let sum = 0
  for (const line of lines) sum += lineTotal(line)
  return sum
}

function lineTotal(line: Line): number {
  return line.cents * line.quantity
}

export function isEmpty(lines: Line[]): boolean {
  return lines.length === 0
}
`

const line = `export interface Line {
  name: string
  cents: number
  quantity: number
}
`

const sources: Record<string, string> = {
  'Cart.vue': `<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Line } from './line'
import { isEmpty, price, subtotal } from './money'
import Summary from './Summary.vue'

const lines = ref<Line[]>([{ name: 'Tea', cents: 450, quantity: 2 }])
const total = computed(() => price(subtotal(lines.value)))

function add() {
  lines.value.push({ name: 'Cake', cents: 900, quantity: 1 })
}
</script>

<template>
  <Column>
    <Text v-if="isEmpty(lines)" text="Nothing yet" />
    <Text :text="total" />
    <Summary :lines="lines" />
    <Button text="Add" @click="add" />
  </Column>
</template>
`,
  'Summary.vue': `<script setup lang="ts">
import type { Line } from './line'
import { price, subtotal } from './money'

defineProps<{ lines: Line[] }>()
</script>

<template>
  <Text :text="'Total: ' + price(subtotal(lines))" />
</template>
`,
  'Cart.tsx': `import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Line } from './line'
import { isEmpty, price, subtotal } from './money'

export default function Cart() {
  const [lines, setLines] = useState<Line[]>([{ name: 'Tea', cents: 450, quantity: 2 }])
  function add() {
    setLines([...lines, { name: 'Cake', cents: 900, quantity: 1 }])
  }
  return (
    <Column>
      {isEmpty(lines) && <Text>Nothing yet</Text>}
      <Text>{price(subtotal(lines))}</Text>
      <Button onClick={add}>Add</Button>
    </Column>
  )
}
`,
}

describe.each(['Cart.vue', 'Cart.tsx'])('functions of a .ts file, called from %s', (entry) => {
  const files = { ...sources, 'money.ts': money, 'line.ts': line }

  it('gives each component the functions it calls, and those they call', () => {
    const result = build(project(files), entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const cart = view(result, 'Cart.swift')
    expect(cart).toContain('private func price(_ cents: Int) -> String')
    expect(cart).toContain('private func subtotal(_ lines: [Line]) -> Int')
    expect(cart).toContain('private func lineTotal(_ line: Line) -> Int')
    expect(cart).toContain('private func isEmpty(_ lines: [Line]) -> Bool')
  })

  it('writes them in Kotlin too', () => {
    const result = build(project(files), entry, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = result.files.map(({ contents }) => contents).join('\n')
    expect(kotlin).toContain('fun subtotal(lines: List<Line>): Long')
    expect(kotlin).toContain('fun lineTotal(line: Line): Long')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, entry, 'swiftui')
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })
})

describe('what is refused about functions of a .ts file', () => {
  it('says where a function that a component calls is refused, and refuses the call', () => {
    const result = build(
      project({
        'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { label } from './text'

const count = ref(0)
</script>

<template>
  <Text :text="label(count)" />
</template>
`,
        'text.ts': `export function label(count: number): string {
  const parts = new Map<string, number>()
  return String(count)
}
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ code, span }) => `${span.file} ${code}`)).toEqual([
      'App.vue refused-function',
      'text.ts unsupported-type',
    ])
  })

  it('refuses a function named like one of the component', () => {
    const result = build(
      project({
        'App.vue': `<script setup lang="ts">
import { label as shared } from './text'

function label(): string {
  return shared(1)
}
</script>

<template>
  <Text :text="label()" />
</template>
`,
        'text.ts': `export function label(count: number): string {
  return String(count)
}
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'label is a function of this component and of a .ts file it imports: rename one',
    ])
  })
})
