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
  const dir = mkdtempSync(join(root, '.mavis-stylesheets-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(source: string, target: Target, dir = project({ 'App.vue': source })) {
  return compile({ root: dir, files: [join(dir, 'App.vue')], target })
}

const view = (result: ReturnType<typeof build>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

const component = (template: string, css: string) => `<script setup lang="ts">
import { ref } from 'vue'

const compact = ref(false)
const shown = ref(false)
const chosen = ref(false)
const name = ref('')
</script>

<template>
${template}
</template>

<style scoped>
${css}</style>
`

const NESTED = component(
  `  <Column class="card" :class="{ 'compact-card': compact }">
    <Column class="photo-card">
      <Image src="https://example.com/a.png" />
      <Text class="title">Stay</Text>
      <Text :class="{ badge: shown }">Guest favorite</Text>
    </Column>
    <Text :class="chosen ? 'choice selected' : 'choice'">Weekend</Text>
  </Column>`,
  `.card { padding: 8; }
.photo-card { padding: 4; }
.title { color: #222222; }
.compact-card .photo-card,
.compact-card .photo-card Image { border-radius: 20; }
.card .title { font-size: 15; }
.compact-card .badge { background-color: #f9f9f9; }
.choice { padding: 10; }
.choice.selected { background-color: #f7f6f3; font-weight: 600; }
`,
)

const PROPERTIES = component(
  `  <Column class="card">
    <Text class="title">Stay</Text>
    <Text class="separator">Below</Text>
    <Text :class="chosen ? 'choice selected' : 'choice'">Weekend</Text>
    <Input class="field" v-model="name" placeholder="Where to?" />
    <TextArea class="field" v-model="name" placeholder="Tell us more" />
    <Button class="link">Show more</Button>
  </Column>`,
  `.card { border-width: 1; border-color: #dddddd; border-radius: 12; box-shadow: 0 2 3 rgba(0, 0, 0, 0.15); background: #ffffff; }
.title { letter-spacing: 0.05; line-height: 4; font-size: 20; }
.separator { border-bottom-width: 1; border-bottom-color: #eeeeee; text-decoration: line-through; }
.choice { border-width: 1; border-color: #b0b0b0; min-height: 44; }
.choice.selected { border-color: #222222; border-width: 2; box-shadow: 0 1 2 rgba(0, 0, 0, 0.08); }
.field { background-color: white; placeholder-color: #929292; }
.link { text-transform: uppercase; text-decoration: underline; android-elevation: 0; min-width: 120; }
`,
)

describe('stylesheets', () => {
  it('styles an element inside others in SwiftUI, while the classes on the way are there', () => {
    const result = build(NESTED, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = view(result, 'Views/App.swift')
    expect(
      swift.match(/\.clipShape\(\.rect\(cornerRadius: \(compact \? 20 : 0\)\)\)/g),
    ).toHaveLength(2)
    expect(swift).toContain('.modifier(MvFont(size: 15))')
    expect(swift).toContain(
      '.foregroundStyle(Color(red: 34 / 255, green: 34 / 255, blue: 34 / 255))',
    )
    expect(swift).toContain(
      '.background((shown && compact ? Color(red: 249 / 255, green: 249 / 255, blue: 249 / 255) : Color.clear))',
    )
    expect(swift).toContain(
      '.background((chosen ? Color(red: 247 / 255, green: 246 / 255, blue: 243 / 255) : Color.clear))',
    )
    expect(swift).toContain('.fontWeight((chosen ? Font.Weight.semibold : nil))')
  })

  it('styles an element inside others in Compose, while the classes on the way are there', () => {
    const result = build(NESTED, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = view(result, 'ui/App.kt')
    expect(
      kotlin.match(
        /\.clip\(RoundedCornerShape\(\(if \(__mvState\.compact\) 20\.dp else 0\.dp\)\)\)/g,
      ),
    ).toHaveLength(2)
    expect(kotlin).toContain(
      '.background((if ((__mvState.shown && __mvState.compact)) Color(0xFFF9F9F9) else Color.Transparent))',
    )
    expect(kotlin).toContain(
      '.background((if (__mvState.chosen) Color(0xFFF7F6F3) else Color.Transparent))',
    )
    expect(kotlin).toContain('fontWeight = (if (__mvState.chosen) FontWeight(600) else null)')
    expect(kotlin).toContain('TextStyle(color = Color(0xFF222222), fontSize = 15.sp')
  })

  it('draws borders, shadows, the least size and text styles in SwiftUI', () => {
    const result = build(PROPERTIES, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = view(result, 'Views/App.swift')
    expect(swift).toContain('.background(.white)')
    expect(swift).toContain(
      '.overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color(red: 221 / 255, green: 221 / 255, blue: 221 / 255), lineWidth: 1))',
    )
    expect(swift).toContain(
      '.compositingGroup().shadow(color: Color.black.opacity(0.15), radius: 1.5, x: 0, y: 2)',
    )
    expect(swift).toContain('.tracking(1)')
    expect(swift).toContain('.lineSpacing(4)')
    expect(swift).toContain('.strikethrough()')
    expect(swift).toContain(
      '.overlay(alignment: .bottom) { Rectangle().fill(Color(red: 238 / 255, green: 238 / 255, blue: 238 / 255)).frame(height: 1) }',
    )
    expect(swift).toContain('.frame(minHeight: 44)')
    expect(swift).toContain(
      '.overlay(RoundedRectangle(cornerRadius: 0).strokeBorder((chosen ? Color(red: 34 / 255, green: 34 / 255, blue: 34 / 255) : Color(red: 176 / 255, green: 176 / 255, blue: 176 / 255)), lineWidth: (chosen ? 2 : 1)))',
    )
    expect(swift).toContain(
      '.compositingGroup().shadow(color: (chosen ? Color.black.opacity(0.08) : Color.clear), radius: (chosen ? 1 : 0), x: 0, y: (chosen ? 1 : 0))',
    )
    expect(swift).toContain(
      'prompt: Text(verbatim: "Where to?").foregroundStyle(Color(red: 146 / 255, green: 146 / 255, blue: 146 / 255))',
    )
    expect(swift).toContain(
      'MvTextArea(value: name, hint: "Tell us more", hintColor: Color(red: 146 / 255, green: 146 / 255, blue: 146 / 255))',
    )
    expect(swift).toContain('.scrollContentBackground(.hidden)')
    expect(swift).toContain('.underline()')
    expect(swift).toContain('.textCase(.uppercase)')
    expect(swift).toContain('.frame(minWidth: 120)')
  })

  it('draws borders, shadows, the least size and text styles in Compose', () => {
    const result = build(PROPERTIES, 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = view(result, 'ui/App.kt')
    expect(kotlin).toContain(
      '.mvShadow(0f, 2f, 3f, Color(0x26000000), mvShape0).clip(mvShape0).background(Color(0xFFFFFFFF)).border(1.dp, Color(0xFFDDDDDD), mvShape0)',
    )
    expect(kotlin).toContain(
      'TextStyle(fontSize = 20.sp, letterSpacing = 0.05.em, lineHeight = 28.sp',
    )
    expect(kotlin).toContain(
      '.mvEdges(top = 0.dp, topColor = Color.Transparent, end = 0.dp, endColor = Color.Transparent, bottom = 1.dp, bottomColor = Color(0xFFEEEEEE), start = 0.dp, startColor = Color.Transparent)',
    )
    expect(kotlin).toContain('textDecoration = TextDecoration.LineThrough')
    expect(kotlin).toContain(
      '.border((if (__mvState.chosen) 2.dp else 1.dp), (if (__mvState.chosen) Color(0xFF222222) else Color(0xFFB0B0B0)), androidx.compose.ui.graphics.RectangleShape)',
    )
    expect(kotlin).toContain('.defaultMinSize(minHeight = 44.dp)')
    expect(kotlin).toContain(
      '.mvShadow(0f, (if (__mvState.chosen) 1f else 0f), (if (__mvState.chosen) 2f else 0f), (if (__mvState.chosen) Color(0x14000000) else Color.Transparent), androidx.compose.ui.graphics.RectangleShape)',
    )
    expect(kotlin.match(/hintColor = Color\(0xFF929292\)/g)).toHaveLength(2)
    expect(kotlin).toContain('MvButton(("Show more").uppercase()')
    expect(kotlin).toContain('textDecoration = TextDecoration.Underline')
    expect(kotlin).toContain('.defaultMinSize(minWidth = 120.dp)')
    const controls = view(result, 'designsystem/Controls.kt')
    expect(controls).toContain('internal fun Modifier.mvEdges(')
    expect(controls).toContain('dropShadow(shape, Shadow(')
  })

  it('reads line-height on text with no size of its own from the text around it, in Compose', () => {
    const result = build(
      component('  <Text class="body">Stay</Text>', '.body { line-height: 6; }\n'),
      'compose',
    )
    expect(result.diagnostics).toEqual([])
    expect(view(result, 'ui/App.kt')).toContain(
      'TextStyle(lineHeight = mvLineHeight(TextUnit.Unspecified, 6f)',
    )
  })

  it('preserves gradient direction and implicit stops when a class changes the background', () => {
    const source = component(
      '<Text class="card" :class="{ chosen }">Stay</Text>',
      '.card { background: linear-gradient(to left, red 10%, green, blue 90%) } .chosen { background: white }',
    )
    const swift = build(source, 'swiftui')
    const compose = build(source, 'compose')
    expect(messages(swift)).toEqual([])
    expect(messages(compose)).toEqual([])
    expect(view(swift, 'App.swift')).toContain('AnyShapeStyle(Color.white)')
    expect(view(swift, 'App.swift')).toContain('location: 0.5')
    expect(view(swift, 'App.swift')).toContain('startPoint: .trailing, endPoint: .leading')
    expect(view(compose, 'App.kt')).toContain('SolidColor(Color(0xFFFFFFFF))')
    expect(view(compose, 'App.kt')).toContain('0.5f to Color(0xFF008000)')
  })

  it.each(['to nowhere, red, blue', 'red', 'red 50%, blue 20%', 'red, blue 110%', 'red, red,'])(
    'diagnoses invalid linear gradients with %s',
    (stops) => {
      const result = build(
        component('<Text>Stay</Text>', `Text { background: linear-gradient(${stops}) }`),
        'swiftui',
      )
      expect(messages(result)).toContainEqual(expect.stringContaining('background takes a color'))
    },
  )

  it('refuses a selector it cannot match and what it cannot draw yet', () => {
    const result = build(
      component(
        '  <Column class="card"><Text class="title">Stay</Text></Column>',
        `.card > .title { color: red; }
.card + .title { color: red; }
.card ~ .title { color: red; }
.title[lang] { color: red; }
.title:active { color: red; }
.card { background: radial-gradient(#f4f4f4, #ffffff); android-elevation: 2; }
.title { text-transform: capitalize; box-shadow: 0 1 2 3 black; }
`,
      ),
      'swiftui',
    )
    const supported =
      'is not supported: a selector is a class or an element, or those inside one another, as .card Image, for now'
    expect(messages(result)).toEqual([
      `.card > .title ${supported}`,
      `.card + .title ${supported}`,
      `.card ~ .title ${supported}`,
      `.title[lang] ${supported}`,
      `.title:active ${supported}`,
      expect.stringContaining('background takes a color'),
      expect.stringContaining('android-elevation takes 0, for now'),
      expect.stringContaining('text-transform takes none, uppercase or lowercase'),
      expect.stringContaining('box-shadow takes its offsets, its blur and its color'),
    ])
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 120_000 }, () => {
    for (const source of [NESTED, PROPERTIES]) {
      const dir = project({ 'App.vue': source })
      const result = build(source, 'swiftui', dir)
      const paths = result.files
        .filter(({ path }) => path.endsWith('.swift'))
        .map(({ path, contents }) => {
          const written = join(dir, 'out', path)
          mkdirSync(dirname(written), { recursive: true })
          writeFileSync(written, contents)
          return written
        })
      expect(typecheck(paths).stderr).toBe('')
    }
  })
})
