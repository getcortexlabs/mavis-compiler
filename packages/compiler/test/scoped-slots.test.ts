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
  const dir = mkdtempSync(join(root, '.mavis-scoped-'))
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
  'task.ts': `export interface Task {
  id: string
  title: string
  done: boolean
}
`,
  'TaskList.vue': `<script setup lang="ts">
import type { Task } from './task'

defineProps<{ tasks: Task[] }>()
</script>

<template>
  <Column>
    <slot name="header" />
    <template v-for="(task, index) in tasks" :key="task.id">
      <slot name="row" :task="task" :position="index">
        <Text>{{ task.title }}</Text>
      </slot>
    </template>
  </Column>
</template>
`,
  'Chips.vue': `<script setup lang="ts">
defineProps<{ labels: string[] }>()
</script>

<template>
  <Row>
    <template v-for="label in labels" :key="label">
      <slot :label="label" :selected="label === (labels[0] ?? '')" />
    </template>
  </Row>
</template>
`,
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import Chips from './Chips.vue'
import TaskList from './TaskList.vue'
import type { Task } from './task'

const tasks = ref<Task[]>([
  { id: '1', title: 'Write', done: false },
  { id: '2', title: 'Read', done: true },
])
const picked = ref('')

function toggle(id: string) {
  for (const task of tasks.value) if (task.id === id) task.done = !task.done
}
</script>

<template>
  <Column>
    <TaskList :tasks="tasks">
      <template #header>
        <Text>Tasks</Text>
      </template>
      <template #row="{ task: item, position }">
        <Row>
          <Text>{{ position + 1 }}. {{ item.title }}</Text>
          <Button @click="toggle(item.id)">{{ item.done ? 'Undo' : 'Done' }}</Button>
        </Row>
      </template>
    </TaskList>
    <TaskList :tasks="tasks" />
    <Chips :labels="['Home', 'Work']" v-slot="{ label, selected }">
      <Button @click="picked = label">{{ selected ? '★ ' + label : label }}</Button>
    </Chips>
    <Chips :labels="['Empty']" />
    <Text>{{ picked }}</Text>
  </Column>
</template>
`,
}

describe('scoped slots', () => {
  it('hand their values to what they are given, in SwiftUI', { timeout: 60_000 }, () => {
    const result = build(FILES, 'App.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    const list = file(result, 'Views/TaskList.swift')
    expect(list).toContain('let row: ((Task, Int) -> Row)?')
    expect(list).toContain('@ViewBuilder row: @escaping (Task, Int) -> Row')
    expect(list).toContain('row(task, index)')
    const chips = file(result, 'Views/Chips.swift')
    expect(chips).toContain('let content: (String, Bool) -> Content')
    expect(chips).toContain('content(label, label == (labels.mvAt(Double(0)) ?? ""))')
    expect(chips).toContain('self.content = { _, _ in EmptyView() }')
    const app = file(result, 'Views/App.swift')
    expect(app).toContain('row: { item, position in')
    expect(app).toContain('Text(verbatim: "\\(position + 1). \\(item.title)")')
    expect(app).toMatch(/Chips\(labels: \["Home", "Work"\]\) \{ label, selected in/)
  })

  it('hand their values to what they are given, in Compose', { timeout: 60_000 }, () => {
    const result = build(FILES, 'App.vue', 'compose')
    expect(messages(result)).toEqual([])
    const list = file(result, 'ui/TaskList.kt')
    expect(list).toContain('row: (@Composable (Task, Long) -> Unit)? = null')
    expect(list).toContain('row(task, index)')
    const chips = file(result, 'ui/Chips.kt')
    expect(chips).toMatch(
      /content: @Composable (RowScope\.)?\(String, Boolean\) -> Unit = \{ _, _ -> \}/,
    )
    const app = file(result, 'ui/App.kt')
    expect(app).toContain('row = { item, position ->')
    expect(app).toContain(') { label, selected ->')
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 180_000 }, () => {
    for (const platform of ['mobile', 'desktop'] as const) {
      const dir = project(FILES)
      const result = compile({
        root: dir,
        files: [join(dir, 'App.vue')],
        target: 'swiftui',
        platform,
      })
      expect(messages(result)).toEqual([])
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift'))
        .map(({ path, contents }) => {
          const written = join(dir, 'out', path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths, platform).stderr).toBe('')
    }
  })
})
