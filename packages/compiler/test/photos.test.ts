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

const PHOTOS = `<script setup lang="ts">
import { ref } from 'vue'
import { pickPhoto, takePhoto } from '@getcortexlabs/mavis-compiler/native'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'

interface Caption {
  caption: string
}

interface Uploaded {
  size: number
}

const photo = ref('')
const status = ref('')

async function choose() {
  const chosen = await pickPhoto()
  if (chosen !== null) photo.value = chosen
}

async function take() {
  const taken = await takePhoto('Takes a photo to upload')
  if (taken !== null) photo.value = taken
}

async function upload() {
  const fields: Caption = { caption: 'Tea' }
  const sent = await fetchJson<Uploaded>('https://example.com/upload', {
    method: 'POST',
    body: fields,
    files: { photo: photo.value },
  })
  status.value = \`\${sent.size}\`
}

async function send() {
  await fetchJson('https://example.com/photos', { method: 'POST', files: { photo: photo.value } })
}
</script>

<template>
  <Column>
    <Text :text="status" />
    <Image v-if="photo !== ''" :src="photo" />
    <Button text="Choose" @click="choose" />
    <Button text="Take" @click="take" />
    <Button text="Upload" @click="upload" />
    <Button text="Send" @click="send" />
  </Column>
</template>
`

function build(source: string, target: Target, platform: Platform = 'mobile') {
  const dir = mkdtempSync(join(root, '.mavis-photos-'))
  made.push(dir)
  writeFileSync(join(dir, 'Photos.vue'), source)
  const result = compile({
    root: dir,
    files: [join(dir, 'Photos.vue')],
    target,
    platform,
    app: { name: 'Photos', identifier: 'com.example.photos' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('photos', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'chooses, takes and uploads them on SwiftUI for %s',
    { timeout: 120_000 },
    (platform) => {
      const { dir, result } = build(PHOTOS, 'swiftui', platform)
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Photos.swift')
      expect(view).toContain('let chosen = await pickPhoto()')
      expect(view).toContain('let taken = await takePhoto(reason: "Takes a photo to upload")')
      expect(view).toContain(
        'body: try Foundation.JSONEncoder().encode(fields), files: MvMap<String>([("photo", photo)]).entries)',
      )
      expect(view).toContain('body: nil, files: MvMap<String>([("photo", photo)]).entries)')
      const pickers = file(result, 'Support/MvPhotos.swift')
      expect(pickers).toContain('PHPickerViewController')
      expect(pickers).toContain('NSOpenPanel')
      expect(file(result, 'Support/MvRequest.swift')).toContain('multipart/form-data; boundary=')
      if (platform === 'mobile')
        expect(file(result, 'Package.swift')).toContain(
          '.camera(purposeString: "Takes a photo to upload")',
        )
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

  it('chooses them with the photo picker on Android, and takes them with the camera app', () => {
    const { result } = build(PHOTOS, 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'ui/Photos.kt')
    expect(view).toContain('pickPhoto()')
    expect(view).toContain('takePhoto("Takes a photo to upload")')
    expect(view).toContain('files = mapOf<String, String>("photo" to this@PhotosState.photo)')
    const pickers = file(result, 'platform/MavisPhotos.kt')
    expect(pickers).toMatch(/^package com\.example\.photos\.platform$/m)
    expect(pickers).toContain('ActivityResultContracts.PickVisualMedia()')
    expect(pickers).toContain('ActivityResultContracts.TakePicture()')
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain('android:authorities="${applicationId}.mavis.photos"')
    expect(manifest).toContain('android.permission.CAMERA')
    expect(file(result, 'res/xml/mavis_photo_paths.xml')).toContain(
      '<cache-path name="mavis-photos" path="mavis-photos/" />',
    )
    expect(file(result, 'data/Http.kt')).toContain('MultipartBody.Builder()')
  })

  it('chooses them with a file dialog on the desktop', () => {
    const { result } = build(PHOTOS, 'compose', 'desktop')
    expect(result.diagnostics).toEqual([])
    const pickers = file(result, 'platform/MavisPhotos.kt')
    expect(pickers).toContain('FileDialog(')
    expect(pickers).toContain('suspend fun takePhoto(reason: String): String? = null')
  })

  it('lets a debug build reach a server on the computer over plain HTTP', () => {
    const { result } = build(PHOTOS, 'compose')
    expect(file(result, 'src/debug/AndroidManifest.xml')).toContain(
      'android:networkSecurityConfig="@xml/mavis_debug_network"',
    )
    expect(file(result, 'src/debug/res/xml/mavis_debug_network.xml')).toContain(
      '<domain includeSubdomains="false">10.0.2.2</domain>',
    )
  })

  it.each([
    [
      'a reason that is not a literal',
      `const why = ref('Takes it')
async function take() {
  await takePhoto(why.value)
}`,
      "Give takePhoto the reason iOS shows when it asks for the camera, as a literal: takePhoto('Takes the photo of your profile')",
    ],
    [
      'files on a GET',
      `async function take() {
  await fetchJson<number>('https://example.com', { files: { photo: 'file:///a.jpg' } })
}`,
      "Property 'method' is missing",
    ],
    [
      'files that are not a record of texts',
      `const count = ref(1)
async function take() {
  await fetchJson('https://example.com', { method: 'POST', files: { photo: count.value } })
}`,
      "TS2322: Type 'number' is not assignable to type 'string'.",
    ],
  ])('refuses %s', (_, script, message) => {
    const { result } = build(
      `<script setup lang="ts">
import { ref } from 'vue'
import { takePhoto } from '@getcortexlabs/mavis-compiler/native'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
${script}
</script>

<template>
  <Button text="Take" @click="take" />
</template>
`,
      'swiftui',
    )
    expect(messages(result).join('\n')).toContain(message)
  })
})
