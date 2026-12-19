import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hasManifestAPI,
  hasSwift,
  typecheck,
  typecheckManifest,
} from '../../../test/support/swift.js'
import { hasDart } from '../../../test/support/dart.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-natives-'))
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

const declaration = `import { nativeFunction, nativeView } from '@getcortexlabs/mavis-compiler/native'

export const MapView = nativeView<{
  latitude: number
  longitude: number
  zoom?: number
  onPinTap?: (id: string) => void
}>()

export const vibrate = nativeFunction<(strength: number) => void>()
export const greeting = nativeFunction<(name: string) => string>()
`

const swift = `import SwiftUI

struct MapView: View {
    let latitude: Double
    let longitude: Double
    var zoom: Double = 12
    var onPinTap: ((String) -> Void)? = nil

    var body: some View {
        Text("\\(latitude), \\(longitude) at \\(zoom)").onTapGesture { onPinTap?("center") }
    }
}

func vibrate(strength: Double) {}

func greeting(name: String) -> String { name.isEmpty ? "Tap the map" : name }
`

const kotlin = `package anywhere

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

@Composable
fun MapView(
    latitude: Double,
    longitude: Double,
    zoom: Double? = null,
    onPinTap: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    BasicText("$latitude, $longitude", modifier)
}

fun vibrate(strength: Double) {}

fun greeting(name: String): String = name
`

