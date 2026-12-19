import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { compile } from '@getcortexlabs/mavis-compiler'

const modules = fileURLToPath(new URL('../../../node_modules', import.meta.url))
const roots: string[] = []

function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'mavis-tsx-'))
  roots.push(root)
  symlinkSync(modules, join(root, 'node_modules'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true })
})

const imports = [
  "import { useState, useRef, useEffect, useMemo, useReducer } from 'react'",
  "import { Text, Input, Column } from '@getcortexlabs/mavis-compiler-react/ui'",
].join('\n')

it.each([
  ['const [v, set] = useState(0); return <Text onClick={() => set("bad")} />', 'typescript'],
  [
    'const [value] = useReducer((v: number) => v + 1, 0); return <Text>{value}</Text>',
    'unsupported-hook',
  ],
  ['useEffect(() => {}); return <Text />', 'unsupported-watch'],
  [
    'useEffect(() => { return () => console.log("gone") }, []); return <Text />',
    'unsupported-effect-cleanup',
  ],
  ['const r = useRef(5); return <Text>{r.current}</Text>', 'unsupported-ref'],
  [
    'const [person] = useState({name:"A"}); const old = useRef(person); return <Text />',
    'unsupported-initializer',
  ],
  [
    'const r = useRef(5); function get() { return r.current } return <Text>{get()}</Text>',
    'unsupported-ref',
  ],
  ['return <div />', 'unknown-element'],
])('reports %s at the authored TSX line', (body, code) => {
  const root = project({ 'App.tsx': `${imports}\nexport default function App() {\n${body}\n}` })
  const result = compile({ root, files: ['App.tsx'] })
  expect(result.files).toEqual([])
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code,
      span: expect.objectContaining({
        file: 'App.tsx',
        start: expect.objectContaining({ line: 4 }),
      }),
    }),
  )
})

it('uses import aliases and destructured callback props across components', () => {
  const root = project({
    'App.tsx': `import * as R from 'react'
import Child from './Child'
export default function App() {
  const [count, setCount] = R.useState(0)
  return <Child count={count} onSelect={setCount} />
}`,
    'Child.tsx': `import { Button as Press } from '@getcortexlabs/mavis-compiler-react/ui'
import { useState } from 'react'
interface Props { count: number; onSelect: (amount: number) => void }
export default ({count: current, onSelect: select}: Props) => {
  const [count] = useState(1)
  return <Press onClick={() => select(current + count)}>{current}</Press>
}`,
  })
  for (const target of ['swiftui', 'compose'] as const) {
    const result = compile({ root, files: ['App.tsx'], target })
    expect(result.diagnostics).toEqual([])
    expect(result.files.some((file) => file.contents.includes('Child.tsx'))).toBe(true)
  }
})

function navigationProject(screen: string, argument = 'id') {
  return project({
    'App.tsx': `import { useState } from 'react'
import { Navigation } from '@getcortexlabs/mavis-compiler-react/ui'
import Page from './Page'
export default function App() {
  const [path, setPath] = useState<string[]>([])
  return <Navigation path={path} onChange={setPath}>
    <Page title="Home" />
    {path.map(id => <Page key={id} title={${argument}} />)}
  </Navigation>
}`,
    'Page.tsx': `import { Screen, Text } from '@getcortexlabs/mavis-compiler-react/ui'
interface Props { title: string }
export default function Page({title}: Props) { return ${screen} }`,
  })
}

it('shows the same app screen at the root and as a pushed destination with native Back', () => {
  const root = navigationProject('<Screen toolbarHidden><Text>{title}</Text></Screen>')
  const swift = compile({ root, files: ['App.tsx'] })
  expect(swift.diagnostics).toEqual([])
  const app = swift.files.find((file) => file.path === 'Views/App.swift')!.contents
  expect(app).toContain('Page(title: "Home")')
  expect(app).toContain('Page(__mvPushed: true, title: id)')
  const compose = compile({ root, files: ['App.tsx'], target: 'compose' })
  expect(compose.diagnostics).toEqual([])
  const kotlin = compose.files.find((file) => file.path === 'ui/App.kt')!.contents
  expect(kotlin.match(/__mvBack = __mvBack/g)).toHaveLength(1)
})

it('diagnoses an imported layout used as a screen and a destination with the wrong prop type', () => {
  const layout = navigationProject('<Text>{title}</Text>')
  const result = compile({ root: layout, files: ['App.tsx'] })
  expect(result.diagnostics.map(({ code, span }) => [code, span.file])).toEqual([
    ['unsupported-page', 'App.tsx'],
    ['unsupported-page', 'App.tsx'],
  ])
  expect(result.files).toEqual([])
  const wrongProp = navigationProject('<Screen><Text>{title}</Text></Screen>', '42')
  const invalid = compile({ root: wrongProp, files: ['App.tsx'] })
  expect(invalid.files).toEqual([])
  expect(
    invalid.diagnostics.some((d) => d.span.file === 'App.tsx' && d.code === 'typescript'),
  ).toBe(true)
})

it('reports the stylesheet that contains an unsupported declaration', () => {
  const root = project({
    'App.tsx': `${imports}\nimport './App.css'\nexport default () => <Text className="title">Title</Text>`,
    'App.css': '.title {\n display: flex;\n}',
  })
  const result = compile({ root, files: ['App.tsx'] })
  expect(result.files).toEqual([])
  expect(result.diagnostics.some((d) => d.span.file === 'App.css' && d.span.start.line === 2)).toBe(
    true,
  )
})

it('refuses a component cycle and mixed root extensions before native emission', () => {
  const root = project({
    'App.tsx': "import Child from './Child'\nexport default function App() { return <Child /> }",
    'Child.tsx': "import App from './App'\nexport default function Child() { return <App /> }",
  })
  expect(compile({ root, files: ['App.tsx'] }).diagnostics.map((d) => d.code)).toContain(
    'unsupported-import',
  )
  expect(compile({ root, files: ['App.tsx', 'Child.vue'] }).diagnostics.map((d) => d.code)).toEqual(
    ['unsupported-source'],
  )
})
