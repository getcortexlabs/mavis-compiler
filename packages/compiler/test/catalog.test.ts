import { execFile, spawnSync } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { dartFrontend } from '@getcortexlabs/mavis-compiler-dart'
import { reactFrontend } from '@getcortexlabs/mavis-compiler-react'
import { vueFrontend } from '@getcortexlabs/mavis-compiler-vue'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, describeApp, targets } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const example = join(root, 'examples/catalog')
const app = { ...describeApp('Catalog'), root: 'Catalog' }
const sources = [
  [vueFrontend, 'vue/Catalog.vue'],
  [reactFrontend, 'react/Catalog.tsx'],
  [dartFrontend, 'dart/catalog.dart'],
] as const

for (const [frontend, entry] of sources) {
  it.skipIf(frontend === dartFrontend && !hasDart)(
    `builds the HTTP catalog for all four destinations from ${entry}`,
    { timeout: 120_000 },
    () => {
      const { module, diagnostics } = frontend.lower({ root, files: [join(example, entry)] })
      expect(diagnostics).toEqual([])
      for (const platform of ['mobile', 'desktop'] as const) {
        const swift = targets.swiftui.emit(module, { app, platform })
        expect(swift.diagnostics).toEqual([])
        const all = swift.files.filter(
          (f) => f.path.endsWith('.swift') && !f.path.endsWith('Package.swift'),
        )
        const source = all.find((f) => basename(f.path) === 'Catalog.swift')!.contents
        for (const code of [
          'MvRequest(',
          '.decode([Book].self',
          'SwiftUI.Form',
          'SwiftUI.Section',
          'SwiftUI.ProgressView',
          '.onSubmit',
        ])
          expect(source).toContain(code)
        expect(all.map((f) => f.contents).join('\n')).toContain('price: Double')
        if (hasSwift) {
          const dir = mkdtempSync(join(tmpdir(), 'mavis-http-'))
          try {
            const paths = all.map((f) => {
              const path = join(dir, basename(f.path))
              writeFileSync(path, f.contents)
              return path
            })
            const result = typecheck(paths, platform)
            expect(result.status, result.stderr).toBe(0)
          } finally {
            rmSync(dir, { recursive: true, force: true })
          }
        }
        const kotlin = targets.compose.emit(module, { app, platform })
        expect(kotlin.diagnostics).toEqual([])
        const view = kotlin.files.find((f) => basename(f.path) === 'Catalog.kt')!.contents
        for (const code of [
          'MvRequest(',
          'MvRefresh(',
          'MvProgress(',
          'MvFormInput(',
          'MvSection(',
          'MvForm(',
          'MvCodecs.list(',
        ])
          expect(view).toContain(code)
        expect(
          kotlin.files.some(
            (f) => typeof f.contents === 'string' && f.contents.includes('price: Double'),
          ),
        ).toBe(true)
        expect(
          kotlin.files.find((f) => basename(f.path) === 'build.gradle.kts')!.contents,
        ).toContain('okhttp')
        if (platform === 'mobile')
          expect(
            kotlin.files.find((f) => basename(f.path) === 'AndroidManifest.xml')!.contents,
          ).toContain('android.permission.INTERNET')
      }
    },
  )
}

