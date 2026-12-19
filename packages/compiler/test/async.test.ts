import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-async-'))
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

const view = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const book = `export interface Book {
  title: string
  pages: number
}
`

const api = `import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Book } from './book'

export async function loadBooks(): Promise<Book[]> {
  return fetchJson<Book[]>('https://example.com/books')
}

export async function saveBook(book: Book): Promise<void> {
  await fetchJson('https://example.com/books', { method: 'POST', body: book })
}
`

const sources: Record<string, string> = {
  'Shelf.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Book } from './book'
import { loadBooks, saveBook } from './api'

const books = ref<Book[]>([])
const error = ref('')
const busy = ref(false)
const total = ref(0)

async function refresh() {
  busy.value = true
  error.value = ''
  try {
    books.value = await loadBooks()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

async function add(title: string) {
  try {
    if (books.value.length > 9) throw new Error('The shelf is full')
    const book: Book = { title, pages: 0 }
    await saveBook(book)
    await refresh()
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function count(): Promise<number> {
  const all = await fetchJson<Book[]>('https://example.com/books', { query: 'all' })
  return all.length
}

async function tally() {
  total.value = await count()
}
</script>

<template>
  <Column>
    <Text v-if="error !== ''" :text="error" />
    <Text :text="'Total: ' + total" />
    <Button text="Refresh" :disabled="busy" @click="refresh" />
    <Button text="Add" @click="add('Dune')" />
    <Button text="Count" @click="tally" />
  </Column>
</template>
`,
  'Shelf.tsx': `import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Book } from './book'
import { loadBooks, saveBook } from './api'

export default function Shelf() {
  const [books, setBooks] = useState<Book[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [total, setTotal] = useState(0)

  async function refresh() {
    setBusy(true)
    setError('')
    try {
      setBooks(await loadBooks())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function add(title: string) {
    try {
      if (books.length > 9) throw new Error('The shelf is full')
      const book: Book = { title, pages: 0 }
      await saveBook(book)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function count(): Promise<number> {
    const all = await fetchJson<Book[]>('https://example.com/books', { query: 'all' })
    return all.length
  }

  async function tally() {
    setTotal(await count())
  }

  return (
    <Column>
      {error !== '' && <Text>{error}</Text>}
      <Text>{'Total: ' + total}</Text>
      <Button disabled={busy} onClick={refresh}>Refresh</Button>
      <Button onClick={() => add('Dune')}>Add</Button>
      <Button onClick={tally}>Count</Button>
    </Column>
  )
}
`,
}

describe.each(['Shelf.vue', 'Shelf.tsx'])('async functions and errors in %s', (entry) => {
  const files = { ...sources, 'book.ts': book, 'api.ts': api }

  it('awaits requests and async functions, and catches what fails', () => {
    const result = build(project(files), entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const shelf = view(result, 'Shelf.swift')
    expect(shelf).toContain('private func loadBooks() async throws -> [Book] {')
    expect(shelf).toContain(
      'return try await MvFetch.json([Book].self, method: "GET", url: "https://example.com/books", query: nil, body: nil)',
    )
    expect(shelf).toContain(
      'try await MvFetch.send(method: "POST", url: "https://example.com/books", query: nil, body: try Foundation.JSONEncoder().encode(book))',
    )
    expect(shelf).toContain('private func refresh() async throws {')
    expect(shelf).toContain('mvLaunch { try await refresh() }')
    expect(shelf).toContain('} catch let __mvError {')
    expect(shelf).toContain('let e = __mvError.localizedDescription')
    expect(shelf).toContain('throw MvError(message: "The shelf is full")')
    expect(shelf).toContain('private func count() async throws -> Int {')
    expect(shelf).toContain('defer {')
  })

  it('writes them as coroutines in Kotlin', () => {
    const result = build(project(files), entry, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = result.files.map(({ contents }) => contents).join('\n')
    expect(kotlin).toContain('suspend fun loadBooks(): List<Book> {')
    expect(kotlin).toContain('suspend fun refresh() {')
    expect(kotlin).toContain('.__mvLaunch { ')
    expect(kotlin).toContain('} catch (__mvError: Exception) {')
    expect(kotlin).toContain('val e = __mvError.message ?: __mvError.toString()')
    expect(kotlin).toContain('throw Exception("The shelf is full")')
    expect(kotlin).toContain('} finally {')
    expect(kotlin).toContain('internal suspend fun mvFetch(')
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

describe('what is refused about async functions and errors', () => {
  const refusals = (script: string) =>
    build(
      project({
        'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'

const text = ref('')
${script}
</script>

<template>
  <Text :text="text" />
</template>
`,
      }),
      'App.vue',
      'swiftui',
    ).diagnostics.map(({ message }) => message)

  it('refuses a throw that nothing catches in a function that is not async', () => {
    expect(refusals(`function check() {\n  throw new Error('No')\n}`)).toEqual([
      'throw is written inside a try that catches, or in an async function, for now',
    ])
  })

  it('refuses an async function used without await', () => {
    expect(
      refusals(
        `async function load(): Promise<string> {\n  return 'a'\n}\nfunction show() {\n  const pending = load()\n}`,
      ),
    ).toEqual(['This is a Promise<string>, which finishes later: await it in an async function'])
  })

  it('refuses a finally that waits', () => {
    expect(
      refusals(
        `async function load() {\n  try {\n    text.value = 'a'\n  } finally {\n    await fetchJson('https://example.com', { method: 'DELETE' })\n  }\n}`,
      ),
    ).toEqual(['finally cannot return, throw, await or leave a loop around it, for now'])
  })
})
