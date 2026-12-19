import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { compile } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-paths-'))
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

const model = 'export interface Task { title: string; done: boolean }\n'

type Prefix = (depth: number) => string
const relative: Prefix = (depth) => (depth ? '../'.repeat(depth) : './')
const aliased: Prefix = () => '@/'

const vue = (prefix: Prefix) => ({
  'src/shared/task.ts': model,
  'src/features/tasks/TaskRow.vue': `<script setup lang="ts">
import type { Task } from '${prefix(2)}shared/task'
defineProps<{ task: Task }>()
</script>
<template><Text>{{ task.title }}</Text></template>`,
  'src/App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import type { Task } from '${prefix(0)}shared/task'
import TaskRow from '${prefix(0)}features/tasks/TaskRow.vue'
const tasks = ref<Task[]>([{ title: 'Write', done: false }])
</script>
<template><Column><TaskRow v-for="task in tasks" :key="task.title" :task="task" /></Column></template>`,
})

const react = (prefix: Prefix) => ({
  'src/shared/task.ts': model,
  'src/styles/row.css': '.row {\n  padding: 4;\n}\n',
  'src/features/tasks/TaskRow.tsx': `import { Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Task } from '${prefix(2)}shared/task'
import '${prefix(2)}styles/row.css'
export default function TaskRow({ task }: { task: Task }) {
  return <Column className="row"><Text>{task.title}</Text></Column>
}`,
  'src/App.tsx': `import { useState } from 'react'
import { Column } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Task } from '${prefix(0)}shared/task'
import TaskRow from '${prefix(0)}features/tasks/TaskRow'
export default function App() {
  const [tasks] = useState<Task[]>([{ title: 'Write', done: false }])
  return <Column>{tasks.map((task) => <TaskRow key={task.title} task={task} />)}</Column>
}`,
})

function build(dir: string, entry: string) {
  return (['swiftui', 'compose'] as const).map((target) =>
    compile({
      root: dir,
      files: [join(dir, entry)],
      target,
      app: { name: 'Tasks', identifier: 'com.example.tasks' },
    }),
  )
}

describe.each([
  ['Vue', vue, 'src/App.vue'],
  ['React', react, 'src/App.tsx'],
] as const)('imports through the aliases of tsconfig.json in %s', (_, sources, entry) => {
  it('compiles as the same project written with relative imports', { timeout: 60_000 }, () => {
    const withAliases = project({
      'tsconfig.base.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
      'tsconfig.json': JSON.stringify({ extends: './tsconfig.base.json', include: ['src'] }),
      ...sources(aliased),
    })
    const withRelatives = project(sources(relative))
    const [swift, kotlin] = build(withAliases, entry)
    const [relativeSwift, relativeKotlin] = build(withRelatives, entry)
    expect(swift!.diagnostics).toEqual([])
    expect(kotlin!.diagnostics).toEqual([])
    expect(relativeSwift!.diagnostics).toEqual([])
    expect(swift!.files).toEqual(relativeSwift!.files)
    expect(kotlin!.files).toEqual(relativeKotlin!.files)
    expect(swift!.files.map(({ path }) => path)).toContain(
      'Tasks.swiftpm/Sources/Views/TaskRow.swift',
    )
  })
})

it('takes the aliases from the project that tsconfig.json references, as Vite splits them', () => {
  const dir = project({
    'tsconfig.json': JSON.stringify({
      files: [],
      references: [{ path: './tsconfig.node.json' }, { path: './tsconfig.app.json' }],
    }),
    'tsconfig.node.json': JSON.stringify({ include: ['vite.config.ts'] }),
    'tsconfig.app.json': JSON.stringify({
      include: ['src/**/*', 'src/**/*.vue'],
      compilerOptions: { paths: { '@/*': ['./src/*'] } },
    }),
    ...vue(aliased),
  })
  const { diagnostics, files } = compile({ root: dir, files: [join(dir, 'src/App.vue')] })
  expect(diagnostics).toEqual([])
  expect(files.map(({ path }) => path)).toContain('Views/TaskRow.swift')
})

it('says which aliased component it could not find', () => {
  const dir = project({
    'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
    'src/App.vue': `<script setup lang="ts">
import Missing from '@/features/Missing.vue'
</script>
<template><Missing /></template>`,
  })
  const { diagnostics } = compile({ root: dir, files: [join(dir, 'src/App.vue')] })
  expect(diagnostics.map(({ code, message }) => `${code}: ${message}`)).toEqual([
    'missing-component: @/features/Missing.vue was not found',
  ])
})
