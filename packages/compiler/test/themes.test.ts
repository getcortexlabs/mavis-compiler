import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'
import { readConfig } from '../src/config.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-themes-'))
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

const THEME = `:root {
  --surface: #f2f4f7;
  --ink: #1d2330;
  --accent: #2563a8;
  --space: 16;
}

@media (prefers-color-scheme: dark) {
  :root {
    --surface: #1f2430;
    --ink: #e8ecf3;
  }
}
`

const card = (style: string) => `<template>
  <Column class="card">
    <Text class="title" text="Themed" />
    <Button class="action" text="Press" />
  </Column>
</template>

<style scoped>
${style}
</style>
`

const STYLE = `.card {
  background-color: var(--surface);
  padding: var(--space);
}

.title {
  color: var(--ink);
}

.action {
  color: var(--accent);
}`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  { platform = 'mobile', theme }: { platform?: Platform; theme?: string } = {},
) {
  const dir = project(files)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Shop', identifier: 'com.example.shop' },
    ...(theme && { theme }),
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('dark mode', () => {
  it.each<Platform>(['mobile', 'desktop'])(
    'gives a color its dark shade on SwiftUI for %s',
    { timeout: 120_000 },
    (platform) => {
      const { dir, result } = build(
        { 'Card.vue': card(`${THEME}\n${STYLE}`) },
        'Card.vue',
        'swiftui',
        { platform },
      )
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Card.swift')
      expect(view).toContain(
        '.background(Color(light: Color(red: 242 / 255, green: 244 / 255, blue: 247 / 255), dark: Color(red: 31 / 255, green: 36 / 255, blue: 48 / 255)))',
      )
      expect(view).toContain('.padding(16)')
      expect(view).toContain(
        '.foregroundStyle(Color(red: 37 / 255, green: 99 / 255, blue: 168 / 255))',
      )
      expect(file(result, 'Support/MvColor.swift')).toContain('init(light: Color, dark: Color)')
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

  it('reads the system on Compose, which the app follows without starting again', () => {
    const { result } = build({ 'Card.vue': card(`${THEME}\n${STYLE}`) }, 'Card.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'ui/Card.kt')
    expect(view).toContain(
      '.background((if (isSystemInDarkTheme()) Color(0xFF1F2430) else Color(0xFFF2F4F7)))',
    )
    expect(view).toContain(
      'MvTextStyle.current.merge(TextStyle(color = (if (isSystemInDarkTheme()) Color(0xFFE8ECF3) else Color(0xFF1D2330)), textAlign = TextAlign.Start))',
    )
    expect(view).toContain('private val mvTextStyle0 = TextStyle(color = Color(0xFF2563A8))')
    const activity = file(result, 'MainActivity.kt')
    expect(activity).toContain('DisposableEffect(dark) {\n                enableEdgeToEdge()')
    expect(activity).toContain('MvTheme { Box(Modifier.safeDrawingPadding()) { Card() } }')
    const controls = file(result, 'designsystem/Controls.kt')
    expect(controls).toContain('internal fun MvTheme(content: @Composable () -> Unit)')
    expect(controls).toContain(
      'get() = if (isSystemInDarkTheme()) Color(0xFF7AA7E6) else Color(0xFF2563A8)',
    )
    const desktop = build({ 'Card.vue': card(`${THEME}\n${STYLE}`) }, 'Card.vue', 'compose', {
      platform: 'desktop',
    }).result
    expect(file(desktop, 'Main.kt')).toContain('{ MvTheme { Card() } }')
  })

  it('takes a rule of prefers-color-scheme: dark after the rule it changes', () => {
    const style = `.card { padding: 8; }
.action { color: #2563a8; }
.title { color: #111111; }
@media (prefers-color-scheme: dark) {
  .title { color: #eeeeee; }
}`
    const { result } = build({ 'Card.vue': card(style) }, 'Card.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Views/Card.swift')).toContain(
      '.foregroundStyle(Color(light: Color(red: 17 / 255, green: 17 / 255, blue: 17 / 255), dark: Color(red: 238 / 255, green: 238 / 255, blue: 238 / 255)))',
    )
  })

  it.each([
    [
      'a custom property that nothing declares',
      '.title { color: var(--missing); }',
      'var(--missing) reads a custom property that no :root declares: declare it in the styles of the component, or in the theme of mavis.json',
    ],
    [
      'what is not a color in dark mode',
      '.title { color: #111111; }\n@media (prefers-color-scheme: dark) { .title { font-size: 20; } }',
      'Only colors change when the system is dark: give other properties one value',
    ],
    [
      'a color only in dark mode',
      '@media (prefers-color-scheme: dark) { .title { color: #eeeeee; } }',
      'Text has a color only when the system is dark: give it one outside prefers-color-scheme too',
    ],
    [
      'other properties in :root',
      ':root { color: #111111; }',
      ':root holds custom properties, as --accent: #2563a8',
    ],
    [
      'other media queries',
      '@media (min-width: 600px) { .title { color: #111111; } }',
      '@media is supported for prefers-color-scheme: dark',
    ],
  ])('refuses %s', (_, style, message) => {
    const { result } = build({ 'Card.vue': card(style) }, 'Card.vue', 'swiftui')
    expect(messages(result)).toContain(message)
  })
})

describe('the theme of an app', () => {
  it('gives every component its custom properties, in Vue and React', () => {
    const vue = build({ 'Card.vue': card(STYLE), 'theme.css': THEME }, 'Card.vue', 'swiftui', {
      theme: 'theme.css',
    }).result
    expect(vue.diagnostics).toEqual([])
    expect(file(vue, 'Views/Card.swift')).toContain('Color(light: ')
    const react = build(
      {
        'Card.tsx': `import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import './Card.css'

export default function Card() {
  return (
    <Column className="card">
      <Text className="title" text="Themed" />
      <Button className="action" text="Press" />
    </Column>
  )
}
`,
        'Card.css': STYLE,
        'theme.css': THEME,
      },
      'Card.tsx',
      'compose',
      { theme: 'theme.css' },
    ).result
    expect(react.diagnostics).toEqual([])
    expect(file(react, 'ui/Card.kt')).toContain('isSystemInDarkTheme()')
  })

  it('holds custom properties only', () => {
    const { result } = build(
      { 'Card.vue': card(STYLE), 'theme.css': `${THEME}\n.card { color: #111111; }` },
      'Card.vue',
      'swiftui',
      { theme: 'theme.css' },
    )
    expect(messages(result)).toEqual([
      'A theme holds the custom properties of :root, and .card is styled in the styles of a component',
    ])
  })

  it('is a CSS file that mavis.json names', () => {
    const dir = project({
      'mavis.json': JSON.stringify({ identifier: 'com.example.shop', theme: 'src/theme.css' }),
      'src/theme.css': THEME,
    })
    expect(readConfig(dir).config?.theme).toBe('src/theme.css')
    const missing = project({ 'mavis.json': JSON.stringify({ theme: 'theme.css' }) })
    expect(readConfig(missing).diagnostics.map(({ message }) => message)).toEqual([
      'theme.css cannot be read',
    ])
  })
})
