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

const AUTH = `<script setup lang="ts">
import { ref } from 'vue'
import { authenticate, signInWithApple, signInWithGoogle } from '@getcortexlabs/mavis-compiler/native'

const result = ref('')

async function provider() {
  result.value = (await authenticate('https://id.example.com/authorize', 'myapp')) ?? 'Cancelled'
}

async function apple() {
  result.value = (await signInWithApple()) ?? 'None'
}

async function google() {
  result.value = (await signInWithGoogle('ios.apps.googleusercontent.com', 'web.apps.googleusercontent.com')) ?? 'None'
}
</script>

<template>
  <Column>
    <Text :text="result" />
    <Button text="Sign in" @click="provider" />
    <Button text="Apple" @click="apple" />
    <Button text="Google" @click="google" />
  </Column>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-signin-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Auth', identifier: 'com.example.auth' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('signing in', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'opens sessions of AuthenticationServices on SwiftUI for %s',
    { timeout: 120_000 },
    (platform) => {
      const { dir, result } = build({ 'Auth.vue': AUTH }, 'Auth.vue', 'swiftui', platform)
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Auth.swift')
      expect(view).toContain(
        'await authenticate(url: "https://id.example.com/authorize", callbackScheme: "myapp")',
      )
      expect(view).toContain('await signInWithApple()')
      expect(file(result, 'Support/MvSignIn.swift')).toContain('ASWebAuthenticationSession')
      if (platform === 'mobile')
        expect(file(result, 'Auth.entitlements')).toContain('com.apple.developer.applesignin')
      if (hasSwift) {
        const paths = result.files
          .filter(({ path }) => path.endsWith('.swift') && /(Sources|Auth)\//.test(path))
          .filter(({ path }) => !path.endsWith('Package.swift'))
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

  it('comes back to the app on Android through the scheme of the redirect', () => {
    const { result } = build({ 'Auth.vue': AUTH }, 'Auth.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'platform/MavisAuth.kt')).toContain('CustomTabsIntent')
    expect(file(result, 'platform/MavisGoogle.kt')).toContain('GetGoogleIdOption')
    expect(file(result, 'platform/MavisSignIn.kt')).toContain(
      'suspend fun signInWithApple(): String? = null',
    )
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain('<data android:scheme="myapp" />')
    expect(manifest).toContain('android:launchMode="singleTask"')
    expect(file(result, 'MainActivity.kt')).toContain('if (MvAuth.received(intent)) return')
    const gradle = file(result, 'build.gradle.kts')
    expect(gradle).toContain('androidx.browser:browser:')
    expect(gradle).toContain('com.google.android.libraries.identity.googleid:googleid:')
  })

  it('signs in with none on the desktop with Compose', () => {
    const { result } = build({ 'Auth.vue': AUTH }, 'Auth.vue', 'compose', 'desktop')
    expect(result.diagnostics).toEqual([])
    const signIn = file(result, 'platform/MavisSignIn.kt')
    for (const name of ['authenticate', 'signInWithApple', 'signInWithGoogle'])
      expect(signIn).toContain(`suspend fun ${name}(`)
  })

  it('refuses a scheme that is not a literal', () => {
    const { result } = build(
      { 'Auth.vue': AUTH.replace("'myapp')", 'result.value)') },
      'Auth.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      "Give authenticate the scheme of the link it comes back to, as a literal in lowercase: authenticate(url, 'myapp')",
    ])
  })
})
