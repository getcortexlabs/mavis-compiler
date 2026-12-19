import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { dartFrontend } from '@getcortexlabs/mavis-compiler-dart'
import { reactFrontend } from '@getcortexlabs/mavis-compiler-react'
import { vueFrontend } from '@getcortexlabs/mavis-compiler-vue'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { bundledAssets } from '../src/assets.js'
import { compile, describeApp, targets } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const example = join(root, 'examples/messenger')

for (const [frontend, entry] of [
  [vueFrontend, 'vue/Messenger.vue'],
  [reactFrontend, 'react/Messenger.tsx'],
  [dartFrontend, 'dart/messenger.dart'],
] as const) {
  it.skipIf(frontend === dartFrontend && !hasDart)(
    `builds native Messenger and its two bundled avatars from ${entry}`,
    { timeout: 120000 },
    () => {
      const { module, diagnostics } = frontend.lower({
        root: example,
        files: [join(example, entry)],
      })
      expect(diagnostics).toEqual([])
      const images = bundledAssets(module, example, join(example, entry))
      expect(images.diagnostics).toEqual([])
      const dir = mkdtempSync(join(tmpdir(), 'mavis-messenger-'))
      try {
        for (const platform of ['mobile', 'desktop'] as const) {
          const swift = targets.swiftui.emit(module, { platform, assets: images.assets })
          expect(swift.diagnostics).toEqual([])
          expect(swift.files.filter((f) => f.path.endsWith('.png'))).toHaveLength(2)
          const source = swift.files.find((f) => f.path === 'Views/Messenger.swift')!.contents
          for (const s of [
            'MvAnchoredList(',
            'MvPressStyle()',
            'MvFieldFocus(',
            '.lineLimit(1...4)',
            'MvMaxWidth(fraction: 0.83)',
            '.run(MvRequest.Operation(',
            '.decode([Message].self',
          ])
            expect(source).toContain(s)
          if (hasSwift) {
            const paths = swift.files
              .filter((f) => f.path.endsWith('.swift'))
              .map((f) => {
                const path = join(dir, basename(f.path))
                writeFileSync(path, f.contents)
                return path
              })
            const check = typecheck(paths, platform)
            expect(check.status, check.stderr).toBe(0)
          }
          const kt = targets.compose.emit(module, {
            platform,
            assets: images.assets,
            app: { ...describeApp('Messenger'), root: 'Messenger' },
          })
          expect(kt.diagnostics).toEqual([])
          expect(kt.files.filter((f) => f.path.endsWith('.png'))).toHaveLength(2)
          const code = kt.files.find((f) => basename(f.path) === 'Messenger.kt')!.contents
          for (const s of [
            'MvPressable(',
            'MvAnchoredList(',
            '.mvFocus(',
            '.mvMaxWidth(0.83f)',
            'maxLines = 4',
            '.send(',
            'MvCodecs.list(',
          ])
            expect(code).toContain(s)
          if (platform === 'mobile') {
            const manifest = kt.files.find(
              (f) => basename(f.path) === 'AndroidManifest.xml',
            )!.contents
            expect(manifest).toContain('android.permission.INTERNET')
            expect(manifest).toContain('adjustResize')
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}

it.each([
  [
    '<Pressable accessibility-label="   "><Text/></Pressable>',
    'accessibilityLabel needs some text',
  ],
  ['<List :scroll-to="4"><Text v-for="s in rows" :key="s">{{ s }}</Text></List>', 'same type'],
  [
    '<List scroll-align="center"><Text v-for="s in rows" :key="s">{{ s }}</Text></List>',
    'require scrollTo',
  ],
  ['<TextArea v-model="draft" min-lines="5" max-lines="2"/>', 'minLines cannot exceed'],
  ['<Input v-model="draft" :focused="4"/>', 'focused needs a boolean'],
  ['<Text max-width="110%"/>', 'percentage'],
  ['<Image :src="draft" :assets="rows"/>', 'literal list'],
  ['<Image :src="draft" :assets="[\'./missing.png\']"/>', 'Cannot package ./missing.png'],
])('diagnoses %s at its source', { timeout: 30000 }, (part, message) => {
  const dir = mkdtempSync(join(root, 'node_modules/.mavis-interaction-')),
    entry = join(dir, 'Invalid.vue')
  try {
    writeFileSync(
      entry,
      `<script setup lang="ts">\nimport {ref} from 'vue'\nconst draft=ref(''); const rows=ref(['a'])\n</script>\n<template>\n${part}\n</template>`,
    )
    const result = compile({ root, files: [entry] })
    expect(result.files).toEqual([])
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining(message),
        span: expect.objectContaining({ start: expect.objectContaining({ line: 6 }) }),
      }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it(
  'runs GET, POST, PATCH and DELETE from component methods, independent of a Screen',
  { timeout: 60000 },
  () => {
    const dir = mkdtempSync(join(root, 'node_modules/.mavis-http-call-')),
      entry = join(dir, 'Editor.tsx')
    try {
      writeFileSync(
        entry,
        `import {useState} from 'react'
import {request as send} from '@getcortexlabs/mavis-compiler/http'
import {Button} from '@getcortexlabs/mavis-compiler-react/ui'
interface Draft { amount: number }
export default function Editor() {
  const [draft,setDraft]=useState<Draft>({amount:0})
  const [error,setError]=useState('')
  function save(url:string) {
    send<Draft>(url,{onData:setDraft, onError:setError})
    send<Draft>(url,{method:'POST',body:draft,onData:setDraft})
    send(url,{method:'PATCH',body:draft,onFieldError:(field,message)=>setError(field+message)})
    send(url,{method:'DELETE',onSuccess:()=>setError('')})
  }
  return <Button text={error} onClick={()=>save('https://example.test/items')}/>
}`,
      )
      const { module, diagnostics } = reactFrontend.lower({ root, files: [entry] })
      expect(diagnostics).toEqual([])
      const a = targets.swiftui.emit(module),
        k = targets.compose.emit(module)
      expect([...a.diagnostics, ...k.diagnostics]).toEqual([])
      const sw = a.files.find((f) => f.path === 'Views/Editor.swift')!.contents,
        kt = k.files.find((f) => f.path === 'ui/Editor.kt')!.contents
      expect(sw.match(/\.run\(MvRequest\.Operation\(/g)).toHaveLength(4)
      expect(kt.match(/\.send\(/g)).toHaveLength(4)
      expect(sw).toContain('amount: Double')
      if (hasSwift) {
        const paths = a.files
          .filter((f) => f.path.endsWith('.swift'))
          .map((f) => {
            const path = join(dir, f.path)
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, f.contents)
            return path
          })
        const check = typecheck(paths, 'desktop')
        expect(check.status, check.stderr).toBe(0)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

it(
  'keeps the explicitly requested wire model when a TypeScript callback accepts fewer fields',
  { timeout: 30000 },
  () => {
    const dir = mkdtempSync(join(root, 'node_modules/.mavis-wire-model-')),
      entry = join(dir, 'Wire.vue')
    try {
      writeFileSync(
        entry,
        `<script setup lang="ts">
import * as net from '@getcortexlabs/mavis-compiler/http'
interface Summary { title: string }
interface Book { title: string; price: number }
function read(value: Summary) {}
function load() { net.request<Book>('https://example.test/book', {onData: read}) }
</script><template><Button @click="load">Load</Button></template>`,
      )
      const result = compile({ root, files: [entry] })
      expect(result.files).toEqual([])
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          code: 'invalid-request',
          message: expect.stringContaining('declared response model'),
        }),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
