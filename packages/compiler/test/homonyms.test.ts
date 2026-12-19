import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { qualifiedNames } from '../../frontend/src/homonyms.js'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-homonyms-'))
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

function build(dir: string, entry: string, target: Target = 'swiftui') {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Features', identifier: 'com.example.features' },
  })
}

const views = (result: ReturnType<typeof build>) =>
  result.files
    .filter(({ path }) => path.includes('/Views/'))
    .map(({ path, contents }) => [path, contents.split('\n').slice(1).join('\n')] as const)

describe('the names of components that share a file name', () => {
  it('qualifies each by the nearest folder that tells them apart', () => {
    const named = qualifiedNames([
      { path: 'src/features/tasks/components/Row.vue', name: 'Row' },
      { path: 'src/features/notes/components/Row.vue', name: 'Row' },
      { path: 'src/App.vue', name: 'App' },
    ])
    expect(Object.fromEntries(named)).toEqual({
      'src/features/tasks/components/Row.vue': 'TasksRow',
      'src/features/notes/components/Row.vue': 'NotesRow',
      'src/App.vue': 'App',
    })
  })

  it('takes the whole path of folders when no one folder tells them apart', () => {
    const named = qualifiedNames([
      { path: 'a/x/Row.vue', name: 'Row' },
      { path: 'a/y/Row.vue', name: 'Row' },
      { path: 'b/x/Row.vue', name: 'Row' },
    ])
    expect([...named.values()]).toEqual(['AXRow', 'AYRow', 'BXRow'])
  })

  it('leaves out a name that another component already has, to be refused', () => {
    const named = qualifiedNames([
      { path: 'tasks/Row.vue', name: 'Row' },
      { path: 'notes/Row.vue', name: 'Row' },
      { path: 'TasksRow.vue', name: 'TasksRow' },
    ])
    expect(Object.fromEntries(named)).toEqual({
      'notes/Row.vue': 'NotesRow',
      'TasksRow.vue': 'TasksRow',
    })
  })

  const vue = {
    'src/features/tasks/components/TaskRow.vue': `<script setup lang="ts">
defineProps<{ title: string }>()
</script>
<template><Text>{{ title }}</Text></template>`,
    'src/features/notes/components/TaskRow.vue': `<script setup lang="ts">
defineProps<{ done: boolean }>()
</script>
<template><Text>{{ done ? 'Done' : 'Open' }}</Text></template>`,
    'src/Features.vue': `<script setup lang="ts">
import TaskRow from './features/tasks/components/TaskRow.vue'
import NoteRow from './features/notes/components/TaskRow.vue'
</script>
<template>
  <Column>
    <TaskRow title="Write" />
    <NoteRow :done="true" />
  </Column>
</template>`,
  }
  const react = {
    'src/features/tasks/components/TaskRow.tsx': `import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
export default function TaskRow({ title }: { title: string }) {
  return <Text>{title}</Text>
}`,
    'src/features/notes/components/TaskRow.tsx': `import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
export default function TaskRow({ done }: { done: boolean }) {
  return <Text>{done ? 'Done' : 'Open'}</Text>
}`,
    'src/Features.tsx': `import { Column } from '@getcortexlabs/mavis-compiler-react/ui'
import TaskRow from './features/tasks/components/TaskRow'
import NoteRow from './features/notes/components/TaskRow'
export default function Features() {
  return (
    <Column>
      <TaskRow title="Write" />
      <NoteRow done={true} />
    </Column>
  )
}`,
  }
  const dart = {
    'lib/features/tasks/task_row.dart': `import 'package:mavis_compiler/mavis_compiler.dart';

class TaskRow extends Component {
  final String title;
  TaskRow({required this.title});

  @override
  View build() => Text(title);
}`,
    'lib/features/notes/task_row.dart': `import 'package:mavis_compiler/mavis_compiler.dart';

class TaskRow extends Component {
  final bool done;
  TaskRow({required this.done});

  @override
  View build() => Text(done ? 'Done' : 'Open');
}`,
    'lib/features.dart': `import 'package:mavis_compiler/mavis_compiler.dart';
import 'features/tasks/task_row.dart';
import 'features/notes/task_row.dart' as notes;

class Features extends Component {
  @override
  View build() => Column(
    children: [
      TaskRow(title: 'Write'),
      notes.TaskRow(done: true),
    ],
  );
}`,
  }

  it('compiles both from Vue and from React, to the same views', { timeout: 120_000 }, () => {
    const fromVue = build(project(vue), 'src/Features.vue')
    expect(fromVue.diagnostics).toEqual([])
    const shown = views(fromVue)
    expect(shown.map(([path]) => path).sort()).toEqual([
      'Features.swiftpm/Sources/Views/Features.swift',
      'Features.swiftpm/Sources/Views/NotesTaskRow.swift',
      'Features.swiftpm/Sources/Views/TasksTaskRow.swift',
    ])
    expect(Object.fromEntries(shown)['Features.swiftpm/Sources/Views/Features.swift']).toContain(
      `            TasksTaskRow(title: "Write")
            NotesTaskRow(done: true)`,
    )
    expect(views(build(project(react), 'src/Features.tsx'))).toEqual(shown)
    const kotlin = build(project(vue), 'src/Features.vue', 'compose')
    expect(kotlin.diagnostics).toEqual([])
    expect(kotlin.files.map(({ path }) => path).filter((path) => path.includes('/ui/'))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/ui\/TasksTaskRow\.kt$/),
        expect.stringMatching(/ui\/NotesTaskRow\.kt$/),
      ]),
    )
    if (!hasSwift) return
    const dir = project({})
    const paths = fromVue.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(dir, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })

  it.skipIf(!hasDart)(
    'compiles both from Dart, by the folders of their files',
    { timeout: 120_000 },
    () => {
      const fromDart = build(project(dart), 'lib/features.dart')
      expect(fromDart.diagnostics).toEqual([])
      const shown = Object.fromEntries(views(fromDart))
      expect(Object.keys(shown).sort()).toEqual([
        'Features.swiftpm/Sources/Views/Features.swift',
        'Features.swiftpm/Sources/Views/NotesTaskRow.swift',
        'Features.swiftpm/Sources/Views/TasksTaskRow.swift',
      ])
      expect(shown['Features.swiftpm/Sources/Views/Features.swift']).toContain(
        `            TasksTaskRow(title: "Write")
            NotesTaskRow(done: true)`,
      )
    },
  )
})
