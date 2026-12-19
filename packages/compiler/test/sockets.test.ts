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

const CHAT = `<script setup lang="ts">
import { computed, ref } from 'vue'

const status = ref('')
const last = ref('')
const outgoing = ref('')
const sends = ref(0)
const headers = computed((): Record<string, string> => ({ Authorization: 'Bearer tea' }))

function send() {
  outgoing.value = 'hello'
  sends.value++
}
</script>

<template>
  <Screen>
    <Socket
      url="wss://chat.example.com/room"
      :headers="headers"
      :send="outgoing"
      :trigger="sends"
      @open="status = 'Open'"
      @message="(text) => (last = text)"
      @close="status = 'Closed'"
      @error="(message) => (status = message)"
    />
    <Column>
      <Text :text="status" />
      <Text :text="last" />
      <Button text="Send" @click="send" />
    </Column>
  </Screen>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-sockets-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Chat', identifier: 'com.example.chat' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('sockets', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'keep a WebSocket open on SwiftUI for %s',
    { timeout: 120_000 },
    (platform) => {
      const { dir, result } = build({ 'Chat.vue': CHAT }, 'Chat.vue', 'swiftui', platform)
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Chat.swift')
      expect(view).toContain('.modifier(MvSocket(')
      expect(view).toContain('url: "wss://chat.example.com/room",')
      expect(view).toContain('headers: headers.entries,')
      expect(view).toContain('sending: outgoing, trigger: Double(sends),')
      expect(view).toContain('message: { text in\n                last = text')
      expect(view).toContain('error: { message in\n                status = message')
      expect(file(result, 'Support/MvSocket.swift')).toContain('URLSessionWebSocketDelegate')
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

  it('keeps one open on Compose with OkHttp', () => {
    const { result } = build({ 'Chat.vue': CHAT }, 'Chat.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'ui/Chat.kt')
    expect(view).toContain('MvSocket(\n')
    expect(view).toContain('"wss://chat.example.com/room",')
    expect(view).toContain('sending = ')
    expect(view).toContain('message = mvEvent@{ text ->')
    expect(file(result, 'data/Socket.kt')).toContain('socketClient.newWebSocket(request')
    expect(file(result, 'AndroidManifest.xml')).toContain('android.permission.INTERNET')
  })

  it('is the same in React', () => {
    const { result } = build(
      {
        'Chat.tsx': `import { useState } from 'react'
import { Screen, Socket, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Chat() {
  const [last, setLast] = useState('')
  return (
    <Screen>
      <Socket url="wss://chat.example.com/room" onMessage={(text) => setLast(text)} />
      <Text text={last} />
    </Screen>
  )
}
`,
      },
      'Chat.tsx',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Views/Chat.swift')).toContain('message: { text in')
  })

  it.each([
    [
      'a URL that is not ws:// or wss://',
      'url="https://chat.example.com"',
      'A Socket connects to a ws:// or wss:// URL',
    ],
    [
      'a send with no trigger',
      'url="wss://chat.example.com" send="hello"',
      'A Socket sends each time its trigger changes: give it a trigger',
    ],
  ])('refuses %s', (_, attributes, message) => {
    const { result } = build(
      {
        'Chat.vue': `<template>
  <Screen>
    <Socket ${attributes} />
    <Text text="Chat" />
  </Screen>
</template>
`,
      },
      'Chat.vue',
      'swiftui',
    )
    expect(messages(result).join('\n')).toContain(message)
  })
})
