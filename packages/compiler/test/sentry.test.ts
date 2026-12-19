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

const WATCHED = `<script setup lang="ts">
import { reportError } from '@getcortexlabs/mavis-compiler/native'

function report() {
  reportError('Tea went cold')
}
</script>

<template>
  <Button text="Report" @click="report" />
</template>
`

const SENTRY = { dsn: 'https://key@o1.ingest.sentry.io/2', environment: 'production' }

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
  sentry?: { dsn: string; environment?: string },
) {
  const dir = mkdtempSync(join(root, '.mavis-sentry-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Watched', identifier: 'com.example.watched', ...(sentry && { sentry }) },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('Sentry', () => {
  it.each<Platform>(['mobile', 'desktop'])('starts with the app on SwiftUI for %s', (platform) => {
    const { result } = build({ 'Watched.vue': WATCHED }, 'Watched.vue', 'swiftui', platform, SENTRY)
    expect(result.diagnostics).toEqual([])
    const app = file(result, 'App/WatchedApp.swift')
    expect(app).toContain('import Sentry')
    expect(app).toContain('options.dsn = "https://key@o1.ingest.sentry.io/2"')
    expect(app).toContain('options.environment = "production"')
    expect(file(result, 'Package.swift')).toContain(
      '.package(url: "https://github.com/getsentry/sentry-cocoa", from: "8.58.4")',
    )
    expect(file(result, 'Views/Watched.swift')).toContain('reportError(message: "Tea went cold")')
    expect(file(result, 'Support/MvSentry.swift')).toContain('SentrySDK.capture(message: message)')
  })

  it('starts from the manifest on Android, and in main on the desktop', () => {
    const android = build(
      { 'Watched.vue': WATCHED },
      'Watched.vue',
      'compose',
      'mobile',
      SENTRY,
    ).result
    expect(android.diagnostics).toEqual([])
    const manifest = file(android, 'AndroidManifest.xml')
    expect(manifest).toContain(
      '<meta-data android:name="io.sentry.dsn" android:value="https://key@o1.ingest.sentry.io/2" />',
    )
    expect(manifest).toContain('android.permission.INTERNET')
    expect(file(android, 'build.gradle.kts')).toContain('io.sentry:sentry-android:')
    expect(file(android, 'platform/MavisSentry.kt')).toContain(
      'Sentry.captureMessage(message, SentryLevel.ERROR)',
    )
    const desktop = build(
      { 'Watched.vue': WATCHED },
      'Watched.vue',
      'compose',
      'desktop',
      SENTRY,
    ).result
    expect(desktop.diagnostics).toEqual([])
    expect(file(desktop, 'Main.kt')).toContain('io.sentry.Sentry.init { options ->')
    expect(file(desktop, 'build.gradle.kts')).toContain('io.sentry:sentry:')
  })

  it('asks for the project that reportError sends to', () => {
    const { result } = build({ 'Watched.vue': WATCHED }, 'Watched.vue', 'swiftui')
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'reportError sends to the Sentry project of the app: give mavis.json "sentry": { "dsn": "…" }',
    ])
  })
})
