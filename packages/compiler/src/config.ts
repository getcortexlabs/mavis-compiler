import type { TranslationsConfig } from './translations.js'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type {
  App,
  AppImage,
  Diagnostic,
  FirebaseProject,
  PlistValue,
} from '@rafaelaugusto/mavis-compiler-ir'

export const CONFIG = 'mavis.json'

/** What `mavis.json` adds to an app: what the stores show of it, and how it is signed. */
export type AppConfig = Pick<
  App,
  'version' | 'build' | 'icon' | 'splash' | 'apple' | 'links' | 'push' | 'sentry' | 'maps'
> & {
  identifier?: string
  /** The CSS file whose custom properties every stylesheet of the app reads. */
  theme?: string
  /** The folder of the JSON files of the texts `t(…)` reads, a language each. */
  translations?: TranslationsConfig
}

const KEYS = new Set([
  'identifier',
  'version',
  'build',
  'icon',
  'splash',
  'ios',
  'links',
  'push',
  'theme',
  'translations',
  'sentry',
  'maps',
])
const DSN = /^https?:\/\/[^@\s/]+@[^\s/]+\/\S+$/
const SCHEME = /^[a-z][a-z0-9+.-]*$/
const DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function isPlist(value: unknown): value is PlistValue {
  if (typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isInteger(value)
  if (Array.isArray(value)) return value.every(isPlist)
  return isObject(value) && Object.values(value).every(isPlist)
}

/** The project and the Android apps that a google-services.json describes, or why it does not. */
export function firebaseProject(text: string): FirebaseProject | string {
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch {
    return 'is not JSON'
  }
  const info = isObject(read) ? read.project_info : undefined
  const clients = isObject(read) ? read.client : undefined
  if (
    !isObject(info) ||
    typeof info.project_id !== 'string' ||
    typeof info.project_number !== 'string' ||
    !Array.isArray(clients)
  )
    return 'is not the google-services.json that Firebase gives for an Android app'
  const apps: FirebaseProject['apps'] = []
  for (const client of clients) {
    const about = isObject(client) ? client.client_info : undefined
    const android = isObject(about) ? about.android_client_info : undefined
    const keys = isObject(client) && Array.isArray(client.api_key) ? client.api_key : []
    const key = keys.find((each) => isObject(each) && typeof each.current_key === 'string')
    if (
      isObject(about) &&
      typeof about.mobilesdk_app_id === 'string' &&
      isObject(android) &&
      typeof android.package_name === 'string' &&
      isObject(key)
    )
      apps.push({
        packageName: android.package_name,
        appId: about.mobilesdk_app_id,
        apiKey: key.current_key as string,
      })
  }
  if (!apps.length) return 'has no Android app'
  return {
    projectId: info.project_id,
    projectNumber: info.project_number,
    ...(typeof info.storage_bucket === 'string' && { storageBucket: info.storage_bucket }),
    apps,
  }
}

/** Width, height and whether it has an alpha channel, from the header of a PNG. */
export function pngHeader(
  bytes: Buffer,
): { width: number; height: number; alpha: boolean } | undefined {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(signature)) return undefined
  if (bytes.subarray(12, 16).toString('latin1') !== 'IHDR') return undefined
  const type = bytes[25]!
  let transparent = false
  for (let at = 8; at + 8 <= bytes.length;) {
    const chunk = bytes.subarray(at + 4, at + 8).toString('latin1')
    if (chunk === 'tRNS') transparent = true
    if (chunk === 'IDAT' || chunk === 'IEND') break
    at += 12 + bytes.readUInt32BE(at)
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    alpha: type === 4 || type === 6 || transparent,
  }
}

/**
 * Reads `mavis.json` from the root, when there is one. Each mistake is said where its setting is
 * written, and a config with mistakes gives nothing.
 */
