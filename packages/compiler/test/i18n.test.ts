import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'
import { readConfig } from '../src/config.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-i18n-'))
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

const EN = JSON.stringify({
  home: { greeting: 'Hello, {name}!' },
  cart: {
    items: { zero: 'Your cart is empty', one: '{count} item', other: '{count} items' },
    add: 'Add an item',
  },
})

const PT = JSON.stringify({
  home: { greeting: 'Olá, {name}!' },
  cart: { items: { one: '{count} item', other: '{count} itens' } },
})

const WORDS = `<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@getcortexlabs/mavis-compiler/i18n'

const count = ref(0)
const name = ref('Ana')
</script>

<template>
  <Column>
    <Text :text="t('home.greeting', { name })" />
    <Text :text="t('cart.items', { count })" />
    <Button :text="t('cart.add')" @click="count++" />
  </Column>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  { app = true, translations = true }: { app?: boolean; translations?: boolean } = {},
) {
  const dir = project({ 'locales/en.json': EN, 'locales/pt-BR.json': PT, ...files })
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    ...(app && { app: { name: 'Words', identifier: 'com.example.words' } }),
    ...(translations && { translations: { folder: 'locales', fallback: 'en' } }),
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('translations', () => {
  it('reads a text of the language of the person on SwiftUI', { timeout: 120_000 }, () => {
    const { dir, result } = build({ 'Words.vue': WORDS }, 'Words.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'Views/Words.swift')
    expect(view).toContain('Text(verbatim: MvI18n.t("home.greeting", ["name": name]))')
    expect(view).toContain(
      'Text(verbatim: MvI18n.t("cart.items", ["count": "\\(count)"], count: count))',
    )
    expect(view).toContain('Text(verbatim: MvI18n.t("cart.add"))')
    const table = file(result, 'Support/MvTranslations.swift')
    expect(table).toContain('static let fallback = "en"')
    expect(table).toContain('"cart.items#zero": "Your cart is empty",')
    expect(table).toContain('"pt-BR": [\n            "home.greeting": "Olá, {name}!",')
    expect(file(result, 'Support/MvI18n.swift')).toContain('Locale.preferredLanguages')
    expect(file(result, 'AdditionalInfo.plist')).toContain(
      '<key>CFBundleLocalizations</key><array><string>en</string><string>pt-BR</string></array>',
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
      const checked = typecheck(paths, 'mobile')
      expect(checked.status, checked.stderr).toBe(0)
    }
  })

  it('reads one on Compose, and Android offers the languages in its settings', () => {
    const { result } = build({ 'Words.vue': WORDS }, 'Words.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'ui/Words.kt')
    expect(view).toContain('MvI18n.t("home.greeting", mapOf("name" to __mvState.name))')
    expect(view).toContain(
      'MvI18n.t("cart.items", mapOf("count" to (__mvState.count.toString())), count = __mvState.count)',
    )
    const table = file(result, 'util/Translations.kt')
    expect(table).toContain('internal const val mvFallback = "en"')
    expect(table).toContain('"pt-BR" to ::mvTexts1,')
    expect(table).toContain('"cart.items#other" to "{count} itens",')
    expect(table).toContain('android.os.LocaleList.getDefault()')
    expect(file(result, 'util/I18n.kt')).toContain('internal object MvI18n')
    expect(file(result, 'AndroidManifest.xml')).toContain(
      'android:localeConfig="@xml/locales_config"',
    )
    expect(file(result, 'res/xml/locales_config.xml')).toContain(
      '    <locale android:name="en" />\n    <locale android:name="pt-BR" />',
    )
  })

  it('reads the language of the computer on the desktop', () => {
    const dir = project({ 'locales/en.json': EN, 'Words.vue': WORDS })
    const result = compile({
      root: dir,
      files: [join(dir, 'Words.vue')],
      target: 'compose',
      platform: 'desktop',
      translations: { folder: 'locales', fallback: 'en' },
    })
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'util/Translations.kt')).toContain(
      'listOf(java.util.Locale.getDefault().toLanguageTag())',
    )
  })

  it('is the same in React', () => {
    const { result } = build(
      {
        'Words.tsx': `import { useState } from 'react'
import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { t } from '@getcortexlabs/mavis-compiler/i18n'

export default function Words() {
  const [count] = useState(2)
  return <Text text={t('cart.items', { count })} />
}
`,
      },
      'Words.tsx',
      'swiftui',
      { app: false },
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Views/Words.swift')).toContain(
      'MvI18n.t("cart.items", ["count": "\\(count)"], count: count)',
    )
  })

  it.each([
    [
      'a key that the fallback does not have',
      `t('cart.missing')`,
      'cart.missing is not in en.json',
    ],
    [
      'a plural with no count',
      `t('cart.items')`,
      'cart.items is a plural in en.json: give t the count that chooses its form',
    ],
    [
      'a text whose values are not given',
      `t('home.greeting')`,
      'home.greeting writes {name}, and t is not given name',
    ],
    [
      'a key that is not a string',
      `t(name)`,
      "t takes the key of a translation as a string, and its values in an object, as t('cart.items', { count: items.length })",
    ],
  ])('refuses %s', (_, call, message) => {
    const { result } = build(
      {
        'Words.vue': `<script setup lang="ts">
import { t } from '@getcortexlabs/mavis-compiler/i18n'
import { ref } from 'vue'
const name = ref('cart.add')
</script>

<template>
  <Text :text="${call.replaceAll('"', "'")}" />
</template>
`,
      },
      'Words.vue',
      'swiftui',
    )
    expect(messages(result)).toEqual([message])
  })

  it('needs the translations that mavis.json names', () => {
    const { result } = build({ 'Words.vue': WORDS }, 'Words.vue', 'swiftui', {
      translations: false,
    })
    expect(messages(result)).toEqual([
      't reads the translations of the app, a folder of JSON files that mavis.json names, as "translations": "locales"',
    ])
  })

  it.each([
    [
      'en.json',
      '{ "cart": [] }',
      'cart is a text, the forms of a plural as { "one": …, "other": … }, or keys inside',
    ],
    [
      'en.json',
      '{ "cart": { "one": "a" } }',
      'cart is a plural, whose forms are texts, with other among them',
    ],
    ['en.json', '{', 'en.json is not JSON: '],
    [
      'english.json',
      '{}',
      'english.json is named after the language it translates to, as en.json or pt-BR.json',
    ],
  ])('reads %s %s as translations, or says why not', (name, text, message) => {
    const dir = project({ [`locales/${name}`]: text, 'Words.vue': WORDS })
    const result = compile({
      root: dir,
      files: [join(dir, 'Words.vue')],
      translations: { folder: 'locales', fallback: 'en' },
    })
    expect(messages(result)[0]).toContain(message)
  })

  it('is a folder that mavis.json names, with the language of the fallback', () => {
    const dir = project({
      'mavis.json': JSON.stringify({ translations: 'locales' }),
      'locales/en.json': EN,
    })
    expect(readConfig(dir).config?.translations).toEqual({ folder: 'locales', fallback: 'en' })
    const given = project({
      'mavis.json': JSON.stringify({ translations: { folder: 'locales', fallback: 'pt-BR' } }),
      'locales/pt-BR.json': PT,
    })
    expect(readConfig(given).config?.translations).toEqual({
      folder: 'locales',
      fallback: 'pt-BR',
    })
    const missing = project({ 'mavis.json': JSON.stringify({ translations: 'missing' }) })
    expect(readConfig(missing).diagnostics.map(({ message }) => message)).toEqual([
      'missing cannot be read',
    ])
  })
})
