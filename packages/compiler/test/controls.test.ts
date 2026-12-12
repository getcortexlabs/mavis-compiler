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
  const dir = mkdtempSync(join(root, '.mavis-controls-'))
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

const volume = ref(5)
const level = ref(0.5)
const alarm = ref('07:30')
const chosen = ref('')
</script>

<template>
  <Column>
    <Slider v-model="volume" :min="0" :max="10" :step="1" />
    <Slider v-model="level" />
    <TimePicker v-model="alarm" label="Alarm" />
    <Menu label="More" :actions="['Edit', 'Delete']" @action="(name) => (chosen = name)" />
    <Text>{{ chosen }}</Text>
    <WebView src="https://example.com" class="box" />
    <Video src="https://example.com/movie.mp4" class="box" />
    <Map :latitude="-23.55" :longitude="-46.63" :zoom="12" title="São Paulo" class="box" />
  </Column>
</template>

<style scoped>
.box {
  height: 200;
}
</style>
`

const REACT = `import { useState } from 'react'
import {
  Column,
  Map,
  Menu,
  Slider,
  Text,
  TimePicker,
  Video,
  WebView,
} from '@rafaelaugusto/mavis-compiler-react/ui'

export default function App() {
  const [volume, setVolume] = useState(5)
  const [level, setLevel] = useState(0.5)
  const [alarm, setAlarm] = useState('07:30')
  const [chosen, setChosen] = useState('')

  return (
    <Column>
      <Slider value={volume} onChange={setVolume} min={0} max={10} step={1} />
      <Slider value={level} onChange={setLevel} />
      <TimePicker value={alarm} onChange={setAlarm} label="Alarm" />
      <Menu label="More" actions={['Edit', 'Delete']} onAction={(name) => setChosen(name)} />
      <Text>{chosen}</Text>
      <WebView src="https://example.com" style={{ height: 200 }} />
      <Video src="https://example.com/movie.mp4" style={{ height: 200 }} />
      <Map latitude={-23.55} longitude={-46.63} zoom={12} title="São Paulo" style={{ height: 200 }} />
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

class App extends Component {
  int volume = 5;
  double level = 0.5;
  String alarm = '07:30';
  String chosen = '';

  @override
  View build() => Column(children: [
    Slider(value: volume, onChange: (v) => volume = v, min: 0, max: 10, step: 1),
    Slider(value: level, onChange: (v) => level = v),
    TimePicker(value: alarm, onChange: (v) => alarm = v, label: 'Alarm'),
    Menu(label: 'More', actions: ['Edit', 'Delete'], onAction: (name) => chosen = name),
    Text(chosen),
    WebView(src: 'https://example.com', style: Style(height: 200)),
    Video(src: 'https://example.com/movie.mp4', style: Style(height: 200)),
    MapView(latitude: -23.55, longitude: -46.63, zoom: 12, title: 'São Paulo', style: Style(height: 200)),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT }, 'App.tsx'],
  ['Dart', { 'app.dart': DART }, 'app.dart'],
] as const

describe('controls', () => {
  it.each(SOURCES)('in SwiftUI from %s', { timeout: 60_000 }, (_, files, entry) => {
    const result = build(files, entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toMatch(
      /SwiftUI\.Slider\(value: mvDoubles\([^]*?in: Double\(0\)\.\.\.Double\(10\), step: Double\(1\)\)/,
    )
    expect(swift).toMatch(
      /SwiftUI\.Slider\(value: mvDoubles\([^]*?in: Double\(0\)\.\.\.Double\(1\)\)/,
    )
    expect(swift).toMatch(/MvTimePicker\(value: [^]*?label: "Alarm"\)/)
    expect(swift).toMatch(
      /SwiftUI\.Menu \{\s+ForEach\(\["Edit", "Delete"\], id: \\\.self\) \{ name in/,
    )
    expect(swift).toContain('} label: {')
    expect(swift).toContain('MvWebView(source: "https://example.com")')
    expect(swift).toContain('MvVideo(source: "https://example.com/movie.mp4")')
    expect(swift).toMatch(
      /MvMapView\(latitude: Double\(-23\.55\), longitude: Double\(-46\.63\), zoom: Double\(12(\.0)?\), title: "São Paulo"\)/,
    )
    for (const support of ['MvSlider', 'MvTimePicker', 'MvWebView', 'MvVideo', 'MvMapView'])
      expect(file(result, `Support/${support}.swift`)).not.toBe('')
  })

  it.each(SOURCES)('in Compose from %s', { timeout: 60_000 }, (_, files, entry) => {
    const result = build(files, entry, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toMatch(
      /MvSlider\(__mvState\.volume, [^]*?\(0L\)\.toDouble\(\), \(10L\)\.toDouble\(\), \(1L\)\.toDouble\(\), /,
    )
    expect(kotlin).toMatch(/MvTimePicker\(__mvState\.alarm, [^]*?"Alarm", /)
    expect(kotlin).toContain('MvMenu("More", listOf<String>("Edit", "Delete"), mvAction@{ name ->')
    expect(kotlin).toContain('MvWebView("https://example.com", ')
    expect(kotlin).toContain('MvVideo("https://example.com/movie.mp4", ')
    expect(kotlin).toMatch(/MvMapView\(\(+-23\.55\)+\.toDouble\(\), \(+-46\.63\)+\.toDouble\(\), /)
    expect(file(result, 'designsystem/Fields.kt')).toContain('internal fun MvSlider(')
  })

  it('asks for the key of Google Maps on Android', () => {
    const dir = project({ 'App.vue': VUE })
    const app = { name: 'Maps', identifier: 'com.example.maps' }
    const without = compile({ root: dir, files: [join(dir, 'App.vue')], target: 'compose', app })
    expect(messages(without)).toEqual([
      'A Map on Android shows Google Maps, which needs a key: give it in mavis.json, as "maps": { "androidKey": "…" }',
    ])
    const given = compile({
      root: dir,
      files: [join(dir, 'App.vue')],
      target: 'compose',
      app: { ...app, maps: { androidKey: 'key-of-maps' } },
    })
    expect(given.diagnostics).toEqual([])
    const manifest = file(given, 'AndroidManifest.xml')
    expect(manifest).toContain(
      '<meta-data android:name="com.google.android.geo.API_KEY" android:value="key-of-maps" />',
    )
    expect(manifest).toContain('android.permission.INTERNET')
    const gradle = file(given, 'build.gradle.kts')
    expect(gradle).toContain('androidx.media3:media3-exoplayer')
    expect(gradle).toContain('com.google.maps.android:maps-compose')
  })

  it('refuses a menu without its function', () => {
    const result = build(
      {
        'App.vue': `<template>
  <Column>
    <Menu label="More" :actions="['Edit']" />
    <Slider v-model="name" />
  </Column>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const name = ref('')
</script>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([
      'A Menu has the names of its actions, and runs one function with the name chosen: give it both actions and action',
      'v-model on Slider needs a number, and this is a string',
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
