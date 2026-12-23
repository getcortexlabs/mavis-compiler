import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { compile } from '@getcortexlabs/mavis-compiler'

const modules = fileURLToPath(new URL('../../../node_modules', import.meta.url))
const roots: string[] = []

function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'mavis-tsx-'))
  roots.push(root)
  symlinkSync(modules, join(root, 'node_modules'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true })
})

const ui = "import { Column, Text, Button } from '@getcortexlabs/mavis-compiler-react/ui'"

const built = (files: Record<string, string>, entry = 'App.tsx') => {
  const result = compile({ root: project(files), files: [entry], target: 'swiftui' })
  const file = (name: string) =>
    result.files.find(({ path }) => path.endsWith(`/${name}`) || path === name)?.contents ?? ''
  return { ...result, file }
}

it('reads the components of one file, each shown by its name', () => {
  const { diagnostics, file } = built({
    'App.tsx': `import { useState } from 'react'
${ui}
import { Total } from './parts'

interface Line { id: string; title: string; price: number }

const priced = (line: Line) => line.title + ' ' + line.price.toFixed(2)

function Row({ line }: { line: Line }) {
  return <Text>{priced(line)}</Text>
}

export default function App() {
  const [lines] = useState<Line[]>([{ id: 'a', title: 'Tea', price: 3 }])
  return (
    <Column>
      {lines.map((line) => <Row key={line.id} line={line} />)}
      <Total count={lines.length} />
    </Column>
  )
}
`,
    'parts/index.ts': `export * from './Totals'\n`,
    'parts/Totals.tsx': `${ui}

export function Total({ count }: { count: number }) {
  return <Text>{count} lines</Text>
}

export function Unused() {
  return <Text>Never shown</Text>
}
`,
  })
  expect(diagnostics).toEqual([])
  expect(file('Row.swift')).toContain('let line: Line')
  expect(file('Row.swift')).toContain('private func priced(_ line: Line) -> String')
  expect(file('Total.swift')).toContain('struct Total: View')
  expect(file('Unused.swift')).toBe('')
})

it('writes out a hook that is a constant, of a .ts file or of the file that calls it', () => {
  const { diagnostics, file } = built({
    'App.tsx': `import { useState } from 'react'
${ui}
import { useCounter } from './useCounter'

const useToggle = (initial: boolean) => {
  const [on, setOn] = useState(initial)
  const toggle = () => setOn(!on)
  return { on, toggle }
}

export default function App() {
  const { count, increment } = useCounter(2)
  const { on, toggle } = useToggle(false)
  return (
    <Column>
      <Text>{count}</Text>
      <Button onClick={increment}>Add</Button>
      <Button onClick={toggle}>{on ? 'On' : 'Off'}</Button>
    </Column>
  )
}
`,
    'useCounter.ts': `import { useState } from 'react'

export const useCounter = (start: number) => {
  const [count, setCount] = useState(start)
  const increment = () => setCount(count + 1)
  return { count, increment }
}
`,
  })
  expect(diagnostics).toEqual([])
  expect(file('App.swift')).toContain('@State private var count: Int = 2')
  expect(file('App.swift')).toContain('@State private var on: Bool = false')
})

it('names what a file imports that it cannot read', () => {
  const { diagnostics } = built({
    'App.tsx': `${ui}
import { client, settings } from './client'

export default function App() {
  return <Text>{settings.name}</Text>
}
`,
    'client.ts': `export const client = new Map<string, string>()\nexport const settings = { name: String(Date.now()) }\n`,
  })
  expect(diagnostics.map(({ message }) => message)).toEqual([
    'client of ./client is not a component, a hook, a function or a constant that is worked out before the app runs',
    'settings of ./client is not a component, a hook, a function or a constant that is worked out before the app runs',
  ])
})