export function readConfig(root: string): { config?: AppConfig; diagnostics: Diagnostic[] } {
  const path = join(root, CONFIG)
  if (!existsSync(path)) return { diagnostics: [] }
  const text = readFileSync(path, 'utf8')
  const diagnostics: Diagnostic[] = []
  const at = (key: string) => {
    const offset = Math.max(0, text.indexOf(`"${key}"`))
    const before = text.slice(0, offset).split('\n')
    const position = { line: before.length, column: before.at(-1)!.length + 1 }
    return { file: CONFIG, start: position, end: position }
  }
  const fail = (key: string, message: string) =>
    diagnostics.push({ code: 'invalid-config', message, span: at(key) })
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch (error) {
    fail('', `${CONFIG} is not JSON: ${error instanceof Error ? error.message : String(error)}`)
    return { diagnostics }
  }
  if (!isObject(read)) {
    fail('', `${CONFIG} holds an object of settings`)
    return { diagnostics }
  }
  for (const key of Object.keys(read)) {
    if (!KEYS.has(key))
      fail(key, `${key} is not a setting of ${CONFIG}: it takes ${[...KEYS].join(', ')}`)
  }
  const config: AppConfig = {}
  const {
    identifier,
    version,
    build,
    icon,
    splash,
    ios,
    links,
    push,
    theme,
    translations,
    sentry,
    maps,
  } = read
  if (identifier !== undefined) {
    if (typeof identifier === 'string') config.identifier = identifier
    else fail('identifier', 'identifier is a string, as in com.example.shop')
  }
  if (version !== undefined) {
    if (typeof version === 'string' && /^\d+(\.\d+){0,2}$/.test(version)) config.version = version
    else fail('version', 'version is one to three numbers with dots between them, as in "1.2.0"')
  }
  if (build !== undefined) {
    if (typeof build === 'number' && Number.isInteger(build) && build >= 1 && build <= 2100000000) {
      config.build = build
    } else fail('build', 'build is a whole number from 1, which grows with each upload')
  }
  const image = (key: string, value: unknown, isIcon: boolean): AppImage | undefined => {
    if (typeof value !== 'string') {
      fail(key, `${key} is the path of a PNG, from the root of the project`)
      return undefined
    }
    let bytes: Buffer
    try {
      bytes = readFileSync(resolve(root, value))
    } catch {
      fail(key, `${value} cannot be read`)
      return undefined
    }
    const header = pngHeader(bytes)
    if (!header) {
      fail(key, `${value} is not a PNG`)
      return undefined
    }
    if (isIcon && (header.width !== 1024 || header.height !== 1024)) {
      fail(
        key,
        `The icon is a PNG of 1024 by 1024 pixels, and ${value} is ${header.width} by ${header.height}`,
      )
      return undefined
    }
    if (isIcon && header.alpha) {
      fail(
        key,
        `The App Store refuses an icon with transparency: save ${value} without an alpha channel`,
      )
      return undefined
    }
    return { contents: bytes.toString('base64'), width: header.width, height: header.height }
  }
  if (icon !== undefined) config.icon = image('icon', icon, true)
  if (splash !== undefined) {
    if (!isObject(splash))
      fail(
        'splash',
        'splash is an object, as in { "image": "assets/logo.png", "background": "#FFFFFF" }',
      )
    else {
      const shown: NonNullable<AppConfig['splash']> = {}
      for (const key of Object.keys(splash)) {
        if (key !== 'image' && key !== 'background')
          fail(key, `splash takes an image and a background, and not ${key}`)
      }
      if (splash.image !== undefined) shown.image = image('image', splash.image, false)
      if (splash.background !== undefined) {
        if (typeof splash.background === 'string' && /^#[0-9A-Fa-f]{6}$/.test(splash.background)) {
          shown.background = splash.background.toUpperCase()
        } else fail('background', 'background is a color as #RRGGBB, as in "#0B1F33"')
      }
      config.splash = shown
    }
  }
  if (ios !== undefined) {
    if (!isObject(ios)) fail('ios', 'ios is an object, as in { "team": "ABCDE12345" }')
    else {
      const apple: NonNullable<AppConfig['apple']> = {}
      for (const key of Object.keys(ios)) {
        if (key !== 'team' && key !== 'entitlements' && key !== 'storekit')
          fail(key, `ios takes a team, entitlements and storekit, and not ${key}`)
      }
      if (ios.team !== undefined) {
        if (typeof ios.team === 'string' && /^[A-Z0-9]{10}$/.test(ios.team)) apple.team = ios.team
        else
          fail(
            'team',
            'team is the ten letters and digits of an Apple developer team, as in "ABCDE12345"',
          )
      }
      if (ios.entitlements !== undefined) {
        if (isObject(ios.entitlements) && Object.values(ios.entitlements).every(isPlist)) {
          apple.entitlements = ios.entitlements as Record<string, PlistValue>
        } else {
          fail(
            'entitlements',
            'entitlements is an object of strings, whole numbers, booleans, arrays and objects',
          )
        }
      }
      if (ios.storekit !== undefined) {
        if (typeof ios.storekit !== 'string' || !ios.storekit.endsWith('.storekit'))
          fail(
            'storekit',
            'storekit is the path of a StoreKit configuration of Xcode, as in "Products.storekit"',
          )
        else if (!existsSync(resolve(root, ios.storekit)))
          fail('storekit', `${ios.storekit} cannot be read`)
        else apple.storekit = ios.storekit
      }
      config.apple = apple
    }
  }
  if (links !== undefined) {
    if (!isObject(links))
      fail(
        'links',
        'links is an object, as in { "scheme": "shop", "domains": ["shop.example.com"] }',
      )
    else {
      const opened: NonNullable<AppConfig['links']> = {}
      for (const key of Object.keys(links)) {
        if (key !== 'scheme' && key !== 'domains')
          fail(key, `links takes a scheme and domains, and not ${key}`)
      }
      const { scheme, domains } = links
      if (scheme !== undefined) {
        if (typeof scheme === 'string' && SCHEME.test(scheme) && !/^https?$/.test(scheme))
          opened.scheme = scheme
        else
          fail(
            'scheme',
            'scheme is the app\'s own, in lowercase letters, digits, +, - and ., as in "shop"',
          )
      }
      if (domains !== undefined) {
        if (
          Array.isArray(domains) &&
          domains.length &&
          domains.every((d) => typeof d === 'string' && DOMAIN.test(d))
        )
          opened.domains = domains as string[]
        else fail('domains', 'domains is a list of host names, as in ["shop.example.com"]')
      }
      config.links = opened
    }
  }
  if (push !== undefined) {
    if (!isObject(push))
      fail('push', 'push is an object, as in { "firebase": "google-services.json" }')
    else {
      for (const key of Object.keys(push)) {
        if (key !== 'firebase') fail(key, `push takes firebase, and not ${key}`)
      }
      const notified: NonNullable<AppConfig['push']> = {}
      if (push.firebase !== undefined) {
        if (typeof push.firebase !== 'string')
          fail(
            'firebase',
            'firebase is the path of the google-services.json of the Firebase project, from the root of the project',
          )
        else {
          let text: string | undefined
          try {
            text = readFileSync(resolve(root, push.firebase), 'utf8')
          } catch {
            fail('firebase', `${push.firebase} cannot be read`)
          }
          const project = text === undefined ? undefined : firebaseProject(text)
          if (typeof project === 'string') fail('firebase', `${push.firebase} ${project}`)
          else if (project) notified.firebase = project
        }
      }
      config.push = notified
    }
  }
  if (sentry !== undefined) {
    const USE =
      'sentry is an object, as in { "dsn": "https://key@o1.ingest.sentry.io/2", "environment": "production" }'
    if (
      !isObject(sentry) ||
      Object.keys(sentry).some((key) => key !== 'dsn' && key !== 'environment')
    )
      fail('sentry', USE)
    else if (typeof sentry.dsn !== 'string' || !DSN.test(sentry.dsn))
      fail('dsn', 'dsn is the DSN of the Sentry project, as in https://key@o1.ingest.sentry.io/2')
    else if (sentry.environment !== undefined && typeof sentry.environment !== 'string')
      fail('environment', 'environment is a name, as in "production"')
    else
      config.sentry = {
        dsn: sentry.dsn,
        ...(typeof sentry.environment === 'string' && { environment: sentry.environment }),
      }
  }
  if (maps !== undefined) {
    if (
      !isObject(maps) ||
      Object.keys(maps).some((key) => key !== 'androidKey') ||
      typeof maps.androidKey !== 'string' ||
      !maps.androidKey.trim()
    )
      fail('maps', 'maps is an object, as in { "androidKey": "the key of the Google Maps SDK" }')
    else config.maps = { androidKey: maps.androidKey }
  }
  if (theme !== undefined) {
    if (typeof theme !== 'string' || !theme.endsWith('.css'))
      fail('theme', 'theme is the path of a CSS file, from the root of the project')
    else if (!existsSync(resolve(root, theme))) fail('theme', `${theme} cannot be read`)
    else config.theme = theme
  }
  if (translations !== undefined) {
    const given = typeof translations === 'string' ? { folder: translations } : translations
    const USE =
      'translations is the folder of a JSON file for each language, as "locales", or { "folder": "locales", "fallback": "pt-BR" }'
    if (!isObject(given) || typeof given.folder !== 'string') fail('translations', USE)
    else if (Object.keys(given).some((key) => key !== 'folder' && key !== 'fallback'))
      fail('translations', USE)
    else if (given.fallback !== undefined && typeof given.fallback !== 'string')
      fail(
        'fallback',
        'fallback is the language of a person whose languages have no translation, as en',
      )
    else if (!existsSync(resolve(root, given.folder)))
      fail('translations', `${given.folder} cannot be read`)
    else config.translations = { folder: given.folder, fallback: given.fallback ?? 'en' }
  }
  return diagnostics.length ? { diagnostics } : { config, diagnostics }
}
