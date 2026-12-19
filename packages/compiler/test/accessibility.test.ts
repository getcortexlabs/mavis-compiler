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
  const dir = mkdtempSync(join(root, '.mavis-access-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: 'mobile' | 'desktop' = 'mobile',
  dir = project(files),
) {
  return { dir, result: compile({ root: dir, files: [join(dir, entry)], target, platform }) }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

const VUE = `<script setup lang="ts">
import { ref } from 'vue'
import { announce } from '@getcortexlabs/mavis-compiler/native'

const count = ref(0)
const busy = ref(false)

function save() {
  count.value++
  announce(\`Saved \${count.value}\`)
}
</script>

<template>
  <Column>
    <Text accessibilityRole="header" class="title">Inbox</Text>
    <Row accessible>
      <Text>Ana</Text>
      <Text>Lunch tomorrow?</Text>
    </Row>
    <Pressable :accessibilityLabel="\`\${count} unread\`" accessibilityHint="Opens the inbox" @click="save">
      <Icon name="star" class="icon" />
    </Pressable>
    <Button accessibilityHint="Saves the draft" @click="save">Save</Button>
    <Icon name="close" class="icon" accessibilityHidden />
    <Text accessibilityLiveRegion>{{ count }} saved</Text>
    <Image src="https://example.com/a.png" decorative class="icon" />
    <Text :accessibilityHidden="busy" class="badge">New</Text>
  </Column>
</template>

<style scoped>
.title {
  font-size: 28;
  font-weight: bold;
}
.icon {
  width: 24;
  height: 24;
}
.badge {
  font-size: 12;
  text-size-adjust: none;
}
</style>
`

const REACT = `import { useState } from 'react'
import { announce } from '@getcortexlabs/mavis-compiler/native'
import { Button, Column, Icon, Image, Pressable, Row, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function App() {
  const [count, setCount] = useState(0)
  const [busy] = useState(false)

  function save() {
    setCount(count + 1)
    announce(\`Saved \${count + 1}\`)
  }

  return (
    <Column>
      <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: 'bold' }}>Inbox</Text>
      <Row accessible>
        <Text>Ana</Text>
        <Text>Lunch tomorrow?</Text>
      </Row>
      <Pressable accessibilityLabel={\`\${count} unread\`} accessibilityHint="Opens the inbox" onClick={save}>
        <Icon name="star" style={{ width: 24, height: 24 }} />
      </Pressable>
      <Button accessibilityHint="Saves the draft" onClick={save}>Save</Button>
      <Icon name="close" style={{ width: 24, height: 24 }} accessibilityHidden />
      <Text accessibilityLiveRegion>{count} saved</Text>
      <Image src="https://example.com/a.png" decorative style={{ width: 24, height: 24 }} />
      <Text accessibilityHidden={busy} style={{ fontSize: 12, textSizeAdjust: 'none' }}>New</Text>
    </Column>
  )
}
`

const DART = `import 'package:mavis_compiler/mavis_compiler.dart';

class App extends Component {
  int count = 0;
  bool busy = false;

  void save() {
    count++;
    announce('Saved \$count');
  }

  @override
  View build() => Column(children: [
    Text('Inbox', accessibilityRole: 'header', style: Style(fontSize: 28, fontWeight: 'bold')),
    Row(accessible: true, children: [Text('Ana'), Text('Lunch tomorrow?')]),
    Pressable(
      accessibilityLabel: '\$count unread',
      accessibilityHint: 'Opens the inbox',
      onClick: save,
      children: [Icon(name: 'star', style: Style(width: 24, height: 24))],
    ),
    Button('Save', accessibilityHint: 'Saves the draft', onClick: save),
    Icon(name: 'close', style: Style(width: 24, height: 24), accessibilityHidden: true),
    Text('\$count saved', accessibilityLiveRegion: true),
    Image(src: 'https://example.com/a.png', decorative: true, style: Style(width: 24, height: 24)),
    Text('New', accessibilityHidden: busy, style: Style(fontSize: 12, textSizeAdjust: 'none')),
  ]);
}
`

const SOURCES = [
  ['Vue', { 'App.vue': VUE }, 'App.vue'],
  ['React', { 'App.tsx': REACT }, 'App.tsx'],
  ['Dart', { 'app.dart': DART }, 'app.dart'],
] as const

describe('accessibility', () => {
  it.each(SOURCES)('in SwiftUI from %s', { timeout: 60_000 }, (_, files, entry) => {
    const { result } = build(files, entry, 'swiftui')
    expect(messages(result)).toEqual([])
    expect(result.warnings).toBeUndefined()
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('.accessibilityAddTraits(.isHeader)')
    expect(swift).toContain('.accessibilityElement(children: .combine)')
    expect(swift).toMatch(/\.accessibilityLabel\(Text\(verbatim: "\\\(.*count.*\) unread"\)\)/)
    expect(swift).toContain('.accessibilityHint(Text(verbatim: "Opens the inbox"))')
    expect(swift).toContain('.accessibilityHint(Text(verbatim: "Saves the draft"))')
    expect(swift).toContain('.accessibilityHidden(true)')
    expect(swift).toContain('.accessibilityHidden(busy)')
    expect(swift).toMatch(
      /\.onChange\(of: .*saved"\) \{ _, said in AccessibilityNotification\.Announcement\(said\)\.post\(\) \}/,
    )
    expect(swift).toContain('.modifier(MvFont(size: 28, weight: .bold))')
    expect(swift).toContain('.dynamicTypeSize(.large)')
    expect(swift).toContain('.frame(minWidth: 44, minHeight: 44)')
    expect(swift).toMatch(/announce\(message: /)
    expect(file(result, 'Support/MvFont.swift')).toContain('@ScaledMetric')
    expect(file(result, 'Support/MvDevice.swift')).toContain(
      'AccessibilityNotification.Announcement(message).post()',
    )
  })

  it.each(SOURCES)('in Compose from %s', { timeout: 60_000 }, (_, files, entry) => {
    const { result } = build(files, entry, 'compose')
    expect(messages(result)).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('.mvAccess(role = "header")')
    expect(kotlin).toContain('.mvAccess(merge = true)')
    expect(kotlin).toMatch(/MvPressable\([^\n]*count[^\n]*unread"\)?, "Opens the inbox", /)
    expect(kotlin).toContain('hint = "Saves the draft"')
    expect(kotlin).toContain('.mvAccess(hidden = true)')
    expect(kotlin).toMatch(/\.mvAccess\(hidden = .*busy\)/)
    expect(kotlin).toContain('.mvAccess(live = true)')
    expect(kotlin).toContain('MvFixedText {')
    expect(kotlin).toContain('announce(')
    const controls = file(result, 'designsystem/Controls.kt')
    expect(controls).toContain('private val MvTouchSize = 48.dp')
    expect(controls).toContain('Modifier.mvTouchTarget().then(modifier)')
  })

  it('keeps the room to touch a control to the hand', () => {
    const { result } = build({ 'App.vue': VUE }, 'App.vue', 'compose', 'desktop')
    expect(file(result, 'designsystem/Controls.kt')).toContain('private val MvTouchSize = 0.dp')
    const { result: mac } = build({ 'App.vue': VUE }, 'App.vue', 'swiftui', 'desktop')
    expect(file(mac, 'Views/App.swift')).not.toContain('minWidth: 44')
  })

  it('warns of what VoiceOver and TalkBack would read as nothing', () => {
    const { result } = build(
      {
        'App.vue': `<template>
  <Column>
    <Pressable @click="() => {}">
      <Icon name="close" class="icon" />
    </Pressable>
    <Image src="https://example.com/a.png" class="icon" />
    <Pressable accessibilityLabel="Close" @click="() => {}">
      <Image src="https://example.com/b.png" class="icon" />
    </Pressable>
    <Image src="https://example.com/c.png" alt="A cat" class="icon" />
  </Column>
</template>

<style scoped>
.icon {
  width: 24;
  height: 24;
}
</style>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([])
    expect(result.files.length).toBeGreaterThan(0)
    expect(result.warnings?.map(({ message, span }) => [span.start.line, message])).toEqual([
      [
        3,
        'This Pressable holds only an icon, which VoiceOver and TalkBack read as nothing: say what it does in an accessibilityLabel',
      ],
      [
        6,
        'This Image has no alt, so VoiceOver and TalkBack skip it: describe it in alt, or mark it decorative',
      ],
    ])
  })

  it.each([
    [
      'Vue',
      'App.vue',
      `<template>
  <Column>
    <Image src="https://example.com/a.png" alt="" class="icon" />
    <Image src="https://example.com/b.png" class="icon" />
  </Column>
</template>

<style scoped>
.icon {
  width: 24;
  height: 24;
}
</style>
`,
    ],
    [
      'React',
      'App.tsx',
      `import { Column, Image } from '@getcortexlabs/mavis-compiler-react/ui'

export default function App() {
  return (
    <Column>
      <Image src="https://example.com/a.png" alt="" style={{ width: 24, height: 24 }} />
      <Image src="https://example.com/b.png" style={{ width: 24, height: 24 }} />
    </Column>
  )
}
`,
    ],
    [
      'Dart',
      'app.dart',
      `import 'package:mavis_compiler/mavis_compiler.dart';

class App extends Component {
  @override
  View build() => Column(children: [
    Image(src: 'https://example.com/a.png', alt: '', style: Style(width: 24, height: 24)),
    Image(src: 'https://example.com/b.png', style: Style(width: 24, height: 24)),
  ]);
}
`,
    ],
  ])(
    'takes an empty alt in %s as the web does, for a decorative image',
    { timeout: 60_000 },
    (_, entry, source) => {
      const { result } = build({ [entry]: source }, entry, 'swiftui')
      expect(messages(result)).toEqual([])
      expect(result.warnings?.map(({ message }) => message)).toEqual([
        'This Image has no alt, so VoiceOver and TalkBack skip it: describe it in alt, or mark it decorative',
      ])
      const swift = file(result, 'Views/App.swift')
      expect(swift.match(/\.accessibilityHidden\(true\)/g)).toHaveLength(1)
      expect(swift.indexOf('.accessibilityHidden(true)')).toBeLessThan(swift.indexOf('b.png'))
    },
  )

  it('refuses what cannot be read the same everywhere', () => {
    const { result } = build(
      {
        'App.vue': `<script setup lang="ts">
import { ref } from 'vue'

const on = ref(false)
</script>

<template>
  <Column>
    <Toggle v-model="on" accessibilityHint="Turns the alarm on" />
    <Text accessibilityLabel="">Empty</Text>
    <Text accessibilityRole="title">Title</Text>
    <Image src="https://example.com/a.png" accessibilityLabel="A cat" class="icon" />
    <Image src="https://example.com/a.png" alt="A cat" decorative class="icon" />
    <Text accessible>Grouped</Text>
  </Column>
</template>

<style scoped>
.icon {
  width: 24;
  height: 24;
}
</style>
`,
      },
      'App.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([
      'Android reads whether a Toggle is on or where it stands in the place of a hint: say what it does in its accessibilityLabel',
      'accessibilityLabel needs some text',
      'accessibilityRole must be written as header or button or link or image',
      'An Image is read by its alt: write accessibilityLabel as alt',
      'A decorative Image is not read, so it has no alt',
      'accessible is not supported on Text yet',
    ])
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 180_000 }, () => {
    for (const platform of ['mobile', 'desktop'] as const) {
      const { dir, result } = build({ 'App.vue': VUE }, 'App.vue', 'swiftui', platform)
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
