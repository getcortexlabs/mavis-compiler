import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const REMIND = `<script setup lang="ts">
import { ref } from 'vue'
import { onLink } from '@getcortexlabs/mavis-compiler/links'
import { cancelNotification, scheduleNotification } from '@getcortexlabs/mavis-compiler/native'

const status = ref('')

onLink((url) => {
  status.value = url
})

async function remind() {
  const scheduled = await scheduleNotification('tea', 'Tea is ready', 'Your tea has steeped', 180, 'tea://cup')
  status.value = scheduled ? 'Scheduled' : 'Not allowed'
}

async function later() {
  await scheduleNotification('late', 'Later', 'A reminder', 60)
}

function takeBack() {
  cancelNotification('late')
}
</script>

<template>
  <Column>
    <Text :text="status" />
    <Button text="Remind me" @click="remind" />
    <Button text="Later" @click="later" />
    <Button text="Take it back" @click="takeBack" />
  </Column>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-notifications-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Remind', identifier: 'com.example.remind', links: { scheme: 'tea' } },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('notifications', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'are scheduled on SwiftUI for %s',
    { timeout: 120_000 },
    (platform) => {
      const { dir, result } = build({ 'Remind.vue': REMIND }, 'Remind.vue', 'swiftui', platform)
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Remind.swift')
      expect(view).toContain(
        'await scheduleNotification(id: "tea", title: "Tea is ready", body: "Your tea has steeped", seconds: 180.0, link: "tea://cup")',
      )
      expect(view).toContain(
        'await scheduleNotification(id: "late", title: "Later", body: "A reminder", seconds: 60.0)',
      )
      expect(view).toContain('cancelNotification(id: "late")')
      expect(view).toContain('MvPush.opens { __mvLink in')
      expect(file(result, 'Support/MvNotifications.swift')).toContain(
        'UNTimeIntervalNotificationTrigger',
      )
      const app = file(result, 'App/RemindApp.swift')
      if (platform === 'mobile')
        expect(app).toContain('@UIApplicationDelegateAdaptor(MvPushDelegate.self)')
      else expect(app).not.toContain('MvPushDelegate')
      if (hasSwift) {
        const paths = result.files
          .filter(({ path }) => path.endsWith('.swift') && path.includes('Sources/'))
          .map(({ path, contents }) => {
            const written = join(dir, 'out', path)
            mkdirSync(dirname(written), { recursive: true })
            writeFileSync(written, contents)
            return written
          })
        const checked = typecheck(paths, platform)
        expect(checked.status, checked.stderr).toBe(0)
      }
    },
  )

  it('are scheduled with WorkManager on Android', () => {
    const { result } = build({ 'Remind.vue': REMIND }, 'Remind.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const platform = file(result, 'platform/MavisNotifications.kt')
    expect(platform).toContain('package com.example.remind.platform')
    expect(platform).toContain('class MvNotificationWorker')
    expect(file(result, 'build.gradle.kts')).toContain('androidx.work:work-runtime-ktx:')
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS')
    expect(file(result, 'MainActivity.kt')).toContain('?: intent.getStringExtra("link")')
  })

  it('are not scheduled on the desktop with Compose', () => {
    const { result } = build({ 'Remind.vue': REMIND }, 'Remind.vue', 'compose', 'desktop')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'platform/MavisNotifications.kt')).toContain('Boolean = false')
  })

  it('refuses one scheduled without await', () => {
    const { result } = build(
      {
        'Remind.vue': REMIND.replace(
          "await scheduleNotification('late'",
          "scheduleNotification('late'",
        ),
      },
      'Remind.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'scheduleNotification finishes later: await it in an async function',
    ])
  })
})
