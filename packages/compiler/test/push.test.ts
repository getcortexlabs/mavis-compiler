import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { App, FirebaseProject, Platform } from '@getcortexlabs/mavis-compiler-ir'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'
import { firebaseProject, readConfig } from '../src/config.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-push-'))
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

const SERVICES = {
  project_info: {
    project_number: '123456789012',
    project_id: 'shop-push',
    storage_bucket: 'shop-push.appspot.com',
  },
  client: [
    {
      client_info: {
        mobilesdk_app_id: '1:123456789012:android:0123456789abcdef',
        android_client_info: { package_name: 'com.example.shop' },
      },
      api_key: [{ current_key: 'AIzaSyExampleExampleExampleExample000' }],
    },
  ],
}

const read = firebaseProject(JSON.stringify(SERVICES))
if (typeof read === 'string') throw new Error(read)
const firebase: FirebaseProject = read

const vue: Record<string, string> = {
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { onLink } from '@getcortexlabs/mavis-compiler/links'
import { requestPushToken } from '@getcortexlabs/mavis-compiler/native'

const path = ref<string[]>([])
const token = ref('')

onLink((url) => {
  if (url.startsWith('shop://item/')) path.value.push(url.split('/').at(-1) ?? '')
})

async function turnOn() {
  const given = await requestPushToken()
  token.value = given ?? 'none'
}
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Shop" />
      <Column>
        <Button text="Turn on notifications" @click="turnOn()" />
        <Text :text="token" />
      </Column>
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
import { requestPushToken } from '@getcortexlabs/mavis-compiler/native'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Shop() {
  const [token, setToken] = useState('')

  async function turnOn() {
    const given = await requestPushToken()
    setToken(given ?? 'none')
  }

  return (
    <Column>
      <Button text="Turn on notifications" onClick={turnOn} />
      <Text>{token}</Text>
    </Column>
  )
}
`,
}

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  {
    dir = project(files),
    platform,
    app = {},
  }: { dir?: string; platform?: Platform; app?: Partial<App> } = {},
) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    ...(platform && { platform }),
    app: {
      name: 'Shop',
      identifier: 'com.example.shop',
      links: { scheme: 'shop' },
      push: { firebase },
      ...app,
    },
  })
}

const file = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

function swiftSources(dir: string, result: ReturnType<typeof build>): string[] {
  return result.files
    .filter(({ path }) => path.endsWith('.swift') && path.includes('Sources/'))
    .map(({ path, contents }) => {
      const written = join(dir, 'out', path)
      mkdirSync(dirname(written), { recursive: true })
      writeFileSync(written, contents)
      return written
    })
}

describe('push notifications', () => {
  it('make an iOS app an Xcode project that registers with APNs', () => {
    const result = build(vue, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Shop.entitlements')).toContain(
      '<key>aps-environment</key>\n    <string>development</string>',
    )
    expect(file(result, 'App/ShopApp.swift')).toContain(
      '@UIApplicationDelegateAdaptor(MvPushDelegate.self) private var delegate',
    )
    const push = file(result, 'Support/MavisPush.swift')
    expect(push).toContain('UIApplication.shared.registerForRemoteNotifications()')
    expect(push).toContain('userInfo["link"] as? String')
    const view = file(result, 'Views/App.swift')
    expect(view).toContain('MvPush.opens { __mvLink in')
    expect(view).toContain('let url = __mvLink')
  })

  it('register an Android app with Firebase, without its Gradle plugin', () => {
    const result = build(vue, 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'build.gradle.kts')).toContain(
      'implementation("com.google.firebase:firebase-messaging:25.0.2")',
    )
    expect(file(result, 'build.gradle.kts')).not.toContain('google-services')
    const values = file(result, 'res/values/firebase.xml')
    expect(values).toContain(
      '<string name="google_app_id" translatable="false">1:123456789012:android:0123456789abcdef</string>',
    )
    expect(values).toContain(
      '<string name="gcm_defaultSenderId" translatable="false">123456789012</string>',
    )
    expect(values).toContain('<string name="project_id" translatable="false">shop-push</string>')
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain(
      '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    )
    expect(manifest).toContain(
      '<service android:name=".platform.MvMessagingService" android:exported="false">',
    )
    expect(manifest).toContain(
      '<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="mavis-notifications" />',
    )
    const activity = file(result, 'MainActivity.kt')
    expect(activity).toContain(
      'if (savedInstanceState == null) MvLinks.open(intent?.data?.toString() ?: intent?.getStringExtra("link"))',
    )
    expect(activity).toContain(
      'MvLinks.open(intent.data?.toString() ?: intent.getStringExtra("link"))',
    )
    const push = file(result, 'platform/MavisPush.kt')
    expect(push).toContain('FirebaseMessaging.getInstance().token.addOnCompleteListener')
    expect(push).toContain('mvAsk(arrayOf("android.permission.POST_NOTIFICATIONS"))')
    expect(file(result, 'ui/App.kt')).toContain('requestPushToken()')
  })

  it('give a desktop no token', () => {
    const kotlin = build(vue, 'App.vue', 'compose', { platform: 'desktop', app: { push: {} } })
    expect(kotlin.diagnostics).toEqual([])
    expect(file(kotlin, 'platform/MavisPush.kt')).toContain(
      'suspend fun requestPushToken(): String? = null',
    )
    expect(file(kotlin, 'build.gradle.kts')).not.toContain('firebase')
    const swift = build(vue, 'App.vue', 'swiftui', { platform: 'desktop' })
    expect(swift.diagnostics).toEqual([])
    expect(file(swift, 'App/ShopApp.swift')).not.toContain('UIApplicationDelegateAdaptor')
  })

  it('leave out what an app that asks for no token would not use', () => {
    const quiet = {
      'App.vue': `<template>
  <Text text="Shop" />
</template>
`,
    }
    const swift = build(quiet, 'App.vue', 'swiftui', { app: { links: undefined } })
    expect(swift.files.some(({ path }) => path.endsWith('.entitlements'))).toBe(false)
    expect(file(swift, 'App/ShopApp.swift')).not.toContain('MvPushDelegate')
    const kotlin = build(quiet, 'App.vue', 'compose', { app: { links: undefined } })
    expect(file(kotlin, 'AndroidManifest.xml')).not.toContain('MvMessagingService')
    expect(kotlin.files.some(({ path }) => path.endsWith('firebase.xml'))).toBe(false)
  })

  it('ask for the Firebase project of the Android app', () => {
    const messages = (result: ReturnType<typeof build>) =>
      result.diagnostics.map(({ message }) => message)
    expect(messages(build(vue, 'App.vue', 'compose', { app: { push: undefined } }))).toEqual([
      'requestPushToken registers with Firebase on Android: give the google-services.json of the Firebase project in mavis.json, as "push": { "firebase": "google-services.json" }',
    ])
    expect(
      messages(build(vue, 'App.vue', 'compose', { app: { identifier: 'com.example.other' } })),
    ).toEqual([
      'The Firebase project shop-push has no Android app com.example.other: add it in the Firebase console, and download its google-services.json again',
    ])
    expect(messages(build(vue, 'App.vue', 'swiftui', { app: { push: undefined } }))).toEqual([])
  })

  it('give a React component the token', () => {
    const result = build(react, 'App.tsx', 'compose', { app: { links: undefined } })
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'ui/App.kt')).toContain('requestPushToken()')
    expect(file(result, 'platform/MavisPush.kt')).toContain('class MvMessagingService')
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 120_000 }, () => {
    for (const [files, entry, platform] of [
      [vue, 'App.vue', 'mobile'],
      [react, 'App.tsx', 'mobile'],
      [vue, 'App.vue', 'desktop'],
    ] as const) {
      const dir = project(files)
      const result = build(files, entry, 'swiftui', {
        dir,
        platform,
        ...(files === react && { app: { links: undefined } }),
      })
      expect(result.diagnostics).toEqual([])
      expect(typecheck(swiftSources(dir, result), platform).stderr).toBe('')
    }
  })
})

describe('the push setting', () => {
  function configured(config: unknown, services?: string) {
    const dir = project({
      'mavis.json': JSON.stringify(config, null, 2),
      ...(services !== undefined && { 'google-services.json': services }),
    })
    return readConfig(dir)
  }

  it('reads the Firebase project from google-services.json', () => {
    const { config, diagnostics } = configured(
      { push: { firebase: 'google-services.json' } },
      JSON.stringify(SERVICES),
    )
    expect(diagnostics).toEqual([])
    expect(config?.push?.firebase).toEqual({
      projectId: 'shop-push',
      projectNumber: '123456789012',
      storageBucket: 'shop-push.appspot.com',
      apps: [
        {
          packageName: 'com.example.shop',
          appId: '1:123456789012:android:0123456789abcdef',
          apiKey: 'AIzaSyExampleExampleExampleExample000',
        },
      ],
    })
  })

  it('says what is wrong with it', () => {
    const said = (config: unknown, services?: string) =>
      configured(config, services).diagnostics.map(({ message }) => message)
    expect(said({ push: true })).toEqual([
      'push is an object, as in { "firebase": "google-services.json" }',
    ])
    expect(said({ push: { apns: 'key.p8' } })).toEqual(['push takes firebase, and not apns'])
    expect(said({ push: { firebase: 'missing.json' } })).toEqual(['missing.json cannot be read'])
    expect(said({ push: { firebase: 'google-services.json' } }, '{')).toEqual([
      'google-services.json is not JSON',
    ])
    expect(said({ push: { firebase: 'google-services.json' } }, '{"client": []}')).toEqual([
      'google-services.json is not the google-services.json that Firebase gives for an Android app',
    ])
  })
})