it(
  'keeps external numbers fractional and generates the secure and keyboard controls',
  { timeout: 60_000 },
  () => {
    const dir = mkdtempSync(join(root, 'node_modules/.mavis-form-'))
    try {
      const entry = join(dir, 'Editor.vue')
      writeFileSync(
        entry,
        `<script setup lang="ts">
import { ref } from 'vue'
const amount = ref(0)\nconst text = ref('')\nconst error = ref('')\nconst loading = ref(false)
</script>
<template><Screen>
  <Request url="https://example.test/value" v-model="amount" @error="error = $event" />
  <Progress v-if="loading" label="Loading" />
  <Form v-else><Section title="Account">
    <Input v-model="text" secure submit-label="send" @submit="loading = true" />
    <Input v-model="text" keyboard="email" :error="error" />
    <Input v-model="text" keyboard="number" />
    <Input v-model="text" keyboard="decimal" />
  </Section></Form>
</Screen></template>`,
      )
      const { module, diagnostics } = vueFrontend.lower({ root, files: [entry] })
      expect(diagnostics).toEqual([])
      expect(module.components[0]!.state.find((s) => s.name === 'amount')!.type.kind).toBe('double')
      const kotlin = targets.compose.emit(module)
      expect(kotlin.diagnostics).toEqual([])
      const view = kotlin.files.find((f) => f.path === 'ui/Editor.kt')!.contents
      for (const value of [
        'KeyboardType.Email',
        'KeyboardType.Number',
        'KeyboardType.Decimal',
        'KeyboardType.Password',
        'ImeAction.Send',
        'MvCodecs.number.decode',
      ])
        expect(view).toContain(value)
      for (const platform of ['mobile', 'desktop'] as const) {
        const apple = targets.swiftui.emit(module, { platform })
        expect(apple.diagnostics).toEqual([])
        const view = apple.files.find((f) => f.path === 'Views/Editor.swift')!.contents
        expect(view).toContain('SwiftUI.SecureField')
        if (platform === 'mobile')
          for (const value of [
            '.keyboardType(.emailAddress)',
            '.keyboardType(.numberPad)',
            '.keyboardType(.decimalPad)',
          ])
            expect(view).toContain(value)
        if (hasSwift) {
          const paths = apple.files.map((f) => {
            const p = join(dir, f.path)
            mkdirSync(dirname(p), { recursive: true })
            writeFileSync(p, f.contents)
            return p
          })
          const result = typecheck(paths, platform)
          expect(result.status, result.stderr).toBe(0)
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

it.each([
  ['<Request url="https://example.test" />', 'typed response'],
  ['<Request method="DELETE" url="https://example.test" />', 'explicit numeric trigger'],
  ['<Request method="PATCH" url="https://example.test" :trigger="1" />', 'JSON body'],
  ['<Request method="DELETE" url="https://example.test" :trigger="1" refreshable />', 'Only a GET'],
  ['<Input v-model="text" keyboard="phone" />', 'keyboard must be written'],
])('diagnoses %s at its source', { timeout: 30_000 }, (part, message) => {
  const dir = mkdtempSync(join(root, 'node_modules/.mavis-request-'))
  try {
    const entry = join(dir, 'Invalid.vue')
    const content = part.startsWith('<Request') ? part + '<Text />' : part
    writeFileSync(
      entry,
      `<script setup lang="ts">\nimport {ref} from 'vue'\nconst text = ref('')\n</script>\n<template>\n<Screen>\n${content}\n</Screen>\n</template>`,
    )
    const { files, diagnostics } = compile({ root, files: [entry] })
    expect(files).toEqual([])
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining(message),
        span: expect.objectContaining({ start: expect.objectContaining({ line: 7 }) }),
      }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it.skipIf(!hasSwift)(
  'exercises generated Swift JSON and latest-request delivery over loopback HTTP',
  { timeout: 90_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mavis-transport-'))
    const methods: string[] = []
    let slow: ServerResponse | undefined
    let barrier: ServerResponse | undefined
    const server = createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://localhost')
      const reply = (value: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(value))
      }
      if (url.pathname === '/slow') {
        slow = res
        barrier?.end()
        return
      }
      if (url.pathname === '/barrier') {
        if (slow) res.end()
        else barrier = res
        return
      }
      if (req.method !== 'GET') {
        methods.push(req.method!)
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        if (
          req.method !== 'DELETE' &&
          JSON.parse(Buffer.concat(chunks).toString()).title !== 'Kindred'
        )
          return reply({}, 400)
        if (req.method === 'PATCH')
          return reply({ message: 'Check fields', errors: { title: ['Required'] } }, 422)
        return reply(undefined, req.method === 'POST' ? 201 : 204)
      }
      if (url.pathname === '/invalid') return reply([{ id: '1', title: 'bad', price: 'Infinity' }])
      if (url.pathname === '/missing') return reply([{ id: '1' }])
      if (url.pathname === '/malformed') {
        res.end('{')
        return
      }
      if (url.pathname === '/empty') return reply(undefined, 204)
      reply([{ id: '1', title: url.searchParams.get('q'), price: 10.25, extra: true }])
      slow?.end('[]')
    })
    try {
      const { files, diagnostics } = compile({
        root,
        files: [join(example, 'vue/Catalog.vue')],
        target: 'swiftui',
        platform: 'desktop',
      })
      expect(diagnostics).toEqual([])
      const paths = files.map((f) => {
        const path = join(dir, basename(f.path))
        writeFileSync(path, f.contents)
        return path
      })
      const binary = join(dir, 'probe')
      await promisify(execFile)('xcrun', [
        '--sdk',
        'macosx',
        'swiftc',
        '-parse-as-library',
        ...paths,
        join(root, 'packages/swiftui/test/native/HTTPProbe.swift'),
        '-o',
        binary,
      ])
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Missing loopback address')
      await promisify(execFile)(binary, [`http://127.0.0.1:${address.port}`], { timeout: 25_000 })
      expect(methods).toEqual(['POST', 'PATCH', 'DELETE'])
    } finally {
      server.closeAllConnections()
      server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