const sources = {
  'App.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { MapView, greeting, vibrate } from './native/maps'
const place = ref('')
const zoom = ref(3)
function tapped(id: string) {
  place.value = id
  vibrate(1)
}
</script>
<template>
  <Column>
    <Text>{{ greeting(place) }}</Text>
    <MapView :latitude="-23.5" :longitude="-46.6" :zoom="zoom" @pin-tap="tapped" />
    <Button @click="vibrate(0.5)">Buzz</Button>
  </Column>
</template>`,
  'App.tsx': `import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { MapView, greeting, vibrate } from './native/maps'

export default function App() {
  const [place, setPlace] = useState('')
  const [zoom] = useState(3)
  function tapped(id: string) {
    setPlace(id)
    vibrate(1)
  }
  return (
    <Column>
      <Text>{greeting(place)}</Text>
      <MapView latitude={-23.5} longitude={-46.6} zoom={zoom} onPinTap={tapped} />
      <Button onClick={() => vibrate(0.5)}>Buzz</Button>
    </Column>
  )
}`,
}

function build(dir: string, entry: string, target: Target, platform?: 'desktop') {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    ...(platform && { platform }),
    app: { name: 'Maps', identifier: 'com.example.maps' },
  })
}

const file = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

describe.each(Object.entries(sources))('natives shown and called from %s', (entry, source) => {
  const files = {
    [entry]: source,
    'native/maps.ts': declaration,
    'native/maps.swift': swift,
    'native/maps.kt': kotlin,
  }

  it(
    'calls each native directly in Swift, beside the Swift written for it',
    { timeout: 120_000 },
    () => {
      const dir = project(files)
      const result = build(dir, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      expect(file(result, 'Sources/Native/maps.swift')).toBe(swift)
      const view = file(result, 'Sources/Views/App.swift')
      expect(view).toContain('Text(verbatim: greeting(name: place))')
      expect(view).toContain(`            MapView(
                latitude: -23.5,
                longitude: -46.6,
                zoom: Double(zoom),
                onPinTap: { id in
                    tapped(id)
                }
            )`)
      expect(view).toContain('vibrate(strength: 0.5)')
      expect(view).toContain('vibrate(strength: 1.0)')
    },
  )

  it.skipIf(!hasSwift)('type-checks with the Swift written for it', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, entry, 'swiftui')
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    const checked = typecheck(paths)
    expect(checked.stderr).toBe('')
    expect(checked.status).toBe(0)
  })

  it(
    'calls each native directly in Kotlin, in the platform package of the app',
    { timeout: 120_000 },
    () => {
      const dir = project(files)
      const result = build(dir, entry, 'compose')
      expect(result.diagnostics).toEqual([])
      const written = file(result, '/com/example/maps/platform/maps.kt')
      expect(written.split('\n').slice(0, 3)).toEqual([
        'package com.example.maps.platform',
        '',
        'import androidx.compose.foundation.text.BasicText',
      ])
      const view = file(result, '/com/example/maps/ui/App.kt')
      expect(view).toContain('import com.example.maps.platform.*')
      expect(view).toContain(`        MapView(
            latitude = -23.5,
            longitude = -46.6,
            zoom = __mvState.zoom.toDouble(),
            onPinTap = mvHandler@{ id ->
                __mvState.tapped(id)
            },
            modifier = Modifier,
        )`)
      expect(view).toContain('vibrate(1.0)')
      expect(view).toContain('greeting(__mvState.place)')
    },
  )
})

describe('the files that implement natives', { timeout: 120_000 }, () => {
  const app = (extra: Record<string, string>) =>
    project({ 'App.vue': sources['App.vue'], 'native/maps.ts': declaration, ...extra })

  it('says which file is missing for a target', () => {
    const dir = app({ 'native/maps.kt': kotlin })
    const messages = build(dir, 'App.vue', 'swiftui').diagnostics.map(
      ({ code, message }) => `${code}: ${message}`,
    )
    expect(messages).toEqual([
      'missing-native: native/maps.swift was not found: it writes MapView, greeting, vibrate in Swift',
    ])
  })

  it('says how to write a native that its file does not declare', () => {
    const dir = app({ 'native/maps.swift': 'import SwiftUI\n', 'native/maps.kt': '' })
    const swiftMessages = build(dir, 'App.vue', 'swiftui').diagnostics.map(({ message }) => message)
    expect(swiftMessages).toEqual([
      'native/maps.swift has no MapView: write struct MapView: View { let latitude: Double; let longitude: Double; var zoom: Double = …; var onPinTap: ((String) -> Void)? = nil }',
      'native/maps.swift has no vibrate: write func vibrate(strength: Double)',
      'native/maps.swift has no greeting: write func greeting(name: String) -> String',
    ])
    const kotlinMessages = build(dir, 'App.vue', 'compose').diagnostics.map(
      ({ message }) => message,
    )
    expect(kotlinMessages[0]).toBe(
      'native/maps.kt has no MapView: write @Composable fun MapView(latitude: Double, longitude: Double, zoom: Double? = null, onPinTap: ((String) -> Unit)? = null, modifier: Modifier = Modifier)',
    )
  })

  it('takes the Kotlin written for one platform over the one written for both', () => {
    const desktop = kotlin.replace('BasicText("$latitude', 'BasicText("desktop $latitude')
    const dir = app({ 'native/maps.kt': kotlin, 'native/maps.desktop.kt': desktop })
    const android = file(build(dir, 'App.vue', 'compose'), '/platform/maps.kt')
    const onDesktop = file(build(dir, 'App.vue', 'compose', 'desktop'), '/platform/maps.kt')
    expect(android).not.toContain('desktop $latitude')
    expect(onDesktop).toContain('desktop $latitude')
  })

  it('refuses what it cannot carry across to the native code', () => {
    const dir = project({
      'App.vue': `<script setup lang="ts">
import { scan, badView } from './native/later'
function go() { scan() }
</script>
<template><Button @click="go()">Scan</Button></template>`,
      'native/later.ts': `import { nativeFunction, nativeView } from '@getcortexlabs/mavis-compiler/native'
export const scan = nativeFunction<() => Promise<string>>()
export const badView = nativeView<{ title: string }>()
`,
    })
    const messages = build(dir, 'App.vue', 'swiftui').diagnostics.map(
      ({ code, message }) => `${code}: ${message}`,
    )
    expect(messages).toEqual([
      'unsupported-expression: scan finishes later: await it in an async function',
      'unsupported-name: badView cannot name a native view: it has to start with a capital letter',
    ])
  })

  it('lets an optional prop be left out, and asks for a required one', () => {
    const dir = app({ 'native/maps.swift': swift })
    const entry = join(dir, 'Partial.vue')
    writeFileSync(
      entry,
      `<script setup lang="ts">
import { MapView } from './native/maps'
</script>
<template><Column><MapView :longitude="1" /><MapView :latitude="1" :longitude="2" /></Column></template>`,
    )
    const messages = compile({ root: dir, files: [entry] }).diagnostics.map(
      ({ code, message }) => `${code}: ${message}`,
    )
    expect(messages).toEqual(['missing-prop: MapView needs latitude'])
  })
})

describe('the slots of a native view', { timeout: 120_000 }, () => {
  const card = `import { nativeView, type Slot } from '@getcortexlabs/mavis-compiler/native'

export const Card = nativeView<{
  title: string
  header?: Slot
  children?: Slot
}>()
`
  const cardSwift = `import SwiftUI

struct Card<Header: View, Content: View>: View {
    let title: String
    @ViewBuilder let header: () -> Header
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack { header(); Text(title); content() }
    }
}
`
  const shown = {
    'Cards.vue': `<script setup lang="ts">
