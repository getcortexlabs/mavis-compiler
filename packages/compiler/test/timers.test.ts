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
  const dir = mkdtempSync(join(root, '.mavis-timers-'))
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
import { onMounted, onUnmounted, ref } from 'vue'

const seconds = ref(0)
const query = ref('')
const pending = ref(0)
const clock = ref(0)

onMounted(() => {
  clock.value = setInterval(() => {
    seconds.value++
  }, 1000)
})

onUnmounted(() => clearInterval(clock.value))

function search() {
  clearTimeout(pending.value)
  pending.value = setTimeout(find, 300)
}

function find() {
  query.value = 'found'
}

async function later() {
  await new Promise((resolve) => setTimeout(resolve, 500))
  seconds.value = 0
}
</script>

<template>
  <Column>
    <Text>{{ seconds }}</Text>
    <Button @click="search">{{ query }}</Button>
    <Button @click="later">Later</Button>
  </Column>
</template>
`

const REACT = `import { useEffect, useRef, useState } from 'react'
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function App() {
  const [seconds, setSeconds] = useState(0)
  const [query, setQuery] = useState('')
  const pending = useRef(0)

  useEffect(() => {
    const clock = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(clock)
  }, [])

  function search() {
    clearTimeout(pending.current)
    pending.current = setTimeout(() => setQuery('found'), 300)
  }

  async function later() {
    await new Promise((resolve) => setTimeout(resolve, 500))
    setSeconds(0)
  }

  return (
    <Column>
      <Text>{'' + seconds}</Text>
      <Button onClick={search}>{query}</Button>
      <Button onClick={later}>Later</Button>
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

class App extends Component {
  int seconds = 0;
  String query = '';
  Timer? pending;
  Timer? clock;

  @override
  void observe() {
    watch(() => true, (value, _) {
      clock = Timer.periodic(Duration(seconds: 1), (_) => seconds++);
    }, immediate: true);
  }

  void search() {
    pending?.cancel();
    pending = Timer(Duration(milliseconds: 300), find);
  }

  void find() {
    query = 'found';
  }

  Future<void> later() async {
    await Future.delayed(Duration(milliseconds: 500));
    seconds = 0;
  }

  @override
  View build() => Column(children: [
    Text('$seconds'),
    Button(query, onClick: search),
    Button('Later', onClick: later),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT }, 'App.tsx'],
  ['Dart', { 'app.dart': DART }, 'app.dart'],
] as const

describe('timers', () => {
  it.each(SOURCES)(
    'start, stop and wait in SwiftUI from %s',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const swift = file(result, 'Views/App.swift')
      expect(swift).toContain('@State private var __mvTimers = MvTimerBag()')
      expect(swift).toMatch(/MvTimers\.start\(after: [^,]+, repeats: true, in: __mvTimers\) \{/)
      expect(swift).toMatch(/MvTimers\.stop\(pending\)/)
      expect(swift).toContain(
        'pending = MvTimers.start(after: 300, repeats: false, in: __mvTimers) {',
      )
      expect(swift).toContain('await MvTimers.sleep(500)')
      expect(file(result, 'Support/MvTimers.swift')).toContain('final class MvTimerBag')
    },
  )

  it.each(SOURCES)(
    'start, stop and wait in Compose from %s',
    { timeout: 60_000 },
    (_, files, entry) => {
      const result = build(files, entry, 'compose')
      expect(result.diagnostics).toEqual([])
      const kotlin = file(result, 'ui/App.kt')
      expect(kotlin).toContain('val __mvScope: kotlinx.coroutines.CoroutineScope,')
      expect(kotlin).toMatch(/MvTimers\.start\([^)]*__mvScope, [^,]+, true\) mvTimer@\{/)
      expect(kotlin).toMatch(
        /pending = MvTimers\.start\([^)]*__mvScope, 300L?\.toDouble\(\), false\) mvTimer@\{/,
      )
      expect(kotlin).toMatch(/MvTimers\.sleep\(500L?\.toDouble\(\)\)/)
      expect(file(result, 'util/Timers.kt')).toContain('object MvTimers')
    },
  )

  it('keeps the number of a timer in a variable', () => {
    const result = build(
      {
        'App.vue': VUE.replace(
          'clock.value = setInterval(() => {\n    seconds.value++\n  }, 1000)',
          'const id = setInterval(() => {\n    seconds.value++\n  }, 1000)\n  clock.value = id',
        ),
      },
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('var id = 0')
    expect(swift).toContain('id = MvTimers.start(after: 1000, repeats: true, in: __mvTimers) {')
  })

  it('refuses what a timer cannot do', () => {
    const vue = build(
      {
        'App.vue': `<script setup lang="ts">
import { onUnmounted, ref } from 'vue'

const seconds = ref(0)

onUnmounted(() => {
  seconds.value = 0
})

function start() {
  setTimeout((late: number) => {
    seconds.value = late
  }, 300)
}
</script>

<template>
  <Button @click="start">{{ seconds }}</Button>
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(vue)).toEqual([
      'onUnmounted stops timers, which stop by themselves when the component leaves the screen: anything else it does is not supported yet',
      'A timer gives what it runs nothing: write a function without parameters',
    ])
    const react = build(
      {
        'App.tsx': REACT.replace('}, [])', '}, [query])'),
      },
      'App.tsx',
      'swiftui',
    )
    expect(messages(react)).toEqual([
      'An effect cleans up by stopping its timers, in an effect that runs once: [] as its dependencies. Other cleanups are not supported yet.',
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
