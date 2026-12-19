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
  const dir = mkdtempSync(join(root, '.mavis-lists-'))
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

const VUE = `<script setup lang="ts">
import { ref } from 'vue'

interface Todo {
  id: number
  title: string
}

const todos = ref<Todo[]>([{ id: 1, title: 'Milk' }])
const pages = ref(1)

function remove(id: number) {
  todos.value = todos.value.filter((todo) => todo.id !== id)
}

function act(todo: Todo, name: string) {
  if (name === 'Delete') remove(todo.id)
}

function more() {
  pages.value++
  todos.value.push({ id: pages.value, title: 'Page ' + pages.value })
}
</script>

<template>
  <Column>
    <List class="list" @end-reached="more">
      <ListItem
        v-for="todo in todos"
        :key="todo.id"
        :actions="['Archive', 'Delete']"
        @delete="remove(todo.id)"
        @action="(name) => act(todo, name)"
      >
        <Text>{{ todo.title }}</Text>
      </ListItem>
    </List>
    <List class="list" reorder>
      <Text v-for="todo in todos" :key="todo.id">{{ todo.title }}</Text>
    </List>
  </Column>
</template>

<style scoped>
.list {
  height: 300;
}
</style>
`

const REACT = `import { useState } from 'react'
import { Column, List, ListItem, Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Todo {
  id: number
  title: string
}

export default function App() {
  const [todos, setTodos] = useState<Todo[]>([{ id: 1, title: 'Milk' }])

  function remove(id: number) {
    setTodos(todos.filter((todo) => todo.id !== id))
  }

  function more() {
    setTodos([...todos, { id: todos.length + 1, title: 'More' }])
  }

  return (
    <Column>
      <List style={{ height: 300 }} onEndReached={more}>
        {todos.map((todo) => (
          <ListItem
            key={todo.id}
            actions={['Delete']}
            onAction={(name) => { if (name === 'Delete') remove(todo.id) }}
            onDelete={() => remove(todo.id)}
          >
            <Text>{todo.title}</Text>
          </ListItem>
        ))}
      </List>
      <List style={{ height: 300 }} reorder>
        {todos.map((todo) => (
          <Text key={todo.id}>{todo.title}</Text>
        ))}
      </List>
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

class Todo {
  final int id;
  final String title;
  Todo({required this.id, required this.title});
}

class App extends Component {
  List<Todo> todos = [Todo(id: 1, title: 'Milk')];

  void remove(int id) {
    todos = todos.where((todo) => todo.id != id).toList();
  }

  void more() {
    todos.add(Todo(id: todos.length + 1, title: 'More'));
  }

  @override
  View build() => Column(children: [
    ListView(style: Style(height: 300), onEndReached: more, children: [
      for (final todo in todos)
        ListItem(
          key: todo.id,
          actions: ['Delete'],
          onAction: (name) => remove(todo.id),
          onDelete: () => remove(todo.id),
          child: Text(todo.title),
        ),
    ]),
    ListView(style: Style(height: 300), reorder: true, children: [
      for (final todo in todos) Text(todo.title, key: todo.id),
    ]),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT }, 'App.tsx'],
  ['Dart', { 'app.dart': DART }, 'app.dart'],
] as const

describe('list interactions', () => {
  it.each(SOURCES)(
    'swipe, hold, reorder and load more in SwiftUI from %s',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const swift = file(result, 'Views/App.swift')
      expect(swift).toContain('.swipeActions(edge: .trailing, allowsFullSwipe: true) {')
      expect(swift).toContain('Button(role: .destructive) {')
      expect(swift).toMatch(
        /\.contextMenu \{\s+ForEach\(\[[^\]]*"Delete"\], id: \\\.self\) \{ name in/,
      )
      expect(swift).toContain('if todos.last?.id == todo.id {')
      expect(swift).toContain('.onMove { todos.move(fromOffsets: $0, toOffset: $1) }')
    },
  )

  it.each(SOURCES)(
    'swipe, hold, reorder and load more in Compose from %s',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'compose')
      expect(result.diagnostics).toEqual([])
      const kotlin = file(result, 'ui/App.kt')
      expect(kotlin).toMatch(/MvListItem\(mvDelete@\{/)
      expect(kotlin).toMatch(/mvAction@\{ name ->/)
      expect(kotlin).toContain(
        'if (__mvIndex == __mvRows.lastIndex) androidx.compose.runtime.LaunchedEffect(__mvRows.size) {',
      )
      expect(kotlin).toContain('__mvState.todos = __mvState.todos.mvMove(__mvFrom, __mvTo)')
      expect(kotlin).toContain('Modifier.mvReorderable(__mvReorder, todo.id)')
      expect(file(result, 'designsystem/ListItems.kt')).toContain('internal fun MvListItem(')
    },
  )

  it('refuses what a list cannot do yet', () => {
    const result = build({ 'App.vue': REFUSED }, 'App.vue', 'swiftui')
    expect(messages(result)).toEqual([
      'A List that keeps its place with initialAnchor, followEnd or scrollTo does not reorder or delete its rows yet',
      'Holding a row either moves it or opens its actions: a List with reorder has no actions on its rows',
      'A List reorders the rows of an array it can change: a state, a field of one, or a prop bound with v-model',
      'A ListItem is the row of a List: write it as the one keyed repetition the List holds',
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 180_000 }, () => {
    for (const [, files, entry] of SOURCES.slice(0, 2)) {
      const dir = project(files)
      const result = build(files, entry, 'swiftui', dir)
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift'))
        .map(({ path, contents }) => {
          const written = join(dir, 'out', path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths).stderr).toBe('')
    }
  })
})

const REFUSED = `<script setup lang="ts">
import { ref } from 'vue'

interface Todo {
  id: number
  title: string
}

const todos = ref<Todo[]>([{ id: 1, title: 'Milk' }])

function act(name: string) {
  todos.value = []
}
</script>

<template>
  <Column>
    <List class="list" reorder follow-end>
      <Text v-for="todo in todos" :key="todo.id">{{ todo.title }}</Text>
    </List>
    <List class="list" reorder>
      <ListItem v-for="todo in todos" :key="todo.id" :actions="['Archive']" @action="act">
        <Text>{{ todo.title }}</Text>
      </ListItem>
    </List>
    <List class="list" reorder>
      <Text v-for="todo in todos.slice(1)" :key="todo.id">{{ todo.title }}</Text>
    </List>
    <ListItem>
      <Text>Alone</Text>
    </ListItem>
  </Column>
</template>

<style scoped>
.list {
  height: 200;
}
</style>
`