import { Card } from './native/card'
</script>
<template>
  <Column>
    <Card title="Clicks">
      <template #header><Text>Header</Text></template>
      <Text>Body</Text>
    </Card>
    <Card title="Empty" />
  </Column>
</template>`,
    'Cards.tsx': `import { Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { Card } from './native/card'

export default function Cards() {
  return (
    <Column>
      <Card title="Clicks" header={<Text>Header</Text>}>
        <Text>Body</Text>
      </Card>
      <Card title="Empty" />
    </Column>
  )
}`,
  }

  it.each(Object.entries(shown))(
    'hands what %s gives each slot as a closure, in the order they are declared',
    (entry, source) => {
      const dir = project({
        [entry]: source,
        'native/card.ts': card,
        'native/card.swift': cardSwift,
      })
      const result = build(dir, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Sources/Views/Cards.swift')
      expect(view).toContain(`            Card(
                title: "Clicks",
                header: {
                    Text(verbatim: "Header")`)
      expect(view).toContain(`                content: {
                    Text(verbatim: "Body")`)
      expect(view).toContain(`            Card(
                title: "Empty",
                header: {
                },
                content: {
                }
            )`)
      if (!hasSwift) return
      const out = join(dir, 'out')
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
        .map(({ path, contents }) => {
          const written = join(out, path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths).stderr).toBe('')
    },
    120_000,
  )

  it('gives each slot as a lambda in Kotlin, and says how to declare them', () => {
    const dir = project({ 'Cards.vue': shown['Cards.vue'], 'native/card.ts': card })
    const kotlin = build(dir, 'Cards.vue', 'compose').diagnostics.map(({ message }) => message)
    expect(kotlin).toEqual([
      'native/card.kt or native/card.android.kt was not found: it writes Card in Kotlin',
    ])
    writeFileSync(join(dir, 'native/card.kt'), '')
    writeFileSync(join(dir, 'native/card.swift'), '')
    expect(build(dir, 'Cards.vue', 'swiftui').diagnostics.map(({ message }) => message)).toEqual([
      'native/card.swift has no Card: write struct Card<Header: View, Content: View>: View { let title: String; @ViewBuilder let header: () -> Header; @ViewBuilder let content: () -> Content }',
    ])
    expect(build(dir, 'Cards.vue', 'compose').diagnostics.map(({ message }) => message)).toEqual([
      'native/card.kt has no Card: write @Composable fun Card(title: String, header: @Composable () -> Unit, content: @Composable () -> Unit, modifier: Modifier = Modifier)',
    ])
    writeFileSync(
      join(dir, 'native/card.kt'),
      '@Composable\nfun Card(title: String, header: @Composable () -> Unit, content: @Composable () -> Unit, modifier: Modifier = Modifier) {}\n',
    )
    const view = file(build(dir, 'Cards.vue', 'compose'), '/ui/Cards.kt')
    expect(view).toContain(`            header = {
                BasicText("Header"`)
    expect(view).toContain(`            header = {},
            content = {},
            modifier = Modifier,`)
  })
})

describe('natives that finish later', { timeout: 120_000 }, () => {
  const scanner = `import { nativeFunction } from '@getcortexlabs/mavis-compiler/native'

export const scanBarcode = nativeFunction<() => Promise<string>>()
export const pause = nativeFunction<(seconds: number) => Promise<void>>()
`
  const scannerSwift = `import Foundation

func scanBarcode() async -> String { "7891234567890" }

func pause(seconds: Double) async {}
`
  const scannerKotlin = `suspend fun scanBarcode(): String = "7891234567890"

suspend fun pause(seconds: Double) {}
`
  const scan = {
    'Scan.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { pause, scanBarcode } from './native/scanner'
const code = ref('')
const busy = ref(false)
async function scan() {
  busy.value = true
  await pause(0.5)
  const found = await scanBarcode()
  if (found === '') {
    busy.value = false
    return
  }
  code.value = 'Code ' + found
  busy.value = false
}
</script>
<template>
  <Column>
    <Text>{{ busy ? 'Scanning' : code }}</Text>
    <Button @click="scan()">Scan</Button>
  </Column>
</template>`,
  }
  const files = {
    ...scan,
    'native/scanner.ts': scanner,
    'native/scanner.swift': scannerSwift,
    'native/scanner.kt': scannerKotlin,
  }

  it('runs an async function in a task that awaits them in Swift', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, 'Scan.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Sources/Views/Scan.swift')).toContain(`    private func scan() {
        _Concurrency.Task {
            busy = true
            await pause(seconds: 0.5)
            let found = await scanBarcode()
            if found == "" {
                busy = false
                return
            }
            code = "Code \\(found)"
            busy = false
        }
    }`)
    if (!hasSwift) return
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })

  it('launches an async function in the scope of its composable in Kotlin', () => {
    const dir = project(files)
    const result = build(dir, 'Scan.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, '/ui/Scan.kt')
    expect(view).toContain('import kotlinx.coroutines.launch')
    expect(view).toContain('    private val __mvScope: kotlinx.coroutines.CoroutineScope,')
    expect(view).toContain(`    fun scan() {
        __mvScope.launch mvAsync@{
            this@ScanState.busy = true
            pause(0.5)
            val found: String = scanBarcode()
            if ((found == "")) {
                this@ScanState.busy = false
                return@mvAsync
            }`)
    expect(view).toContain('val __mvScope = rememberCoroutineScope()')
  })

  it('says how to write them, and where they are awaited', () => {
    const dir = project({
      'Scan.vue': `<script setup lang="ts">
import { scanBarcode } from './native/scanner'
function now() { scanBarcode() }
async function value(): Promise<string> { return await scanBarcode() }
async function local() { await now() }
</script>
<template><Button @click="now()">Go</Button></template>`,
      'native/scanner.ts': scanner,
    })
    const messages = build(dir, 'Scan.vue', 'swiftui').diagnostics.map(({ message }) => message)
    expect(messages).toEqual([
      'scanBarcode finishes later: await it in an async function',
      'Only fetchJson, async functions and natives that finish later are awaited, for now',
    ])
    writeFileSync(join(dir, 'native/scanner.swift'), '')
    writeFileSync(join(dir, 'native/scanner.kt'), '')
    writeFileSync(
      join(dir, 'Scan.vue'),
      `<script setup lang="ts">
import { pause, scanBarcode } from './native/scanner'
async function go() { await pause(1); await scanBarcode() }
</script>
<template><Button @click="go()">Go</Button></template>`,
    )
    expect(build(dir, 'Scan.vue', 'swiftui').diagnostics.map(({ message }) => message)).toEqual([
      'native/scanner.swift has no scanBarcode: write func scanBarcode() async -> String',
      'native/scanner.swift has no pause: write func pause(seconds: Double) async',
    ])
    expect(build(dir, 'Scan.vue', 'compose').diagnostics.map(({ message }) => message)).toEqual([
      'native/scanner.kt has no scanBarcode: write suspend fun scanBarcode(): String',
      'native/scanner.kt has no pause: write suspend fun pause(seconds: Double)',
    ])
  })
})

describe('what natives need from the project', { timeout: 120_000 }, () => {
  const scanner = `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

requirements({
  permissions: { camera: 'Scans the barcode of a product', location: 'Shows the stores near you' },
  swift: {
    packages: [
      { url: 'https://github.com/apple/swift-collections.git', from: '1.1.0', products: ['Collections'] },
    ],
  },
  kotlin: { dependencies: ['org.jetbrains.kotlinx:kotlinx-datetime:0.6.1'] },
  android: {
    dependencies: ['com.google.android.gms:play-services-location:21.3.0'],
    permissions: ['android.permission.VIBRATE'],
    metadata: { 'com.google.android.geo.API_KEY': 'KEY & "more"' },
  },
  desktop: { dependencies: ['org.jetbrains.kotlinx:kotlinx-coroutines-swing:1.9.0'] },
})

export const scan = nativeFunction<() => string>()
`
  const unused = `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

requirements({ permissions: { microphone: 'Records a note' } })

export const record = nativeFunction<() => void>()
`
  const files = {
    'Scan.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { scan } from './native/scanner'
const code = ref('')
function go() {
  code.value = scan()
}
</script>
<template><Button @click="go()">{{ code }}</Button></template>`,
    'native/scanner.ts': scanner,
    'native/scanner.swift': 'func scan() -> String { "" }\n',
    'native/scanner.kt': 'fun scan(): String = ""\n',
    'native/recorder.ts': unused,
  }

  it('declares the packages and permissions in the Swift package', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, 'Scan.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const manifest = file(result, 'Package.swift')
    expect(manifest).toContain(`            capabilities: [
                .camera(purposeString: "Scans the barcode of a product"),
                .locationWhenInUse(purposeString: "Shows the stores near you"),
            ]`)
    expect(manifest).toContain(`    dependencies: [
        .package(url: "https://github.com/apple/swift-collections.git", from: "1.1.0"),
    ],`)
    expect(manifest).toContain(
      '.executableTarget(name: "AppModule", dependencies: [.product(name: "Collections", package: "swift-collections")], path: "Sources"),',
    )
    expect(manifest).not.toContain('microphone')
    if (!hasManifestAPI) return
    const written = join(dir, 'Package.swift')
    writeFileSync(written, manifest)
    expect(typecheckManifest(written).stderr).toBe('')
  })

  it('takes the packages on a Mac, which asks for nothing in the manifest', () => {
    const dir = project(files)
    const manifest = file(build(dir, 'Scan.vue', 'swiftui', 'desktop'), 'Package.swift')
    expect(manifest).toContain('.package(url: "https://github.com/apple/swift-collections.git"')
    expect(manifest).toContain('dependencies: [.product(name: "Collections"')
    expect(manifest).not.toContain('capabilities')
  })

  it('declares the dependencies, permissions and metadata of an Android app', () => {
    const dir = project(files)
    const result = build(dir, 'Scan.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest)
      .toContain(`<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <application`)
    expect(manifest).toContain(
      '<meta-data android:name="com.google.android.geo.API_KEY" android:value="KEY &amp; &quot;more&quot;" />',
    )
    expect(manifest).not.toContain('RECORD_AUDIO')
    const gradle = file(result, 'build.gradle.kts')
    expect(gradle).toContain('implementation("org.jetbrains.kotlinx:kotlinx-datetime:0.6.1")')
    expect(gradle).toContain(
      'implementation("com.google.android.gms:play-services-location:21.3.0")',
    )
    expect(gradle).not.toContain('coroutines-swing')
    const desktop = file(build(dir, 'Scan.vue', 'compose', 'desktop'), 'build.gradle.kts')
    expect(desktop).toContain('implementation("org.jetbrains.kotlinx:kotlinx-datetime:0.6.1")')
    expect(desktop).toContain(
      'implementation("org.jetbrains.kotlinx:kotlinx-coroutines-swing:1.9.0")',
    )
    expect(desktop).not.toContain('play-services')
  })

  it('refuses two files that ask for one library at two versions', () => {
    const dir = project({
      ...files,
      'Scan.vue': files['Scan.vue'].replace(
        "import { scan } from './native/scanner'",
        "import { scan } from './native/scanner'\nimport { record } from './native/recorder'",
      ),
      'native/recorder.ts': `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

requirements({
  swift: {
    packages: [{ url: 'https://github.com/apple/swift-collections.git', from: '1.2.0', products: ['DequeModule'] }],
  },
  kotlin: { dependencies: ['org.jetbrains.kotlinx:kotlinx-datetime:0.7.0'] },
})

export const record = nativeFunction<() => void>()
`,
      'native/recorder.swift': 'func record() {}\n',
      'native/recorder.kt': 'fun record() {}\n',
    })
    const said = (target: Target) =>
      build(dir, 'Scan.vue', target).diagnostics.map(({ code, message }) => `${code}: ${message}`)
    expect(said('swiftui')).toEqual([
      'conflicting-requirement: https://github.com/apple/swift-collections.git is asked for from 1.2.0 here and from 1.1.0 in native/scanner.ts',
    ])
    expect(said('compose')).toEqual([
      'conflicting-requirement: org.jetbrains.kotlinx:kotlinx-datetime is asked for at 0.7.0 here and at 0.6.1 in native/scanner.ts',
    ])
  })

  it('says how to write what it cannot read', () => {
    const dir = project({
      'Scan.vue': files['Scan.vue'],
      'native/scanner.ts': `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

const reason = 'Scans'
requirements({ permissions: { camera: reason } })
requirements({ permissions: { camera: '' } })
requirements({ android: { dependencies: ['play-services-location'] } })
requirements({ swift: { packages: [{ url: 'https://example.com/a', from: '1.0', products: ['A'] }] } })
requirements({ ios: {} } as never)

export const scan = nativeFunction<() => string>()
`,
    })
    expect(
      build(dir, 'Scan.vue', 'swiftui').diagnostics.map(
        ({ code, message }) => `${code}: ${message}`,
      ),
    ).toEqual([
      'invalid-requirement: The reason for camera is written as a string',
      'invalid-requirement: The reason for camera is empty',
      'invalid-requirement: A dependency is written as group:artifact:version',
      'invalid-requirement: Its version is written as 1.2.3',
      'invalid-requirement: requirements is written as an object',
    ])
  })
})

describe.skipIf(!hasDart)('natives declared in Dart', { timeout: 120_000 }, () => {
  const declared = `import 'package:mavis_compiler/mavis_compiler.dart';

const requirements = Requirements(
  permissions: Permissions(camera: 'Scans the barcode of a product'),
  swiftPackages: [
    SwiftPackage(
      url: 'https://github.com/apple/swift-collections',
      from: '1.1.0',
      products: ['Collections'],
    ),
  ],
  androidPermissions: ['android.permission.VIBRATE'],
);

external Future<String> scanBarcode();
external void vibrate(double strength);

class MapView extends NativeView {
  final double latitude;
  final double? zoom;
  final void Function(String id)? onPinTap;
  const MapView({required this.latitude, this.zoom, this.onPinTap});
}

class Card extends NativeView {
  final String title;
  final View header;
  final List<View> children;
  const Card({required this.title, required this.header, required this.children});
}
`
  const swiftNatives = `import SwiftUI

func scanBarcode() async -> String { "" }
func vibrate(strength: Double) {}

struct MapView: View {
    let latitude: Double
    var zoom: Double = 12
    var onPinTap: ((String) -> Void)? = nil
    var body: some View { Text("\\(latitude)").onTapGesture { onPinTap?("pin") } }
}

struct Card<Header: View, Content: View>: View {
    let title: String
    @ViewBuilder let header: () -> Header
    @ViewBuilder let content: () -> Content
    var body: some View { VStack { header(); Text(title); content() } }
}
`
  const scan = `import 'package:mavis_compiler/mavis_compiler.dart';
import 'native/scanner.dart';

class Scan extends Component {
  String code = '';

  Future<void> scan() async {
    final found = await scanBarcode();
    code = found;
  }

  void buzz() {
    vibrate(1);
  }

  @override
  View build() => Column(
    children: [
      MapView(latitude: 1.5, onPinTap: (id) => code = id),
      Card(title: 'Title', header: Text('Header'), children: [Text(code)]),
      Button('Scan', onClick: scan),
      Button('Buzz', onClick: buzz),
    ],
  );
}
`

  it('shows and calls them as Vue and React do', { timeout: 120_000 }, () => {
    const dir = project({
      'scan.dart': scan,
      'native/scanner.dart': declared,
      'native/scanner.swift': swiftNatives,
      'native/scanner.kt': '',
    })
    const result = build(dir, 'scan.dart', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'Sources/Views/Scan.swift')
    expect(view).toContain(`    private func scan() {
        _Concurrency.Task {
            let found = await scanBarcode()
            code = found
        }
    }`)
    expect(view).toContain('vibrate(strength: 1.0)')
    expect(view).toContain(`            MapView(
                latitude: 1.5,
                onPinTap: { id in`)
    expect(view).toContain(`            Card(
                title: "Title",
                header: {`)
    const manifest = file(result, 'Package.swift')
    expect(manifest).toContain('.camera(purposeString: "Scans the barcode of a product"),')
    expect(manifest).toContain('.product(name: "Collections", package: "swift-collections")')
    expect(file(result, 'Sources/Native/scanner.swift')).toBe(swiftNatives)
    if (!hasSwift) return
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })

  it('says what a Dart declaration of a native cannot be', { timeout: 120_000 }, () => {
    const refused = (natives: string, component = scan) => {
      const dir = project({ 'scan.dart': component, 'native/scanner.dart': natives })
      return build(dir, 'scan.dart', 'swiftui').diagnostics.map(
        ({ code, message }) => `${code}: ${message}`,
      )
    }
    expect(
      refused(
        declared,
        scan
          .replace('final found = await scanBarcode();', "final found = '';")
          .replace('vibrate(1);', 'scanBarcode();'),
      ),
    ).toEqual(['unsupported-expression: scanBarcode finishes later: await it in an async method.'])
    expect(
      refused(
        declared.replace(
          "androidPermissions: ['android.permission.VIBRATE']",
          "androidDependencies: ['play-services']",
        ),
      ),
    ).toEqual(['invalid-requirement: A dependency is written as group:artifact:version'])
    expect(refused(declared.replace('  const Card({', '  void tap() {}\n  const Card({'))).toEqual([
      'invalid-native: A native view declares final fields and a constructor that takes them.',
    ])
  })
})

describe('asking for a permission', { timeout: 120_000 }, () => {
  const ask = (second = `await requestPermission('location', 'Finds stores near you')`) => ({
    'Ask.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { requestPermission } from '@getcortexlabs/mavis-compiler/native'
const status = ref('Not asked')
async function ask() {
  const camera = await requestPermission('camera', 'Scans the barcode of a product')
  if (!camera) {
    status.value = 'No camera'
    return
  }
  ${second}
  status.value = 'Ready'
}
</script>
<template><Button @click="ask()">{{ status }}</Button></template>`,
  })
  const said = (result: ReturnType<typeof build>) =>
    result.diagnostics.map(({ code, message }) => `${code}: ${message}`)

  it('asks on iOS for what the app declares, with the reason given', { timeout: 120_000 }, () => {
    const dir = project(ask())
    const result = build(dir, 'Ask.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Sources/Views/Ask.swift')).toContain(`        _Concurrency.Task {
            let camera = await requestPermission(permission: "camera")`)
    expect(file(result, 'Sources/Views/Ask.swift')).toContain(
      '_ = await requestPermission(permission: "location")',
    )
    const manifest = file(result, 'Package.swift')
    expect(manifest).toContain('.camera(purposeString: "Scans the barcode of a product"),')
    expect(manifest).toContain('.locationWhenInUse(purposeString: "Finds stores near you"),')
    const support = file(result, 'Sources/Support/MavisPermissions.swift')
    expect(support).toContain('case "camera":')
    expect(support).toContain('private final class MvLocationPermission')
    expect(support).not.toContain('EventKit')
    if (!hasSwift) return
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
    expect(typecheck(paths, 'desktop').stderr).toBe('')
  })

  it('gives iOS 17 the key it reads for full access to the calendar', { timeout: 120_000 }, () => {
    const dir = project(
      ask(`await requestPermission('calendar', 'Adds the event to your calendar')`),
    )
    const result = build(dir, 'Ask.vue', 'swiftui')
    const manifest = file(result, 'Package.swift')
    expect(manifest)
      .toContain(`                .calendars(purposeString: "Adds the event to your calendar"),
            ],
            additionalInfoPlistContentFilePath: "AdditionalInfo.plist"`)
    expect(file(result, 'AdditionalInfo.plist')).toContain(
      '<key>NSCalendarsFullAccessUsageDescription</key><string>Adds the event to your calendar</string>',
    )
    if (!hasManifestAPI) return
    const written = join(dir, 'Package.swift')
    writeFileSync(written, manifest)
    expect(typecheckManifest(written).stderr).toBe('')
  })

  it('writes the reasons into the executable of a Mac', () => {
    const result = build(project(ask()), 'Ask.vue', 'swiftui', 'desktop')
    expect(file(result, 'Package.swift')).toContain(
      'linkerSettings: [.unsafeFlags(["-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", "Info.plist"])]',
    )
    const plist = file(result, '/Info.plist')
    expect(plist).toContain('<key>CFBundleIdentifier</key><string>com.example.maps</string>')
    expect(plist).toContain(
      '<key>NSCameraUsageDescription</key><string>Scans the barcode of a product</string>',
    )
    expect(plist).toContain(
      '<key>NSLocationWhenInUseUsageDescription</key><string>Finds stores near you</string>',
    )
  })

  it('asks on Android through the activity, and grants on a desktop', () => {
    const dir = project(ask())
    const android = build(dir, 'Ask.vue', 'compose')
    expect(android.diagnostics).toEqual([])
    const support = file(android, 'platform/MavisPermissions.kt')
    expect(support).toContain('"camera" -> arrayOf("android.permission.CAMERA")')
    expect(support).toContain('activity.activityResultRegistry.register(')
    const activity = file(android, 'MainActivity.kt')
    expect(activity).toContain('import com.example.maps.platform.MvPermissions')
    expect(activity).toContain('        MvPermissions.activity = this')
    expect(file(android, '/ui/Ask.kt')).toContain(
      'val camera: Boolean = requestPermission("camera")',
    )
    const desktop = build(dir, 'Ask.vue', 'compose', 'desktop')
    expect(file(desktop, 'platform/MavisPermissions.kt')).toContain(
      'suspend fun requestPermission(permission: String): Boolean = true',
    )
    expect(file(desktop, 'Main.kt')).not.toContain('MvPermissions')
    expect(file(desktop, 'build.gradle.kts')).toContain(
      'infoPlist { extraKeysRawXml = "<key>NSCameraUsageDescription</key><string>Scans the barcode of a product</string>',
    )
  })

  it('declares the older Android permissions where a newer one replaced them', () => {
    const result = build(
      project(ask(`await requestPermission('photos', 'Picks a photo of the product')`)),
      'Ask.vue',
      'compose',
    )
    const manifest = file(result, 'AndroidManifest.xml')
    expect(manifest).toContain(
      '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    )
    expect(manifest).toContain(
      '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    )
  })

  it('refuses a permission asked for with two reasons, or not in literals', () => {
    expect(
      said(
        build(
          project(ask(`await requestPermission('camera', 'Takes a photo')`)),
          'Ask.vue',
          'swiftui',
        ),
      ),
    ).toEqual([
      'conflicting-requirement: camera is asked for with another reason here than in Ask.vue: give it one',
    ])
    expect(
      said(
        build(
          project(
            ask(
              `const which = 'location'\n  await requestPermission(which, 'Finds stores near you')`,
            ),
          ),
          'Ask.vue',
          'swiftui',
        ),
      ),
    ).toEqual([
      "invalid-requirement: Name the permission and give the reason in literals, as requestPermission('camera', 'Scans the barcode of a product')",
    ])
  })

  it('takes Gradle libraries from the repositories that natives name', () => {
    const dir = project({
      'Ask.vue': `<script setup lang="ts">
import { ping } from './native/ping'
</script>
<template><Button @click="ping()">Ping</Button></template>`,
      'native/ping.ts': `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

requirements({ kotlin: { repositories: ['https://jitpack.io'] } })

export const ping = nativeFunction<() => void>()
`,
      'native/ping.swift': 'func ping() {}\n',
      'native/ping.kt': 'fun ping() {}\n',
    })
    expect(file(build(dir, 'Ask.vue', 'compose'), 'settings.gradle.kts')).toContain(
      'repositories { google(); mavenCentral(); maven("https://jitpack.io") }',
    )
    writeFileSync(
      join(dir, 'native/ping.ts'),
      `import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

requirements({ kotlin: { repositories: ['http://example.com/maven'] } })

export const ping = nativeFunction<() => void>()
`,
    )
    expect(said(build(dir, 'Ask.vue', 'compose'))).toEqual([
      'invalid-requirement: A repository is written as an https:// url',
    ])
  })

  it.skipIf(!hasDart)('asks from Dart as from Vue', { timeout: 120_000 }, () => {
    const vue = build(project(ask()), 'Ask.vue', 'swiftui')
    const dart = build(
      project({
        'ask.dart': `import 'package:mavis_compiler/mavis_compiler.dart';

class Ask extends Component {
  String status = 'Not asked';

  Future<void> ask() async {
    final camera = await requestPermission(Permission.camera, 'Scans the barcode of a product');
    if (!camera) {
      status = 'No camera';
      return;
    }
    await requestPermission(Permission.location, 'Finds stores near you');
    status = 'Ready';
  }

  @override
  View build() => Button(status, onClick: ask);
}
`,
      }),
      'ask.dart',
      'swiftui',
    )
    expect(dart.diagnostics).toEqual([])
    expect(file(dart, 'Package.swift')).toBe(file(vue, 'Package.swift'))
    expect(file(dart, 'Sources/Support/MavisPermissions.swift')).toBe(
      file(vue, 'Sources/Support/MavisPermissions.swift'),
    )
    expect(file(dart, 'Sources/Views/Ask.swift')).toContain(
      'let camera = await requestPermission(permission: "camera")',
    )
  })
})
