import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const sources: Record<string, string> = {
  'models.ts': `export interface Task {
  id: number
  title: string
  isDone: boolean
  tags: string[]
  due: Date | null
}
`,
  'TaskRow.vue': `<script setup lang="ts">
import type { Task } from './models'

defineProps<{ task: Task; dueLabel: string }>()
const emit = defineEmits<{ toggle: [] }>()
const note = defineModel<string>({ required: true })
</script>

<template>
  <Row>
    <Text :text="task.title" />
    <Text :text="dueLabel" />
    <Input v-model="note" />
    <Button text="Done" @click="emit('toggle')" />
  </Row>
</template>
`,
  'Card.vue': `<template>
  <Column>
    <slot />
  </Column>
</template>
`,
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import type { Task } from './models'
import TaskRow from './TaskRow.vue'
import Card from './Card.vue'

const tasks = ref<Task[]>([])
const note = ref('')
const count = ref(0)
</script>

<template>
  <Column>
    <Card>
      <TaskRow
        v-for="task in tasks"
        :key="task.id"
        v-model="note"
        :task="task"
        due-label="Today"
        @toggle="count++"
      />
    </Card>
  </Column>
</template>
`,
}

function build(target: Target, platform: Platform = 'mobile', keepState?: string) {
  const dir = mkdtempSync(join(root, '.mavis-previews-'))
  made.push(dir)
  for (const [path, text] of Object.entries(sources)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, 'App.vue')],
    target,
    platform,
    app: { name: 'Tasks', identifier: 'com.example.tasks' },
    ...(keepState && { keepState }),
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

describe('previews', () => {
  it(
    'show each view of an app in Xcode, with a sample of each prop it needs',
    { timeout: 120_000 },
    () => {
      const { dir, result } = build('swiftui')
      expect(result.diagnostics).toEqual([])
      expect(file(result, 'Views/TaskRow.swift')).toContain(
        [
          '#if DEBUG',
          'struct TaskRow_Previews: PreviewProvider {',
          '    static var previews: some View {',
          '        TaskRow(task: Task(id: 1, title: "Title", isDone: false, tags: ["Tags"], due: nil), dueLabel: "Due label", modelValue: .constant("Model value"))',
          '    }',
          '}',
          '#endif',
        ].join('\n'),
      )
      expect(file(result, 'Views/App.swift')).toContain('        App()\n')
      expect(file(result, 'Views/Card.swift')).not.toContain('PreviewProvider')
      if (hasSwift) {
        const paths = result.files
          .filter(({ path }) => path.endsWith('.swift') && path.includes('Sources/'))
          .map(({ path, contents }) => {
            const written = join(dir, 'out', path)
            mkdirSync(dirname(written), { recursive: true })
            writeFileSync(written, contents)
            return written
          })
        const checked = typecheck(paths)
        expect(checked.status, checked.stderr).toBe(0)
      }
    },
  )

  it('show each composable of an Android app in Android Studio', () => {
    const { result } = build('compose')
    expect(result.diagnostics).toEqual([])
    const row = file(result, 'ui/TaskRow.kt')
    expect(row).toContain('import androidx.compose.ui.tooling.preview.Preview')
    expect(row).toContain(
      [
        '@Preview(showBackground = true)',
        '@Composable',
        'private fun TaskRowPreview() {',
        '    TaskRow(task = Task(id = 1L, title = "Title", isDone = false, tags = listOf<String>("Tags"), due = null), dueLabel = "Due label", modelValue = "Model value", onModelValueChange = {})',
        '}',
      ].join('\n'),
    )
    expect(file(result, 'ui/Card.kt')).not.toContain('@Preview')
    const gradle = file(result, 'Tasks/build.gradle.kts')
    expect(gradle).toContain('implementation("androidx.compose.ui:ui-tooling-preview:1.9.1")')
    expect(gradle).toContain('debugImplementation("androidx.compose.ui:ui-tooling:1.9.1")')
    const desktop = build('compose', 'desktop').result
    expect(desktop.diagnostics).toEqual([])
    expect(file(desktop, 'ui/TaskRow.kt')).not.toContain('@Preview')
  })

  it('are not written for views built alone', () => {
    const dir = mkdtempSync(join(root, '.mavis-previews-'))
    made.push(dir)
    for (const [path, text] of Object.entries(sources)) writeFileSync(join(dir, path), text)
    const result = compile({ root: dir, files: [join(dir, 'TaskRow.vue')] })
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'TaskRow.swift')).not.toContain('PreviewProvider')
  })
})

describe('a session that keeps state', () => {
  it('stores the state of the component the app opens on between launches', () => {
    const { result } = build('swiftui', 'mobile', 'k1')
    expect(result.diagnostics).toEqual([])
    const app = file(result, 'Views/App.swift')
    expect(app).toMatch(/MavisStorage\.read\("__mvDev\.k1\.App\.count~\w+", default: 0\)/)
    expect(app).toMatch(/MavisStorage\.read\("__mvDev\.k1\.App\.tasks~\w+", default: \[\]\)/)
    expect(file(result, 'Views/TaskRow.swift')).not.toContain('__mvDev')
    const android = build('compose', 'mobile', 'k1').result
    expect(android.diagnostics).toEqual([])
    expect(file(android, 'ui/App.kt')).toMatch(/"__mvDev\.k1\.App\.count~\w+"/)
  })

  it('keeps stored state where it is, and leaves state of models that hold themselves', () => {
    const span = { file: 'App.vue', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } }
    const state = (name: string, type: ir.Type, storageKey?: string): ir.State => ({
      name,
      type,
      initial: { kind: 'literal', value: 0, type: { kind: 'double' } },
      span,
      ...(storageKey && { storageKey }),
    })
    const node: ir.Model = {
      name: 'Node',
      fields: [
        { name: 'children', type: { kind: 'array', element: { kind: 'object', name: 'Node' } } },
      ],
      span,
    }
    const module = {
      version: ir.IR_VERSION,
      models: [node],
      components: [
        {
          name: 'App',
          state: [
            state('count', { kind: 'double' }),
            state('saved', { kind: 'double' }, 'saved'),
            state('tree', { kind: 'object', name: 'Node' }),
          ],
        },
        { name: 'Row', state: [state('open', { kind: 'boolean' })] },
      ],
      stores: [{ name: 'Cart', state: [state('total', { kind: 'double' })], computed: [], span }],
    } as unknown as ir.Module
    const kept = ir.keptState(module, 'App', 's')
    const seeded = expect.stringMatching(/^__mvDev\.s\.App\.count~\w+$/)
    expect(kept.components.map((c) => c.state.map((s) => s.storageKey))).toEqual([
      [seeded, expect.stringMatching(/^saved~\w+$/), undefined],
      [undefined],
    ])
    expect(kept.stores?.[0]?.state[0]?.storageKey).toMatch(/^__mvDev\.s\.Cart\.total~\w+$/)
  })

  it('starts a value again when the source changes its initial value', () => {
    const span = { file: 'App.vue', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } }
    const at = (line: number) => ({ ...span, line })
    const app = (initial: number, line: number) =>
      ({
        components: [
          {
            name: 'App',
            state: [
              {
                name: 'posts',
                type: { kind: 'double' },
                initial: {
                  kind: 'literal',
                  value: initial,
                  type: { kind: 'double' },
                  span: at(line),
                },
                storageKey: 'posts',
                span: at(line),
              },
            ],
          },
        ],
        models: [],
      }) as unknown as ir.Module
    const key = (module: ir.Module) =>
      ir.keptState(module, 'App', 's').components[0]!.state[0]!.storageKey
    expect(key(app(1, 3))).toBe(key(app(1, 9)))
    expect(key(app(1, 3))).not.toBe(key(app(2, 3)))
  })
})

describe('samples', () => {
  it('are what a person would read in each place', () => {
    const none = () => undefined
    expect(ir.sample({ kind: 'string' }, 'firstName', none)).toEqual({
      kind: 'literal',
      value: 'First name',
      type: { kind: 'string' },
    })
    expect(ir.sample({ kind: 'optional', of: { kind: 'string' } }, 'note', none).kind).toBe(
      'nothing',
    )
    expect(ir.sample({ kind: 'date' }, 'due', none)).toEqual({
      kind: 'makeDate',
      from: { kind: 'now' },
      type: { kind: 'date' },
    })
    expect(ir.sample({ kind: 'map', value: { kind: 'double' } }, 'scores', none).kind).toBe(
      'record',
    )
  })
})
