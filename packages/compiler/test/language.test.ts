import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-language-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(files: Record<string, string>, entry: string, target: Target, dir = project(files)) {
  return compile({ root: dir, files: [join(dir, entry)], target })
}

const file = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

const FILES = {
  'model.ts': `export interface Entity {
  id: string
}

export interface Task extends Entity {
  title: string
  done: boolean
}

export interface Page<T> {
  items: T[]
  next?: string
}

export type Result<T> = {
  value: T
  checkedAt: string
}
`,
  'api.ts': `import type { Task } from './model'

export async function loadTasks(): Promise<Task[]> {
  const response = await fetch('https://example.com/tasks', {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error('Could not load the tasks')
  const tasks: Task[] = await response.json()
  return tasks
}

export async function saveTask(task: Task): Promise<Task> {
  return (await (
    await fetch('https://example.com/tasks', { method: 'POST', body: JSON.stringify(task) })
  ).json()) as Task
}

export async function removeTask(id: string) {
  await fetch(\`https://example.com/tasks/\${id}\`, { method: 'DELETE' })
}
`,
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import type { Task } from './model'

const tasks = ref<Task[]>([
  { id: '1', title: 'Write', done: false },
  { id: '2', title: 'Read', done: true },
])
const summary = ref('')

function total(...prices: number[]): number {
  let sum = 0
  for (const price of prices) sum += price
  return sum
}

function toggle(id: string) {
  tasks.value = tasks.value.map((task) => (task.id === id ? { ...task, done: !task.done } : task))
}

function describe() {
  const [first = 'none', ...others] = tasks.value.map((task) => task.title)
  summary.value = \`\${first} and \${others.length} more, \${total(1, 2, 3)} \${total(...[4, 5])}\`
}
</script>

<template>
  <Column>
    <Button v-for="task in tasks" :key="task.id" @click="toggle(task.id)">{{ task.title }}</Button>
    <Button @click="describe">Describe</Button>
    <Text>{{ summary }}</Text>
  </Column>
</template>
`,
  'Then.vue': `<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { loadTasks, removeTask } from './api'
import type { Task } from './model'

const tasks = ref<Task[]>([])
const problem = ref('')
const busy = ref(false)

function refresh() {
  busy.value = true
  loadTasks()
    .then((loaded) => {
      tasks.value = loaded
    })
    .catch((error) => {
      problem.value = error instanceof Error ? error.message : String(error)
    })
    .finally(() => {
      busy.value = false
    })
}

const remove = (id: string) => removeTask(id).then(() => refresh())

onMounted(() => {
  loadTasks().then((loaded) => (tasks.value = loaded))
})
</script>

<template>
  <Column>
    <Button v-for="task in tasks" :key="task.id" @click="remove(task.id)">{{ task.title }}</Button>
    <Button @click="refresh">Refresh</Button>
    <Text>{{ problem }} {{ busy }}</Text>
  </Column>
</template>
`,
  'Paged.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@rafaelaugusto/mavis-compiler/http'
import type { Page, Result, Task } from './model'

const page = ref<Page<Task>>({ items: [] })
const names = ref<Page<string>>({ items: ['a'], next: 'b' })
const count = ref<Result<number>>({ value: 0, checkedAt: '' })

async function load() {
  page.value = await fetchJson<Page<Task>>('https://example.com/tasks')
  count.value = { value: page.value.items.length, checkedAt: 'now' }
}
</script>

<template>
  <Column>
    <Button @click="load">Load</Button>
    <Text v-for="task in page.items" :key="task.id">{{ task.title }}</Text>
    <Text>{{ names.items.length }} {{ count.value }} {{ page.next ?? 'end' }}</Text>
  </Column>
</template>
`,
  'Effect.tsx': `import { useEffect, useState } from 'react'
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { loadTasks, saveTask } from './api'
import type { Task } from './model'

export default function Effect() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [problem, setProblem] = useState('')

  useEffect(() => {
    loadTasks()
      .then((loaded) => setTasks(loaded))
      .catch((error) => setProblem(String(error)))
  }, [])

  function add() {
    saveTask({ id: String(tasks.length + 1), title: 'New', done: false }).then((saved) =>
      setTasks([...tasks, saved]),
    )
  }

  return (
    <Column>
      {tasks.map((task) => (
        <Text key={task.id}>{task.title}</Text>
      ))}
      <Button onClick={add}>Add</Button>
      <Text>{problem}</Text>
    </Column>
  )
}
`,
}

const ENTRIES = ['App.vue', 'Then.vue', 'Paged.vue', 'Effect.tsx'] as const

describe('the language of the app', () => {
  it('extends interfaces, takes the rest, spreads objects and gathers arguments', () => {
    const swift = file(build(FILES, 'App.vue', 'swiftui'), 'Views/App.swift')
    expect(swift).toContain('private func total(_ prices: [Int]) -> Int')
    expect(swift).toContain('Task(title: task.title, done: !task.done, id: task.id)')
    expect(swift).toContain('let others = firstAndOthersParts.mvSlice(Double(1))')
    expect(swift).toContain('\\(total([1, 2, 3])) \\(total([4, 5]))')
  })

  it('waits for then, catch and finally where they close a function', () => {
    const result = build(FILES, 'Then.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    const swift = file(result, 'Views/Then.swift')
    expect(swift).toContain('let loaded = try await loadTasks()')
    expect(swift).toMatch(/defer \{\s+busy = false\s+\}/)
    expect(swift).toContain('} catch let __mvError {')
    expect(swift).toContain('try await removeTask(id)')
    const kotlin = file(build(FILES, 'Effect.tsx', 'compose'), 'ui/Effect.kt')
    expect(kotlin).toContain('val loaded: List<Task> = this@EffectState.loadTasks()')
    expect(kotlin).toContain('val saved: Task = this@EffectState.saveTask(')
  })

  it('sends a request written with fetch as fetchJson does', () => {
    const swift = file(build(FILES, 'Then.vue', 'swiftui'), 'Views/Then.swift')
    expect(swift).toContain(
      'let tasks = try await MvFetch.json([Task].self, method: "GET", url: "https://example.com/tasks"',
    )
    expect(swift).not.toContain('!true')
    expect(swift).toContain('try await MvFetch.send(method: "DELETE"')
    const kotlin = file(build(FILES, 'Effect.tsx', 'compose'), 'ui/Effect.kt')
    expect(kotlin).toContain(
      'mvFetch("POST", "https://example.com/tasks", null, Task.__mvCodec.encode(task, true).toString())',
    )
  })

  it('makes a model of a generic type for each set of types it is given', () => {
    const result = build(FILES, 'Paged.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    expect(file(result, 'Models/PageOfTask.swift')).toContain(
      'final class PageOfTask: Swift.Codable',
    )
    expect(file(result, 'Models/PageOfString.swift')).toContain('final class PageOfString')
    expect(file(result, 'Models/ResultOfNumber.swift')).toContain('final class ResultOfNumber')
    expect(file(result, 'Views/Paged.swift')).toContain('MvFetch.json(PageOfTask.self')
  })

  it.each(ENTRIES)('compiles %s to Compose', (entry) => {
    expect(messages(build(FILES, entry, 'compose'))).toEqual([])
  })

  it('says where then, fetch and generics cannot be read', () => {
    const result = build(
      {
        ...FILES,
        'Wrong.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { loadTasks } from './api'
import type { Task } from './model'

interface Boxed<T> {
  value: T
}

const tasks = ref<Task[]>([])
const kept = ref<Boxed<string> | null>(null)

function early() {
  loadTasks().then((loaded) => (tasks.value = loaded))
  tasks.value = []
}

async function untyped() {
  const response = await fetch('https://example.com/tasks')
  const answer = await response.json()
  tasks.value = answer
}
</script>

<template>
  <Column>
    <Button @click="early">Early</Button>
    <Button @click="untyped">Untyped</Button>
    <Text>{{ kept?.value ?? '' }}</Text>
  </Column>
</template>
`,
      },
      'Wrong.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual(
      expect.arrayContaining([
        'A generic type is declared in a .ts file that components import, for now',
        'then, catch and finally close the function they are in: await what finishes later',
        'Say what the answer holds, as in const answer: Task[] = await response.json()',
      ]),
    )
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 240_000 }, () => {
    for (const entry of ['App.vue', 'Then.vue', 'Paged.vue', 'Effect.tsx']) {
      const dir = project(FILES)
      const result = compile({ root: dir, files: [join(dir, entry)], target: 'swiftui' })
      expect(messages(result)).toEqual([])
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift'))
        .map(({ path, contents }) => {
          const written = join(dir, 'out', path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths, 'mobile').stderr).toBe('')
    }
  })
})
