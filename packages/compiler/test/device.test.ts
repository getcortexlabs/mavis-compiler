import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-device-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(files: Record<string, string>, entry: string, target: Target, dir = project(files)) {
  return compile({ root: dir, files: [join(dir, entry)], target })
}

const file = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

const VUE = `<script setup lang="ts">
import { ref } from 'vue'
import {
  confirmWithBiometrics,
  copyToClipboard,
  currentLocation,
  haptic,
  openUrl,
  readClipboard,
  share,
  showToast,
} from '@getcortexlabs/mavis-compiler/native'

const where = ref('')
const pasted = ref('')
const unlocked = ref(false)

async function locate() {
  const place = await currentLocation('Finds the stores near you')
  if (place) where.value = \`\${place[0] ?? 0}, \${place[1] ?? 0}\`
}

async function unlock() {
  unlocked.value = await confirmWithBiometrics('Shows your balance')
  haptic(unlocked.value ? 'success' : 'error')
}

async function paste() {
  pasted.value = (await readClipboard()) ?? ''
}

async function visit() {
  const opened = await openUrl('https://example.com')
  if (!opened) showToast('Could not open the page')
}

function copy() {
  copyToClipboard(where.value)
  showToast('Copied')
}
</script>

<template>
  <Column>
    <Button @click="locate">Locate</Button>
    <Button @click="unlock">Unlock</Button>
    <Button @click="paste">Paste</Button>
    <Button @click="visit">Visit</Button>
    <Button @click="copy">Copy</Button>
    <Button @click="share(where)">Share</Button>
    <Text>{{ where }} {{ pasted }} {{ unlocked }}</Text>
  </Column>
</template>
`

const REACT = `import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import {
  confirmWithBiometrics,
  copyToClipboard,
  currentLocation,
  haptic,
  openUrl,
  readClipboard,
  share,
  showToast,
} from '@getcortexlabs/mavis-compiler/native'

export default function App() {
  const [where, setWhere] = useState('')
  const [pasted, setPasted] = useState('')
  const [unlocked, setUnlocked] = useState(false)

  async function locate() {
    const place = await currentLocation('Finds the stores near you')
    if (place) setWhere(\`\${place[0] ?? 0}, \${place[1] ?? 0}\`)
  }

  async function unlock() {
    const passed = await confirmWithBiometrics('Shows your balance')
    setUnlocked(passed)
    haptic(passed ? 'success' : 'error')
  }

  async function paste() {
    setPasted((await readClipboard()) ?? '')
  }

  async function visit() {
    const opened = await openUrl('https://example.com')
    if (!opened) showToast('Could not open the page')
  }

  function copy() {
    copyToClipboard(where)
    showToast('Copied')
  }

  return (
    <Column>
      <Button onClick={locate}>Locate</Button>
      <Button onClick={unlock}>Unlock</Button>
      <Button onClick={paste}>Paste</Button>
      <Button onClick={visit}>Visit</Button>
      <Button onClick={copy}>Copy</Button>
      <Button onClick={() => share(where)}>Share</Button>
      <Text>{where + ' ' + pasted + ' ' + unlocked}</Text>
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

class App extends Component {
  String where = '';
  String pasted = '';
  bool unlocked = false;

  Future<void> locate() async {
    final place = await currentLocation('Finds the stores near you');
    if (place != null) where = '\${numberText(place[0])}, \${numberText(place[1])}';
  }

  Future<void> unlock() async {
    unlocked = await confirmWithBiometrics('Shows your balance');
    haptic(unlocked ? 'success' : 'error');
  }

  Future<void> paste() async {
    pasted = await readClipboard() ?? '';
  }

  Future<void> visit() async {
    final opened = await openUrl('https://example.com');
    if (!opened) showToast('Could not open the page');
  }

  void copy() {
    copyToClipboard(where);
    showToast('Copied');
  }

  @override
  View build() => Column(children: [
    Button('Locate', onClick: locate),
    Button('Unlock', onClick: unlock),
    Button('Paste', onClick: paste),
    Button('Visit', onClick: visit),
    Button('Copy', onClick: copy),
    Button('Share', onClick: () => share(where)),
    Text('\$where \$pasted \$unlocked'),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT }, 'App.tsx'],
  ['Dart', { 'app.dart': DART }, 'app.dart'],
] as const

const app = { name: 'Device', identifier: 'com.example.device' }

describe('device APIs', () => {
  it.each(SOURCES)('in SwiftUI from %s', { timeout: 60_000 }, (_, files, entry) => {
    const dir = project(files)
    const result = compile({ root: dir, files: [join(dir, entry)], target: 'swiftui', app })
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('await currentLocation(reason: "Finds the stores near you")')
    expect(swift).toContain('await confirmWithBiometrics(reason: "Shows your balance")')
    expect(swift).toMatch(/haptic\(kind: /)
    expect(swift).toContain('await readClipboard()')
    expect(swift).toContain('await openUrl(url: "https://example.com")')
    expect(swift).toContain('showToast(message: "Copied")')
    expect(swift).toMatch(/copyToClipboard\(text: /)
    expect(swift).toMatch(/share\(text: /)
    expect(file(result, 'MvDevice.swift')).toContain('final class MvLocator')
    expect(file(result, 'App/DeviceApp.swift')).toContain(
      '.overlay(alignment: .bottom) { MvToastHost() }',
    )
    const manifest = file(result, 'Package.swift')
    expect(manifest).toContain('.locationWhenInUse(purposeString: "Finds the stores near you")')
    expect(manifest).toContain('.faceID(purposeString: "Shows your balance")')
  })

  it.each(SOURCES)('in Compose from %s', { timeout: 60_000 }, (_, files, entry) => {
    const dir = project(files)
    const result = compile({ root: dir, files: [join(dir, entry)], target: 'compose', app })
    expect(result.diagnostics).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('currentLocation("Finds the stores near you")')
    expect(kotlin).toContain('confirmWithBiometrics("Shows your balance")')
    expect(kotlin).toContain('openUrl("https://example.com")')
    expect(kotlin).toContain('showToast("Copied")')
    expect(file(result, 'platform/MavisDevice.kt')).toContain('Toast.makeText(context, message')
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain('android.permission.ACCESS_FINE_LOCATION')
    expect(manifest).toContain('android.permission.USE_BIOMETRIC')
  })

  it('shows toasts over the window of a desktop app', () => {
    const dir = project({ 'App.vue': VUE })
    const result = compile({
      root: dir,
      files: [join(dir, 'App.vue')],
      target: 'compose',
      platform: 'desktop',
      app,
    })
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Main.kt')).toContain('.platform.MvToastHost() }')
    expect(file(result, 'platform/MavisDevice.kt')).toContain('fun MvToastHost()')
  })

  it('asks for the reason as a literal', () => {
    const result = build(
      {
        'App.vue': `<script setup lang="ts">
import { currentLocation } from '@getcortexlabs/mavis-compiler/native'

async function locate() {
  const why = 'Finds you'
  await currentLocation(why)
}
</script>

<template>
  <Button @click="locate">Locate</Button>
</template>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([
      "Give currentLocation the reason iOS shows when it asks, as a literal: currentLocation('Finds the stores near you')",
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 180_000 }, () => {
    for (const platform of ['mobile', 'desktop'] as const) {
      const dir = project({ 'App.vue': VUE })
      const result = compile({
        root: dir,
        files: [join(dir, 'App.vue')],
        target: 'swiftui',
        platform,
      })
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift'))
        .map(({ path, contents }) => {
          const written = join(dir, 'out', path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths, platform).stderr).toBe('')
    }
  })
})
