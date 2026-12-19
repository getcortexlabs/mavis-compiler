import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-login-'))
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

function build(dir: string, entry: string, target: Target) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Account', identifier: 'com.example.account' },
  })
}

const text = (result: ReturnType<typeof build>) =>
  result.files.map(({ contents }) => contents).join('\n')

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

const account = `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson, request } from '@getcortexlabs/mavis-compiler/http'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

interface Credentials {
  email: string
  password: string
}

interface Session {
  token: string
}

interface Profile {
  name: string
}

const token = ref(stored('token', '', { secure: true }))
const theme = ref(stored('theme', 'light', { secure: false }))
const email = ref('')
const password = ref('')
const name = ref('')
const problem = ref('')

function auth(): Record<string, string> {
  return { Authorization: \`Bearer \${token.value}\` }
}

async function login() {
  const credentials: Credentials = { email: email.value, password: password.value }
  const session = await fetchJson<Session>('https://example.com/login', {
    method: 'POST',
    body: credentials,
    headers: { 'X-Client': 'mavis', 'Accept-Language': 'pt-BR' },
  })
  token.value = session.token
  const me = await fetchJson<Profile>('https://example.com/me', { headers: auth() })
  name.value = me.name
}

async function logout() {
  await fetchJson('https://example.com/logout', { method: 'DELETE', headers: auth() })
  token.value = ''
}

function refresh() {
  request<Profile>('https://example.com/me', {
    headers: auth(),
    onData: (profile) => {
      name.value = profile.name
    },
    onError: (message) => {
      problem.value = message
    },
  })
}
</script>

<template>
  <Column>
    <Input v-model="email" placeholder="Email" />
    <Input v-model="password" placeholder="Password" />
    <Text :text="name + problem + theme" />
    <Button text="Log in" @click="login" />
    <Button text="Refresh" @click="refresh" />
    <Button text="Log out" @click="logout" />
  </Column>
</template>
`

const session = `import { useState } from 'react'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Profile {
  name: string
}

export default function Session() {
  const [token, setToken] = useState(stored('token', 'demo', { secure: true }))
  const [name, setName] = useState('')
  async function load() {
    const me = await fetchJson<Profile>('https://example.com/me', {
      headers: { Authorization: \`Bearer \${token}\` },
    })
    setName(me.name)
    setToken(token + '!')
  }
  return (
    <Column>
      <Text>{name}</Text>
      <Button onClick={load}>Load</Button>
    </Column>
  )
}
`

describe('headers and secure storage', () => {
  it('writes them in Swift', () => {
    const result = build(project({ 'Account.vue': account }), 'Account.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = text(result)
    expect(swift).toContain('MavisStorage.read("token", secure: true, default: "")')
    expect(swift).toContain('MavisStorage.read("theme", default: "light")')
    expect(swift).toContain('headers: auth().entries')
    expect(swift).toContain('kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly')
  })

  it('writes them in Kotlin', () => {
    const result = build(project({ 'Account.vue': account }), 'Account.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = text(result)
    expect(kotlin).toContain('__mvStore.read("token", MvCodecs.string, secure = true)')
    expect(kotlin).toContain('headers = this.auth(),')
    expect(kotlin).toContain('KeyGenParameterSpec.Builder')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project({ 'Account.vue': account })
    const result = build(dir, 'Account.vue', 'swiftui')
    expect(typecheck(swiftSources(dir, result)).stderr).toBe('')
  })

  it.skipIf(!hasSwift)('type-checks the React one in Swift', { timeout: 120_000 }, () => {
    const dir = project({ 'Session.tsx': session })
    const result = build(dir, 'Session.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(typecheck(swiftSources(dir, result)).stderr).toBe('')
  })

  it('refuses headers that are not texts and options of stored it cannot see', () => {
    const refused = (body: string) =>
      build(
        project({
          'Odd.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
${body}
</script>

<template>
  <Column />
</template>
`,
        }),
        'Odd.vue',
        'swiftui',
      ).diagnostics.map(({ message }) => message)
    expect(refused("const token = ref(stored('token', '', { secure: 1 > 0 }))")).toEqual([
      'Write the options of stored as { secure: true }',
    ])
    expect(
      refused(
        "type Auth = { Authorization: string }\nasync function load() {\n  const auth: Auth = { Authorization: 'Bearer' }\n  await fetchJson('https://example.com', { headers: auth })\n}",
      ),
    ).toEqual(['headers is a record of texts, as { Authorization: `Bearer ${token}` }'])
  })
})
