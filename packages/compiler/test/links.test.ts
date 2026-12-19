import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-links-'))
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

const LINKS = { scheme: 'shop', domains: ['shop.example.com'] }

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  dir = project(files),
  links: { scheme?: string; domains?: string[] } | undefined = { scheme: 'shop' },
) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Shop', identifier: 'com.example.shop', ...(links && { links }) },
  })
}

const messages = (result: ReturnType<typeof build>) => result.diagnostics.map((d) => d.message)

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
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { onLink } from '@getcortexlabs/mavis-compiler/links'

const path = ref<string[]>([])
const opened = ref('')

onLink((url) => {
  opened.value = url
  if (url.startsWith('shop://item/')) path.value.push(url.split('/').at(-1) ?? '')
})
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Shop" />
      <Text :text="opened" />
    </Screen>
    <Screen v-for="id in path" :key="id">
      <Toolbar title="Item" />
      <Text :text="id" />
    </Screen>
  </Navigation>
</template>
`,
}

const react: Record<string, string> = {
  'App.tsx': `import { useState } from 'react'
import { onLink } from '@getcortexlabs/mavis-compiler/links'
import { Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Shop() {
  const [opened, setOpened] = useState('')

  function open(url: string) {
    setOpened(url)
  }

  onLink(open)
  return (
    <Column>
      <Text>{opened}</Text>
    </Column>
  )
}
`,
}

describe('links', () => {
  it('open a SwiftUI app by its scheme', () => {
    const result = build(vue, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('.onOpenURL { __mvURL in')
    expect(swift).toContain('let url = __mvURL.absoluteString')
    expect(swift).toContain('path.append(')
    expect(file(result, 'AdditionalInfo.plist')).toContain(
      '<key>CFBundleURLSchemes</key><array><string>shop</string></array>',
    )
  })

  it('make an Xcode project that iOS checks the domains of', () => {
    const result = build(vue, 'App.vue', 'swiftui', undefined, LINKS)
    expect(result.diagnostics).toEqual([])
    const entitlements = file(result, 'Shop.entitlements')
    expect(entitlements).toContain('<key>com.apple.developer.associated-domains</key>')
    expect(entitlements).toContain('<string>applinks:shop.example.com</string>')
  })

  it('open a Compose app by an intent', () => {
    const result = build(vue, 'App.vue', 'compose', undefined, LINKS)
    expect(result.diagnostics).toEqual([])
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain('android:launchMode="singleTask"')
    expect(manifest).toContain('<data android:scheme="shop" />')
    expect(manifest).toContain('<intent-filter android:autoVerify="true">')
    expect(manifest).toContain('<data android:host="shop.example.com" />')
    const activity = file(result, 'MainActivity.kt')
    expect(activity).toContain(
      'if (savedInstanceState == null) MvLinks.open(intent?.data?.toString())',
    )
    expect(activity).toContain('override fun onNewIntent(intent: Intent) {')
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('val __mvOnLink by rememberUpdatedState(mvLink@{ url: String ->')
    expect(kotlin).toContain(
      'LaunchedEffect(Unit) { for (__mvLink in MvLinks.opened) __mvOnLink(__mvLink) }',
    )
  })

  it('give a React function the link', () => {
    const result = build(react, 'App.tsx', 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'ui/App.kt')).toContain('__mvState.open(url)')
  })

  it('refuse onLink without links, outside the root, or twice', () => {
    expect(messages(build(vue, 'App.vue', 'swiftui', undefined, null as never))).toEqual([
      'Name the links that open the app in mavis.json, as "links": { "scheme": "shop" }',
    ])
    const child = build(
      {
        'App.vue': `<script setup lang="ts">
import Detail from './Detail.vue'
</script>

<template>
  <Detail />
</template>
`,
        'Detail.vue': `<script setup lang="ts">
import { onLink } from '@getcortexlabs/mavis-compiler/links'

onLink(() => {})
onLink(() => {})
</script>

<template>
  <Column />
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(child)).toEqual(['A component calls onLink once'])
    const nested = build(
      {
        'App.vue': `<script setup lang="ts">
import Detail from './Detail.vue'
</script>

<template>
  <Detail />
</template>
`,
        'Detail.vue': `<script setup lang="ts">
import { onLink } from '@getcortexlabs/mavis-compiler/links'

onLink(() => {})
</script>

<template>
  <Column />
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(nested)).toEqual([
      'onLink is called in App, the component the app opens on, and not in Detail',
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 120_000 }, () => {
    for (const [files, entry] of [
      [vue, 'App.vue'],
      [react, 'App.tsx'],
    ] as const) {
      const dir = project(files)
      expect(typecheck(swiftSources(dir, build(files, entry, 'swiftui', dir))).stderr).toBe('')
    }
  })
})
