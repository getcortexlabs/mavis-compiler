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
  const dir = mkdtempSync(join(root, '.mavis-axios-'))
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
  'model.ts': `export interface Task {
  id: string
  title: string
  done: boolean
}

export interface Draft {
  title: string
  done: boolean
}
`,
  'api.ts': `import axios from 'axios'

export const api = axios.create({
  baseURL: 'https://api.example.com/v1/',
  headers: { 'X-Client': 'tasks' },
})
`,
  'Tasks.vue': `<script setup lang="ts">
import axios from 'axios'
import { ref } from 'vue'
import { api } from './api'
import type { Draft, Task } from './model'

const tasks = ref<Task[]>([])
const query = ref('')
const page = ref(1)
const opened = ref<Task | null>(null)
const failure = ref('')

async function search() {
  try {
    const { data } = await axios.get<Task[]>('https://search.example.com/tasks', {
      params: { q: query.value, page: page.value },
    })
    tasks.value = data
  } catch (error) {
    failure.value = String(error)
  }
}

async function open(id: string) {
  const response = await api.get<Task>(\`/tasks/\${id}\`)
  opened.value = response.data
}

async function add(title: string) {
  const draft: Draft = { title, done: false }
  const { data: task } = await api.post<Task>('tasks', draft)
  tasks.value.push(task)
}

async function rename(task: Task, title: string) {
  const renamed: Task = { ...task, title }
  opened.value = (await api.put<Task>('/tasks/' + task.id, renamed)).data
}

async function finish(task: Task) {
  const done: Draft = { title: task.title, done: true }
  await api.patch('/tasks/' + task.id, done, { headers: { 'X-Reason': 'done' } })
}

async function remove(task: Task) {
  await api.delete('/tasks/' + task.id)
}
</script>

<template>
  <Column>
    <Input v-model="query" placeholder="Search" />
    <Button @click="search">Search</Button>
    <Button @click="add('Tea')">Add</Button>
    <Text>{{ failure }}</Text>
    <Column v-for="task in tasks" :key="task.id">
      <Button @click="open(task.id)">{{ task.title }}</Button>
      <Button @click="rename(task, 'Renamed')">Rename</Button>
      <Button @click="finish(task)">Finish</Button>
      <Button @click="remove(task)">Remove</Button>
    </Column>
    <Text>{{ opened?.title ?? '' }}</Text>
  </Column>
</template>
`,
  'Tasks.tsx': `import axios from 'axios'
import { useState } from 'react'
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { Task } from './model'

export default function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([])

  async function load() {
    const { data } = await axios.get<Task[]>('https://api.example.com/v1/tasks', {
      params: { done: false },
    })
    setTasks(data)
  }

  return (
    <Column>
      <Button onClick={load}>Load</Button>
      {tasks.map((task) => (
        <Text key={task.id}>{task.title}</Text>
      ))}
    </Column>
  )
}
`,
}

describe('axios', () => {
  it('sends what get, post, put, patch and delete send, in SwiftUI', { timeout: 60_000 }, () => {
    const result = build(FILES, 'Tasks.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    const view = file(result, 'Views/Tasks.swift')
    expect(view).toContain(
      'MvFetch.json([Task].self, method: "GET", url: "https://search.example.com/tasks?q=\\(query.uriComponent)&page=\\("\\(page)".uriComponent)"',
    )
    expect(view).toContain(
      'method: "GET", url: "https://api.example.com/v1/tasks/\\(id)", query: nil, body: nil, headers: MvMap<String>([("X-Client", "tasks")]).entries',
    )
    expect(view).toContain('method: "POST", url: "https://api.example.com/v1/tasks"')
    expect(view).toMatch(
      /method: "PUT", url: "https:\/\/api\.example\.com\/v1\/tasks\/\\\(task\.id\)"/,
    )
    expect(view).toContain(
      'headers: MvMap<String>().with("X-Client", "tasks").merging(MvMap<String>([("X-Reason", "done")])).entries',
    )
    expect(view).toContain('method: "DELETE", url: "https://api.example.com/v1/tasks/\\(task.id)"')
    expect(view).toContain('var uriComponent: String {')
  })

  it('sends what get, post, put, patch and delete send, in Compose', { timeout: 60_000 }, () => {
    const result = build(FILES, 'Tasks.vue', 'compose')
    expect(messages(result)).toEqual([])
    const view = file(result, 'ui/Tasks.kt')
    expect(view).toContain(
      '"https://search.example.com/tasks?q=" + mvUriComponent(this@TasksState.query) + "&page=" + mvUriComponent((this@TasksState.page.toString()))',
    )
    expect(view).toContain('"PUT"')
    expect(view).toContain('"DELETE"')
    expect(file(result, 'util/Numbers.kt')).toContain('internal fun mvUriComponent(text: String)')
  })

  it.each(['swiftui', 'compose'] as const)('reads data in React for %s', (target) => {
    const result = build(FILES, 'Tasks.tsx', target)
    expect(messages(result)).toEqual([])
    expect(result.files.map(({ contents }) => contents).join('\n')).toContain(
      'https://api.example.com/v1/tasks?done=',
    )
  })

  it('says what of axios is not read yet', () => {
    const result = build(
      {
        ...FILES,
        'Wrong.vue': `<script setup lang="ts">
import axios from 'axios'
import { ref } from 'vue'
import type { Task } from './model'

const tasks = ref<Task[]>([])
const status = ref(0)

async function untyped() {
  const response = await axios.get('https://api.example.com/tasks')
  tasks.value = response.data
}

async function counted() {
  const response = await axios.get<Task[]>('https://api.example.com/tasks')
  status.value = response.status
}

async function slow() {
  await axios.get<Task[]>('https://api.example.com/tasks', { timeout: 500 })
}

async function generic() {
  await axios.request<Task[]>({ url: 'https://api.example.com/tasks' })
}
</script>

<template>
  <Column>
    <Button @click="untyped">Untyped</Button>
    <Button @click="counted">Counted</Button>
    <Button @click="slow">Slow</Button>
    <Button @click="generic">Generic</Button>
  </Column>
</template>
`,
      },
      'Wrong.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([
      'Say what axios answers, as in axios.get<Task[]>(url)',
      'response is not a state, a computed value or a local, so it cannot be read here',
      'An answer of axios is read as its data, for now',
      'The config of axios takes params and headers, for now',
      'axios is called with get, post, put, patch or delete, for now',
    ])
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 180_000 }, () => {
    const dir = project(FILES)
    const result = build(FILES, 'Tasks.vue', 'swiftui', dir)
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
  })
})
