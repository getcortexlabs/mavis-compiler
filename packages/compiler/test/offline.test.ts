import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-offline-'))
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

function build(files: Record<string, string>, entry: string, target: Target, dir = project(files)) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Reader', identifier: 'com.example.reader' },
  })
}

function file(result: ReturnType<typeof build>, end: string): string {
  return result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''
}

function swiftSources(dir: string, result: ReturnType<typeof build>): string[] {
  return result.files
    .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
    .map(({ path, contents }) => {
      const written = join(dir, 'out', path)
      mkdirSync(dirname(written), { recursive: true })
      writeFileSync(written, contents)
      return written
    })
}

const vue: Record<string, string> = {
  'article.ts': `export interface Article {
  title: string
  read: boolean
}
`,
  'library.ts': `import { computed, ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import type { Article } from './article'

export const articles = ref<Article[]>(stored('articles', []))
export const visits = ref(stored('visits', 0))
export const session = ref(stored('session', '', { secure: true }))
export const unread = computed(() => articles.value.filter((article) => !article.read).length)

export function keep(found: Article[]) {
  articles.value = found
}

export function visit() {
  visits.value = visits.value + 1
}
`,
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Article } from './article'
import { articles, keep, session, unread, visit, visits } from './library'

const problem = ref('')

async function load() {
  try {
    const found = await fetchJson<Article[]>('https://example.com/articles', {
      offline: true,
      headers: { Authorization: \`Bearer \${session.value}\` },
    })
    keep(found)
    visit()
  } catch (e) {
    problem.value = e instanceof Error ? e.message : String(e)
  }
}
</script>

<template>
  <Column>
    <Text :text="'Visits ' + visits + ', unread ' + unread + problem" />
    <Text v-for="article in articles" :key="article.title" :text="article.title" />
    <Button text="Load" @click="load" />
  </Column>
</template>
`,
}

const react: Record<string, string> = {
  'notes.tsx': `import { createContext, useContext, useState, type ReactNode } from 'react'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

interface Notes {
  notes: string[]
  add: (note: string) => void
}

const NotesContext = createContext<Notes | null>(null)

export function NotesProvider({ children }: { children: ReactNode }) {
  const [notes, setNotes] = useState<string[]>(stored('notes', []))

  function add(note: string) {
    setNotes([...notes, note])
  }

  return <NotesContext.Provider value={{ notes, add }}>{children}</NotesContext.Provider>
}

export function useNotes(): Notes {
  const notes = useContext(NotesContext)
  if (!notes) throw new Error('useNotes is used inside NotesProvider')
  return notes
}
`,
  'App.tsx': `import { NotesProvider } from './notes'
import Board from './Board'

export default function App() {
  return (
    <NotesProvider>
      <Board />
    </NotesProvider>
  )
}
`,
  'Board.tsx': `import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useNotes } from './notes'

export default function Board() {
  const { notes, add } = useNotes()
  return (
    <Column>
      <Text>{'Notes: ' + notes.length}</Text>
      <Button onClick={() => add('Tea')}>Add</Button>
    </Column>
  )
}
`,
}

describe('stored stores and offline requests', () => {
  it('writes them in Swift', () => {
    const result = build(vue, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'Stores/LibraryStore.swift')
    expect(store).toContain('var visits: Int = MavisStorage.read("visits", default: 0)')
    expect(store).toContain('MavisStorage.read("session", secure: true, default: "")')
    expect(store).toContain('MavisStorage.track("articles") { [unowned self] in self.articles }')
    expect(file(result, 'Views/App.swift')).toContain(', offline: true)')
  })

  it('writes them in Kotlin', () => {
    const result = build(vue, 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'model/LibraryStore.kt')
    expect(store).toContain(
      'var visits: Long by mutableStateOf(mvAppStore().read("visits", MvCodecs.integer) { 0L })',
    )
    expect(store).toContain('mvAppStore().persist("visits", MvCodecs.integer) { visits }')
    expect(file(result, 'ui/App.kt')).toContain(', offline = true)')
    const activity = file(result, 'MainActivity.kt')
    expect(activity).toContain('MvFiles.directory = filesDir')
    expect(activity).toContain('MvOffline.directory = java.io.File(cacheDir, "mavis-http")')
  })

  it('keeps the answers of a desktop app in the user cache', () => {
    const result = compile({
      root: project(vue),
      files: [join(made.at(-1)!, 'App.vue')],
      target: 'compose',
      platform: 'desktop',
      app: { name: 'Reader', identifier: 'com.example.reader' },
    })
    expect(file(result, 'Main.kt')).toContain(
      'MvOffline.directory = mvUserCache("com.example.reader")',
    )
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(vue)
    expect(typecheck(swiftSources(dir, build(vue, 'App.vue', 'swiftui', dir))).stderr).toBe('')
  })

  it.skipIf(!hasSwift)('type-checks the React one in Swift', { timeout: 120_000 }, () => {
    const dir = project(react)
    const result = build(react, 'App.tsx', 'swiftui', dir)
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Stores/NotesStore.swift')).toContain('MavisStorage.read("notes"')
    expect(typecheck(swiftSources(dir, result)).stderr).toBe('')
  })

  it('refuses offline for anything but a GET, and a key two stores share', () => {
    const refused = (files: Record<string, string>) =>
      build(files, 'App.vue', 'swiftui').diagnostics.map(({ message }) => message)
    expect(
      refused({
        ...vue,
        'App.vue': vue['App.vue']!.replace('offline: true,', 'offline: 1 > 0,'),
      }),
    ).toContain('Write offline: true, so that the source shows which requests are kept')
    expect(
      refused({
        ...vue,
        'library.ts': vue['library.ts']!.replace("stored('visits'", "stored('articles'"),
      }),
    ).toContain('Each stored state needs its own nonempty key')
  })
})
