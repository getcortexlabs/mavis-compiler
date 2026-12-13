import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { hasSwift } from '../../../test/support/swift.js'
import { compile } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))

const models = `interface Place { city: string }
interface Chore { title: string; rank: number; done: boolean; place: Place }
`

const logic = `function list(values: number[]): string {
  let text = '['
  for (const [at, value] of values.entries()) text += \`\${at > 0 ? ',' : ''}\${value}\`
  return text + ']'
}
function sample(): string {
  const chores: Chore[] = [
    { title: 'b', rank: 2, done: false, place: { city: 'Rio' } },
    { title: 'a', rank: 1, done: true, place: { city: 'Lima' } },
    { title: 'c', rank: 2, done: true, place: { city: 'Oslo' } },
  ]
  const names = ['Zoe', 'ana', 'éclair', 'é', '😀', '～', 'Bo']
  const sizes = [3, 1.5, -2, 8]
  const counts = [4, 1, 3]
  const nothing = Number('x')
  let text = ''
  for (const chore of chores) {
    const { title, done: finished, place: { city } } = chore
    text += \`\${title}\${finished ? '+' : '-'}\${city} \`
  }
  for (const [at, size] of sizes.entries()) text += \`\${at}:\${size} \`
  const none: Chore = { title: 'none', rank: 0, done: false, place: { city: '' } }
  const found = chores.find((chore) => chore.rank > 1) ?? none
  const last = chores.findLast((chore, at) => chore.done && at < 2) ?? found
  text += \`\${found.title} \${last.title} \`
  text += \`\${sizes.find((size) => size > 100) ?? -1} \${sizes.findLast((size, at) => at > 0 && size > 0) ?? 0} \`
  text += \`\${counts.find((count) => count > 1) ?? 0} \${counts.findLast((count, at) => at < 2) ?? 7} \`
  text += \`\${list(sizes.slice(1))} \${list(sizes.slice(-2))} \${list(sizes.slice(1.7, -0.5))} \`
  text += \`\${sizes.slice(5).length} \${list(sizes.slice(nothing, 2))} \${list(sizes.slice(-9, 9))} \`
  text += \`\${list(counts.slice(1, 2))} \${list(counts.slice())} \`
  text += \`\${'a,b,,c'.split(',').length} \${''.split(',').length} \${'aaa'.split('aa').length} \`
  for (const part of 'one, two,three'.split(', ')) text += \`<\${part}>\`
  text += \` \${Math.max(1, 2.5, -3)} \${Math.min(4, 2, 9)} \${Math.max(2, 7)} \${Math.min(counts[0] ?? 0, 2, 5)} \`
  const zero = (sizes[1] ?? 0) - 1.5
  text += \`\${1 / Math.max(-zero, zero)} \${1 / Math.min(zero, -zero)} \${Math.max(1, nothing)} \${Math.min(nothing, 1)} \`
  for (const name of names.toSorted()) text += \`\${name.length}\`
  const kept = [...sizes]
  kept.sort((a, b) => b - a)
  text += \` \${list(kept)} \`
  const words = ['b', 'a', 'c', 'a']
  words.sort()
  for (const word of words) text += word
  const picked: string[] = []
  for (const chore of chores) if (chore.done) picked.push(chore.title)
  for (const chore of chores.toSorted((a, b) => a.rank - b.rank)) text += chore.title
  text += \` \${picked.length} \${list(counts.toSorted((a, b) => a - b))} \${list(counts.toSorted((a, b) => nothing))}\`
  return text
}
`

const changes = `const queue = ref<Chore[]>([])
const archived = ref<string[]>([])
const shown = ref('')
const top = computed(() => (queue.value.findLast((chore) => chore.done) ?? { title: '', rank: 0, done: false, place: { city: '' } }).title)
function run() {
  for (const chore of queue.value) {
    if (chore.done) archived.value.push(chore.title)
  }
  queue.value.sort((a, b) => b.rank - a.rank)
  shown.value = sample()
}
`

const sources = {
  'Chores.vue': `<script setup lang="ts">
import { computed, ref } from 'vue'
${models}${logic}${changes}</script>
<template>
  <Stack>
    <Text :text="shown" />
    <Text :text="top" />
    <Button text="Run" @click="run()" />
  </Stack>
</template>`,
  'Chores.tsx': `import { Text } from '@rafaelaugusto/mavis-compiler-react/ui'
${models}export default function Chores() {
${logic}  return <Text>{sample()}</Text>
}`,
}

function expected(): string {
  const { outputText } = ts.transpileModule(`${models}${logic}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2023 },
  })
  return new Function(`${outputText}\nreturn sample()`)()
}

for (const [filename, source] of Object.entries(sources)) {
  it(
    `goes over, finds, slices, splits, sorts and takes extremes as JavaScript does in ${filename}`,
    { timeout: 120_000 },
    () => {
      const dir = mkdtempSync(join(root, '.mavis-arrays-'))
      try {
        const entry = join(dir, filename)
        writeFileSync(entry, source)
        for (const target of ['swiftui', 'compose'] as const) {
          const generated = compile({ root, files: [entry], platform: 'desktop', target })
          expect(generated.diagnostics).toEqual([])
          const file = (name: string) =>
            generated.files.find((generated) => generated.path.endsWith(name))?.contents ?? ''
          const contents = file(target === 'swiftui' ? 'Chores.swift' : 'Chores.kt')
          if (target === 'compose') {
            expect(contents).toContain('.mvSorted {')
            expect(contents).toContain('.withIndex()')
            expect(file('util/Collections.kt')).toContain('internal fun <T> List<T>.mvSlice(')
            continue
          }
          expect(contents).toContain('.mvSorted(after:')
          expect(contents).toContain('.enumerated()')
          if (!hasSwift) continue
          const main = join(dir, 'main.swift')
          const support = generated.files.filter(({ path }) => path.startsWith('Support/'))
          writeFileSync(
            main,
            [...support.map((helper) => helper.contents), contents].join('\n') +
              '\nextension Chores { func probe() -> String { sample() } }\nprint(Chores().probe())\n',
          )
          const run = spawnSync('xcrun', ['--sdk', 'macosx', 'swift', main], {
            encoding: 'utf8',
            timeout: 60_000,
          })
          expect(run.status, run.stderr).toBe(0)
          expect(run.stdout.trimEnd()).toBe(expected())
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}

it('slices a string in Compose, and refuses it in SwiftUI, which cannot hold half a character', () => {
  const dir = mkdtempSync(join(root, '.mavis-arrays-'))
  try {
    const entry = join(dir, 'Initials.vue')
    writeFileSync(
      entry,
      `<script setup lang="ts">
import { ref } from 'vue'
const name = ref('Ana')
</script>
<template>
  <Text :text="name.slice(0, 1)" />
</template>`,
    )
    const swift = compile({ root, files: [entry], platform: 'desktop', target: 'swiftui' })
    expect(swift.files).toEqual([])
    expect(swift.diagnostics.map(({ code, message }) => `${code}: ${message}`)).toEqual([
      'unsupported-slice: slice on a string can cut a character that takes two UTF-16 code units in half, which a Swift string cannot hold: slice the text of toISOString() or toFixed() where it is written, as date.toISOString().slice(0, 10)',
    ])
    const kotlin = compile({ root, files: [entry], platform: 'desktop', target: 'compose' })
    expect(kotlin.diagnostics).toEqual([])
    const view = kotlin.files.find((file) => file.path.endsWith('Initials.kt'))!.contents
    expect(view).toContain('name.mvSlice(0L.toDouble(), 1L.toDouble())')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
