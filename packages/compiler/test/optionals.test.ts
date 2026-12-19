import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-optionals-'))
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
    app: { name: 'Shelf', identifier: 'com.example.shelf' },
  })
}

const file = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const model = `export interface Item {
  id: string
  name: string
  note?: string
  done: boolean | null
}
`

const sources: Record<string, string> = {
  'Shelf.vue': `<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Item } from './item'

const props = defineProps<{ title?: string }>()
const items = ref<Item[]>([{ id: 'a', name: 'Milk', done: null }])
const selected = ref<Item | null>(null)
const query = ref<string | null>(null)
const found = computed(() => items.value.find((item) => item.name === query.value))
const label = computed(() => selected.value?.name ?? 'None')
const heading = computed(() => props.title ?? 'Items')

function choose(id: string) {
  selected.value = items.value.find((item) => item.id === id) ?? null
  query.value = selected.value ? selected.value.name : null
}

function noteOf(item: Item): string {
  if (item.note !== undefined) return item.note
  return ''
}

function finished(): boolean {
  if (!selected.value) return false
  return selected.value.done === true
}

function lookup(name: string) {
  if (name.length > 0) return items.value.find((item) => item.name === name)
}

function clear() {
  if (selected.value != null && finished()) selected.value = null
  const first = lookup('Milk')
  if (first) choose(first.id)
}
</script>

<template>
  <Column>
    <Text :text="heading" />
    <Text :text="label" />
    <Text v-if="selected" :text="noteOf(selected)" />
    <Text v-else-if="found" :text="found.note ?? ''" />
    <Button text="Clear" @click="clear" />
  </Column>
</template>
`,
  'Shelf.tsx': `import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Item } from './item'

export default function Shelf({ title }: { title?: string }) {
  const [items] = useState<Item[]>([{ id: 'a', name: 'Milk', done: null }])
  const [selected, setSelected] = useState<Item | null>(null)
  const label = selected?.name ?? 'None'
  function choose(id: string) {
    setSelected(items.find((item) => item.id === id) ?? null)
  }
  function noteOf(item: Item): string {
    return item.note ?? ''
  }
  return (
    <Column>
      <Text>{title ?? 'Items'}</Text>
      <Text>{label}</Text>
      {selected && <Text>{noteOf(selected)}</Text>}
      <Button onClick={() => choose('a')}>Choose</Button>
      <Button onClick={() => setSelected(null)}>Clear</Button>
    </Column>
  )
}
`,
}

describe.each(Object.entries(sources))('values that may be missing, from %s', (entry, source) => {
  const files = { [entry]: source, 'item.ts': model }

  it('writes them as optionals in Swift', { timeout: 120_000 }, () => {
    const result = build(project(files), entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Sources/Models/Item.swift')).toContain('let note: String?')
    const view = file(result, 'Sources/Views/Shelf.swift')
    expect(view).toContain('var title: String? = nil')
    expect(view).toContain('Item?')
    expect(view).toContain('?? "None"')
  })

  it('writes them as nullable types in Kotlin', { timeout: 120_000 }, () => {
    const result = build(project(files), entry, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = result.files.map(({ contents }) => contents).join('\n')
    expect(kotlin).toContain('val note: String?')
    expect(kotlin).toContain('title: String? = null')
    expect(kotlin).toContain('?: "None"')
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

describe('what is refused about values that may be missing', () => {
  const refusals = (script: string, template = '<Column />') => {
    const dir = project({
      'Odd.vue': `<script setup lang="ts">
import { ref } from 'vue'
${script}
</script>

<template>
  ${template}
</template>
`,
    })
    return build(dir, 'Odd.vue', 'swiftui').diagnostics.map(({ message }) => message)
  }

  it('leaves TypeScript to say where a value may be missing', () => {
    expect(
      refusals(`interface Item { name: string }
const item = ref<Item | null>(null)
function read() {
  return item.value.name
}`),
    ).toEqual(["TS18047: 'item.value' is possibly 'null'."])
  })

  it('accepts optional text conditions with JavaScript truthiness', () => {
    expect(
      refusals(`const name = ref<string | null>(null)
function check() {
  if (name.value) name.value = ''
}`),
    ).toEqual([])
  })

  it('tells null from undefined only where a value may be one of them', () => {
    expect(
      refusals(`const name = ref<string | null | undefined>(null)
function check() {
  if (name.value === null) name.value = ''
}`),
    ).toEqual([
      'This may be null or undefined, which === tells apart: compare with == null, which takes both',
    ])
  })

  it('shows a value that may be missing only with a text for when it is', () => {
    expect(refusals(`const name = ref<string | null>(null)`, `<Text :text="name" />`)).toEqual([
      "A value that may be missing is shown with ?? and the text for when it is, as in name ?? ''",
    ])
  })
})
