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
  const dir = mkdtempSync(join(root, '.mavis-styles-'))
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

const view = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

const CSS = `.card { padding: 8; }
.selected { background-color: #eeeeff; border-radius: 12; padding: 16; }
.title { font-size: 17; }
.on { color: #0a84ff; font-weight: bold; }
`

const VUE = `<script setup lang="ts">
import { ref } from 'vue'

const active = ref(false)
const count = ref(0)
</script>

<template>
  <Column class="card" :class="{ selected: active }">
    <Text class="title" :class="active ? 'on' : ''">Tab</Text>
    <Text :color="count > 3 ? '#ff0000' : '#333333'" :style="{ opacity: active ? 0.5 : 1 }">Count</Text>
    <Button @click="active = !active">Toggle</Button>
  </Column>
</template>

<style scoped>
${CSS}</style>
`

const REACT = `import { useState } from 'react'
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import './App.css'

export default function App() {
  const [active, setActive] = useState(false)
  const [count] = useState(0)
  return (
    <Column className={\`card \${active ? 'selected' : ''}\`}>
      <Text className={['title', active && 'on'].filter(Boolean).join(' ')}>Tab</Text>
      <Text style={{ color: count > 3 ? '#ff0000' : '#333333', opacity: active ? 0.5 : 1 }}>Count</Text>
      <Button onClick={() => setActive(!active)}>Toggle</Button>
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

@Stylesheet('App.css')
class App extends Component {
  bool active = false;
  int count = 0;

  @override
  View build() => Column(className: active ? 'card selected' : 'card', children: [
    Text('Tab', className: 'title \${active ? 'on' : ''}'),
    Text('Count', style: Style(color: count > 3 ? '#ff0000' : '#333333', opacity: active ? 0.5 : 1.0)),
    Button('Toggle', onClick: () => active = !active),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT, 'App.css': CSS }, 'App.tsx'],
  ['Dart', { 'app.dart': DART, 'App.css': CSS }, 'app.dart'],
] as const

describe('styles that change', () => {
  it.each(SOURCES)(
    'choose what %s draws as the app runs, in SwiftUI',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const swift = view(result, 'Views/App.swift')
      expect(swift).toContain(
        '.padding((active ? EdgeInsets(top: 16, leading: 16, bottom: 16, trailing: 16) : EdgeInsets(top: 8, leading: 8, bottom: 8, trailing: 8)))',
      )
      expect(swift).toContain(
        '.background((active ? Color(red: 238 / 255, green: 238 / 255, blue: 1) : Color.clear))',
      )
      expect(swift).toContain('.clipShape(.rect(cornerRadius: (active ? 12 : 0)))')
      expect(swift).toContain('.font(Font.system(size: 17))')
      expect(swift).toContain('.fontWeight((active ? Font.Weight.bold : nil))')
      expect(swift).toContain(
        '.foregroundStyle((active ? AnyShapeStyle(Color(red: 10 / 255, green: 132 / 255, blue: 1)) : AnyShapeStyle(.foreground)))',
      )
      expect(swift).toContain(
        '.foregroundStyle((count > 3 ? Color(red: 1, green: 0, blue: 0) : Color(red: 51 / 255, green: 51 / 255, blue: 51 / 255)))',
      )
      expect(swift).toContain('.opacity((active ? 0.5 : 1))')
    },
  )

  it.each(SOURCES)(
    'choose what %s draws as the app runs, in Compose',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'compose')
      expect(result.diagnostics).toEqual([])
      const kotlin = view(result, 'ui/App.kt')
      expect(kotlin).toContain(
        '.clip(RoundedCornerShape((if (__mvState.active) 12.dp else 0.dp))).background((if (__mvState.active) Color(0xFFEEEEFF) else Color.Transparent)).padding((if (__mvState.active) PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 16.dp) else PaddingValues(start = 8.dp, top = 8.dp, end = 8.dp, bottom = 8.dp)))',
      )
      expect(kotlin).toContain(
        'TextStyle(color = (if (__mvState.active) Color(0xFF0A84FF) else Color.Unspecified), fontSize = 17.sp, fontWeight = (if (__mvState.active) FontWeight(700) else null)',
      )
      expect(kotlin).toContain('.alpha((if (__mvState.active) 0.5f else 1f))')
      expect(kotlin).toMatch(/color = \(if \(\(?__mvState\.count > 3L\)?\) Color\(0xFFFF0000\)/)
    },
  )

  it('keeps a class that both choices give', () => {
    const result = build(
      {
        'App.vue': VUE.replace(
          `<Text class="title" :class="active ? 'on' : ''">`,
          `<Text :class="active ? 'title on' : 'title'">`,
        ),
      },
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(view(result, 'Views/App.swift')).toContain('.font(Font.system(size: 17))')
  })

  it('lets a style written on the element win over a class that changes', () => {
    const result = build(
      { 'App.vue': VUE.replace('<Column class="card"', '<Column class="card" padding="4"') },
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    const swift = view(result, 'Views/App.swift')
    expect(swift).toContain('.padding(4)')
    expect(swift).not.toContain('EdgeInsets(top: 16')
  })

  it('refuses what it cannot choose between', () => {
    const result = build(
      {
        'App.vue': `<script setup lang="ts">
import { ref } from 'vue'

const kind = ref('on')
const active = ref(false)
const size = ref(12)
</script>

<template>
  <Column>
    <Text :class="kind">One</Text>
    <Text :class="\`title-\${kind}\`">Two</Text>
    <Text :fontSize="size">Three</Text>
    <Text :class="{ wide: active }">Four</Text>
  </Column>
</template>

<style scoped>
.on { color: red; }
.wide { width: 120; }
</style>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([
      "class is names written out, each there always or while a condition holds, as in { active: isActive } or isActive ? 'tab active' : 'tab'",
      'class is names with spaces between them, and this puts a name together from parts: write each name out whole',
      "fontSize is one value or another that is written out, as in done ? 'gray' : '#336699'",
      'width is the same whatever holds, for now: what changes with a condition is colors, opacity, the font, corners, padding and margins',
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 120_000 }, () => {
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
