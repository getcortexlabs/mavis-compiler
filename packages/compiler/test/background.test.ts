import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const FEED = `import { ref } from 'vue'

export const refreshes = ref(0)

export function refresh() {
  refreshes.value++
}
`

const VUE = `<script setup lang="ts">
import { onBackgroundRefresh } from '@getcortexlabs/mavis-compiler/background'
import { scheduleNotification } from '@getcortexlabs/mavis-compiler/native'
import { refresh, refreshes } from './feed'

onBackgroundRefresh(30, async () => {
  refresh()
  await scheduleNotification('fresh', 'Feed', 'Refreshed', 1)
})
</script>

<template>
  <Text :text="\`Refreshed \${refreshes} times\`" />
</template>
`

const STORE = `import { create } from 'zustand'

interface Feed {
  refreshes: number
  refresh: () => void
}

export const useFeedStore = create<Feed>()((set) => ({
  refreshes: 0,
  refresh: () => set((state) => ({ refreshes: state.refreshes + 1 })),
}))
`

const REACT = `import { onBackgroundRefresh } from '@getcortexlabs/mavis-compiler/background'
import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useFeedStore } from './feed'

export default function App() {
  const { refreshes, refresh } = useFeedStore()
  onBackgroundRefresh(30, () => refresh())
  return <Text>{'Refreshed ' + refreshes + ' times'}</Text>
}
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-background-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Feed', identifier: 'com.example.feed' },
  })
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('background refresh', () => {
  it.each([
    ['Vue', { 'feed.ts': FEED, 'App.vue': VUE }, 'App.vue'],
    ['React', { 'feed.ts': STORE, 'App.tsx': REACT }, 'App.tsx'],
  ] as const)('runs what %s gives it when iOS wakes the app', (_, files, entry) => {
    const result = build({ ...files }, entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const app = file(result, 'App/FeedApp.swift')
    expect(app).toContain('.backgroundTask(.appRefresh("com.example.feed.refresh")) {')
    expect(app).toContain(
      'if phase == .background { MvBackground.schedule("com.example.feed.refresh", minutes: 30) }',
    )
    expect(app).toContain('try? await App().__mvBackground()')
    expect(file(result, 'Views/App.swift')).toContain('    func __mvBackground() async throws {')
    expect(file(result, 'AdditionalInfo.plist')).toContain(
      '<key>BGTaskSchedulerPermittedIdentifiers</key><array><string>com.example.feed.refresh</string></array>',
    )
    expect(file(result, 'Support/MvBackground.swift')).toContain('BGTaskScheduler.shared.submit')
  })

  it.each([
    ['Vue', { 'feed.ts': FEED, 'App.vue': VUE }, 'App.vue'],
    ['React', { 'feed.ts': STORE, 'App.tsx': REACT }, 'App.tsx'],
  ] as const)('runs what %s gives it as periodic work on Android', (_, files, entry) => {
    const result = build({ ...files }, entry, 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'ui/App.kt')).toContain('suspend fun AppBackground() {')
    expect(file(result, 'MainActivity.kt')).toContain('MvBackground.schedule(this, 30)')
    const worker = file(result, 'platform/MavisBackground.kt')
    expect(worker).toContain('class MvBackgroundWorker')
    expect(worker).toContain(
      'PeriodicWorkRequestBuilder<MvBackgroundWorker>(minutes, TimeUnit.MINUTES)',
    )
    expect(file(result, 'build.gradle.kts')).toContain('androidx.work:work-runtime-ktx')
  })

  it('leaves a desktop app as it is', () => {
    const swift = build({ 'feed.ts': FEED, 'App.vue': VUE }, 'App.vue', 'swiftui', 'desktop')
    expect(swift.diagnostics).toEqual([])
    expect(file(swift, 'App/FeedApp.swift')).not.toContain('backgroundTask')
    const kotlin = build({ 'feed.ts': FEED, 'App.vue': VUE }, 'App.vue', 'compose', 'desktop')
    expect(kotlin.diagnostics).toEqual([])
    expect(kotlin.files.some(({ path }) => path.endsWith('MavisBackground.kt'))).toBe(false)
  })

  it('follows the functions it calls to the state of the component', () => {
    const named = build(
      {
        'feed.ts': FEED,
        'App.vue': VUE.replace(
          "import { refresh, refreshes } from './feed'",
          "import { ref } from 'vue'\nimport { refreshes } from './feed'\n\nconst seen = ref(0)\n\nfunction look() {\n  seen.value++\n}\n\nasync function refresh() {\n  look()\n}",
        ),
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(named)).toContain(
      'What runs in the background has no screen: it reads and changes stores, and not the state of a component',
    )
  })

  it('says what it cannot run in the background', () => {
    const often = build(
      {
        'feed.ts': FEED,
        'App.vue': VUE.replace('onBackgroundRefresh(30', 'onBackgroundRefresh(5'),
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(often)).toContain(
      'Android runs work in the background every 15 minutes at the most often',
    )
    const local = build(
      {
        'feed.ts': FEED,
        'App.vue': VUE.replace(
          "import { refresh, refreshes } from './feed'",
          "import { ref } from 'vue'\nimport { refresh, refreshes } from './feed'\n\nconst seen = ref(0)",
        ).replace('  refresh()\n', '  seen.value++\n'),
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(local)).toContain(
      'What runs in the background has no screen: it reads and changes stores, and not the state of a component',
    )
  })
})
