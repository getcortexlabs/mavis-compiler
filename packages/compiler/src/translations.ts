import { readdirSync, readFileSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import type {
  Diagnostic,
  Module,
  Span,
  Translated,
  Translations,
} from '@getcortexlabs/mavis-compiler-ir'
import { PLURAL_CATEGORIES, placeholders, translationsOf } from '@getcortexlabs/mavis-compiler-ir'

/** Where the translations of an app are, as mavis.json names them. */
export interface TranslationsConfig {
  folder: string
  fallback: string
}

const TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/
const CODE = 'invalid-translations'

/** The texts of the JSON files of a folder, a language each, or what is wrong with them. */
export function readTranslations(
  root: string,
  { folder, fallback }: TranslationsConfig,
): { translations: Translations } | { diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = []
  const languages = new Map<string, Map<string, Translated>>()
  const directory = resolve(root, folder)
  let names: string[] = []
  try {
    names = readdirSync(directory).filter((name) => extname(name) === '.json')
  } catch {
    names = []
  }
  for (const name of names.sort()) {
    const path = join(directory, name)
    const shown = relative(root, path).split('\\').join('/')
    const text = readFileSync(path, 'utf8')
    const at = (key?: string): Span => {
      const offset = key === undefined ? 0 : Math.max(0, text.indexOf(`"${key.split('.').at(-1)}"`))
      const before = text.slice(0, offset).split('\n')
      const position = { line: before.length, column: before.at(-1)!.length + 1 }
      return { file: shown, start: position, end: position }
    }
    const language = basename(name, '.json')
    if (!TAG.test(language)) {
      diagnostics.push({
        code: CODE,
        message: `${name} is named after the language it translates to, as en.json or pt-BR.json`,
        span: at(),
      })
      continue
    }
    let read: unknown
    try {
      read = JSON.parse(text)
    } catch (error) {
      diagnostics.push({
        code: CODE,
        message: `${name} is not JSON: ${error instanceof Error ? error.message : String(error)}`,
        span: at(),
      })
      continue
    }
    const texts = new Map<string, Translated>()
    const add = (value: unknown, key: string) => {
      if (typeof value === 'string') return void texts.set(key, value)
      if (!isObject(value) || (key !== '' && Object.keys(value).length === 0)) {
        diagnostics.push({
          code: CODE,
          message: `${key} is a text, the forms of a plural as { "one": …, "other": … }, or keys inside`,
          span: at(key),
        })
        return
      }
      const keys = Object.keys(value)
      if (
        key !== '' &&
        keys.every((one) => (PLURAL_CATEGORIES as readonly string[]).includes(one))
      ) {
        if (!('other' in value) || keys.some((one) => typeof value[one] !== 'string')) {
          diagnostics.push({
            code: CODE,
            message: `${key} is a plural, whose forms are texts, with other among them`,
            span: at(key),
          })
          return
        }
        texts.set(key, value as Translated)
        return
      }
      for (const one of keys) add(value[one], key === '' ? one : `${key}.${one}`)
    }
    add(read, '')
    languages.set(language, texts)
  }
  if (!languages.has(fallback) && !diagnostics.length)
    diagnostics.push({
      code: CODE,
      message: `${folder} has no ${fallback}.json, the language of a person whose languages have none`,
      span: { file: 'mavis.json', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
    })
  return diagnostics.length ? { diagnostics } : { translations: { fallback, languages } }
}

/** Every key that `t(…)` reads is in the fallback, as a plural when a count is given, with its values. */
export function translationDiagnostics(
  module: Module,
  translations: Translations | undefined,
): Diagnostic[] {
  const used = translationsOf(module)
  if (!used.length) return []
  if (!translations)
    return used.slice(0, 1).map(({ span }) => ({
      code: 'missing-translations',
      message:
        't reads the translations of the app, a folder of JSON files that mavis.json names, as "translations": "locales"',
      span,
    }))
  const fallback = translations.languages.get(translations.fallback)!
  const file = `${translations.fallback}.json`
  return used.flatMap(({ node, span }): Diagnostic[] => {
    const text = fallback.get(node.key)
    if (text === undefined)
      return [{ code: 'missing-translation', message: `${node.key} is not in ${file}`, span }]
    if (typeof text !== 'string' && !node.count)
      return [
        {
          code: 'missing-translation',
          message: `${node.key} is a plural in ${file}: give t the count that chooses its form`,
          span,
        },
      ]
    const given = new Set(node.values.map(({ name }) => name))
    const missing = [...placeholders(text)].filter((name) => !given.has(name))
    return missing.map((name) => ({
      code: 'missing-translation',
      message: `${node.key} writes {${name}}, and t is not given ${name}`,
      span,
    }))
  })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
