import { accessibilityWarnings } from './accessibility.js'
import { bundledAssets } from './assets.js'
import {
  readTranslations,
  translationDiagnostics,
  type TranslationsConfig,
} from './translations.js'
import { nativeSources } from './implementations.js'
import { readFileSync } from 'node:fs'
import { extname, relative, resolve, sep } from 'node:path'
import type {
  App,
  Backend,
  Diagnostic,
  Frontend,
  Module,
  OutputFile,
  Platform,
  Span,
  ThemeVariables,
} from '@getcortexlabs/mavis-compiler-ir'
import { readTheme } from '@getcortexlabs/mavis-compiler-ui'
import {
  asksForPush,
  BACKGROUND,
  keptState,
  PUSH_TOKEN,
  REPORT_ERROR,
  reportsErrors,
  SIGN_IN_WITH_APPLE,
  signsIn,
  visitStatements,
} from '@getcortexlabs/mavis-compiler-ir'

const SENTRY_COCOA = 'https://github.com/getsentry/sentry-cocoa'
const SENTRY_ANDROID = 'io.sentry:sentry-android:8.68.0'
const SENTRY_JVM = 'io.sentry:sentry:8.68.0'
import { startedComponent, vueFrontend } from '@getcortexlabs/mavis-compiler-vue'
import {
  reactFrontend,
  reactNativeProject,
  registeredComponent,
  registers,
} from '@getcortexlabs/mavis-compiler-react'
import { dartFrontend } from '@getcortexlabs/mavis-compiler-dart'
import { compose } from '@getcortexlabs/mavis-compiler-compose'
import { swiftui } from '@getcortexlabs/mavis-compiler-swiftui'

const frontends = new Map([
  ['.vue', vueFrontend],
  ['.tsx', reactFrontend],
  ['.dart', dartFrontend],
])
export const targets = { swiftui, compose }
export type Target = keyof typeof targets

export interface CompileOptions {
  target?: Target
  /** Diagnostics and generated files name sources relative to this directory. */
  root: string
  files: string[]
  /** Makes an app that opens on the component of the first file, instead of its views alone. */
  app?: Omit<App, 'root'>
  /** Where the views are to run. Mobile, when it is not said. */
  platform?: Platform
  frontend?: Frontend
  backend?: Backend
  /**
   * A session whose builds keep the state of the component the app opens on, and of its stores,
   * from one launch to the next, as --watch --run does.
   */
  keepState?: string
  /** The CSS file, from the root, whose custom properties every stylesheet of the app reads. */
  theme?: string
  /** Where the texts that `t(…)` reads are, as mavis.json names them. */
  translations?: TranslationsConfig
}

export interface CompileResult {
  files: OutputFile[]
  diagnostics: Diagnostic[]
  /** What the app builds with all the same, but should be told: what VoiceOver cannot read. */
  warnings?: Diagnostic[]
}

export function compile(options: CompileOptions): CompileResult {
  let warnings: Diagnostic[] = []
  const result = emitted(options, (module) => {
    warnings = accessibilityWarnings(module)
  })
  return result.diagnostics.length || !warnings.length ? result : { ...result, warnings }
}

function emitted(
  {
    root,
    files,
    app,
    platform,
    frontend,
    target = 'swiftui',
    backend = targets[target],
    keepState,
    theme,
    translations,
  }: CompileOptions,
  lowered: (module: Module) => void,
): CompileResult {
  const [start] = files
  const isNative = start !== undefined && reactNativeProject(resolve(root, start)) !== undefined
  const isStart = (path: string) =>
    isNative
      ? /\.(?:[jt]s|jsx)$/.test(path) || registers(resolve(root, path))
      : path.endsWith('.ts')
  if (!frontend && files.length === 1 && start && isStart(start)) {
    const started = (isNative ? registeredComponent : startedComponent)(resolve(root, start))
    if ('message' in started) {
      const position = { line: 1, column: 1 }
      const span = { file: relative(root, resolve(root, start)), start: position, end: position }
      return { files: [], diagnostics: [{ code: 'unsupported-source', ...started, span }] }
    }
    files = [started.component]
  }
  const [first = ''] = files
  if (!frontend && files.length) {
    const extension = extname(first)
    const invalid = files.find(
      (file) => !frontends.has(extname(file)) || extname(file) !== extension,
    )
    if (invalid) {
      const position = { line: 1, column: 1 }
      return {
        files: [],
        diagnostics: [
          {
            code: 'unsupported-source',
            message: 'Build components from one frontend at a time using .vue, .tsx or .dart files',
            span: { file: relative(root, resolve(root, invalid)), start: position, end: position },
          },
        ],
      }
    }
  }
  const source = frontend ?? frontends.get(extname(first)) ?? vueFrontend
  const themed = theme === undefined ? undefined : readThemeFile(root, theme)
  if (themed && 'diagnostics' in themed) return { files: [], diagnostics: themed.diagnostics }
  const lowering = source.lower({
    root,
    files,
    platform: target === 'swiftui' ? 'ios' : 'android',
    ...(themed && { theme: themed.variables }),
  })
  if (lowering.diagnostics.length > 0) return { files: [], diagnostics: lowering.diagnostics }
  lowered(lowering.module)
  const bundled = bundledAssets(lowering.module, root, resolve(root, first))
  if (bundled.diagnostics.length) return { files: [], diagnostics: bundled.diagnostics }
  const natives = nativeSources(lowering.module, root)
  const translated = translations ? readTranslations(root, translations) : undefined
  if (translated && 'diagnostics' in translated)
    return { files: [], diagnostics: translated.diagnostics }
  const untranslated = translationDiagnostics(lowering.module, translated?.translations)
  if (untranslated.length) return { files: [], diagnostics: untranslated }
  const options = {
    platform,
    ...(translated && { translations: translated.translations }),
    ...(bundled.assets.size && { assets: bundled.assets }),
    ...(natives.size && { natives }),
  }
  if (!app) return backend.emit(lowering.module, options)
  const opened = lowering.module.components.find(
    ({ span }) => resolve(root, span.file) === resolve(root, first),
  )
  if (!opened) throw new Error(`The app has no component to open on in ${first}`)
  if (opened.routeScheme) {
    if (
      (app.links?.scheme && app.links.scheme !== opened.routeScheme) ||
      app.links?.domains?.length
    )
      return {
        files: [],
        diagnostics: [
          {
            code: 'unsupported-link',
            message:
              'Use the same custom scheme in vue-router-ns and mavis.json, without web domains',
            span: opened.span,
          },
        ],
      }
    app = { ...app, links: { scheme: opened.routeScheme } }
  }
  const misplaced = [
    ...linkDiagnostics(lowering.module, opened, app),
    ...backgroundDiagnostics(lowering.module, opened),
    ...(reportsErrors(lowering.module.natives) && !app.sentry
      ? [
          {
            code: 'missing-sentry',
            message:
              'reportError sends to the Sentry project of the app: give mavis.json "sentry": { "dsn": "…" }',
            span: lowering.module.natives!.find(({ name }) => name === REPORT_ERROR)!.span,
          },
        ]
      : []),
    ...(target === 'compose' && platform !== 'desktop'
      ? pushDiagnostics(lowering.module, app)
      : []),
  ]
  if (misplaced.length) return { files: [], diagnostics: misplaced }
  const { push, ...given } = app
  const notified = asksForPush(lowering.module.natives) ? { push: push ?? {} } : {}
  const apple =
    platform !== 'desktop' && signsIn(lowering.module.natives).has(SIGN_IN_WITH_APPLE)
      ? {
          apple: {
            ...given.apple,
            entitlements: {
              ...given.apple?.entitlements,
              'com.apple.developer.applesignin': ['Default'],
            },
          },
        }
      : {}
  const rest = { ...given, ...apple }
  const sentry = app.sentry && {
    permissions: [],
    swiftPackages: [{ url: SENTRY_COCOA, from: '8.58.4', products: ['Sentry'] }],
    dependencies: { android: [SENTRY_ANDROID], desktop: [SENTRY_JVM] },
    repositories: [],
    androidPermissions: ['android.permission.INTERNET'],
    androidMetadata: [
      { name: 'io.sentry.dsn', value: app.sentry.dsn },
      ...(app.sentry.environment
        ? [{ name: 'io.sentry.environment', value: app.sentry.environment }]
        : []),
    ],
    span: opened.span,
  }
  const kept = keepState ? keptState(lowering.module, opened.name, keepState) : lowering.module
  const module = sentry ? { ...kept, requirements: [...(kept.requirements ?? []), sentry] } : kept
  return backend.emit(module, {
    ...options,
    app: { ...rest, ...notified, root: opened.name },
  })
}

/** The custom properties of the theme in mavis.json, or what is wrong with it. */
function readThemeFile(
  root: string,
  path: string,
): { variables: ThemeVariables } | { diagnostics: Diagnostic[] } {
  const shown = path.split(sep).join('/')
  let text = ''
  const position = (offset: number) => {
    const before = text.slice(0, offset).split('\n')
    return { line: before.length, column: before.at(-1)!.length + 1 }
  }
  const span = (start: number, end: number) => ({
    file: shown,
    start: position(start),
    end: position(end),
  })
  try {
    text = readFileSync(resolve(root, path), 'utf8')
  } catch {
    return {
      diagnostics: [{ code: 'missing-theme', message: `${path} cannot be read`, span: span(0, 0) }],
    }
  }
  const diagnostics: Diagnostic[] = []
  const variables = readTheme(text, { span }, diagnostics)
  return diagnostics.length ? { diagnostics } : { variables }
}

/** An Android app that asks for a push token is one of the apps of the Firebase project it names. */
function pushDiagnostics(module: Module, app: Omit<App, 'root'>): Diagnostic[] {
  const asked = module.natives?.find(
    (native) => native.kind === 'function' && native.builtIn && native.name === PUSH_TOKEN,
  )
  if (!asked) return []
  const firebase = app.push?.firebase
  const message = !firebase
    ? 'requestPushToken registers with Firebase on Android: give the google-services.json of the Firebase project in mavis.json, as "push": { "firebase": "google-services.json" }'
    : !firebase.apps.some(({ packageName }) => packageName === app.identifier)
      ? `The Firebase project ${firebase.projectId} has no Android app ${app.identifier}: add it in the Firebase console, and download its google-services.json again`
      : undefined
  return message ? [{ code: 'unsupported-push', message, span: asked.span }] : []
}

/** onLink is in the component the app opens on, which lasts as long as the app, and has links. */
function linkDiagnostics(
  module: Module,
  opened: Module['components'][number],
  app: Omit<App, 'root'>,
): Diagnostic[] {
  const elsewhere = module.components.filter((each) => each.links && each !== opened)
  return [
    ...elsewhere.map((each) => ({
      code: 'unsupported-link',
      message: `onLink is called in ${opened.name}, the component the app opens on, and not in ${each.name}`,
      span: each.span,
    })),
    ...(opened.links && !app.links?.scheme && !app.links?.domains?.length
      ? [
          {
            code: 'unsupported-link',
            message:
              'Name the links that open the app in mavis.json, as "links": { "scheme": "shop" }',
            span: opened.span,
          },
        ]
      : []),
  ]
}

const NO_SCREEN =
  'What runs in the background has no screen: it reads and changes stores, and not the state of a component'

/**
 * What the app runs in the background, from the component it opens on, and only what has no
 * screen: whatever the function reaches through the functions of its component reads no state
 * of the component and none of its props.
 */
function backgroundDiagnostics(module: Module, opened: Module['components'][number]): Diagnostic[] {
  const found: Diagnostic[] = module.components
    .filter((each) => each.background && each !== opened)
    .map((each) => ({
      code: 'unsupported-background',
      message: `onBackgroundRefresh is called in ${opened.name}, the component the app opens on, and not in ${each.name}`,
      span: each.span,
    }))
  if (!opened.background) return found
  const functions = new Map(opened.functions.map((each) => [each.name, each]))
  const reached = new Set<string>()
  const pending = [BACKGROUND]
  let touched: Span | undefined
  const owned = (node: { kind: string; store?: string }) =>
    ((node.kind === 'state' || node.kind === 'computed') && !node.store) || node.kind === 'prop'
  const reach = (name: string, native?: true, shared?: true) => {
    if (!native && !shared && functions.has(name) && !reached.has(name)) pending.push(name)
  }
  while (pending.length && !touched) {
    const name = pending.pop()!
    reached.add(name)
    let at = functions.get(name)!.span
    visitStatements(functions.get(name)!.body, {
      statement(node) {
        at = node.span
        if (node.kind === 'call') reach(node.function, node.native, node.shared)
      },
      write(target) {
        let place: { kind: string; store?: string; of?: unknown } = target
        while (place.kind === 'member' && place.of) place = place.of as typeof place
        if (owned(place)) touched ??= at
      },
      expression(node) {
        if (owned(node)) touched ??= at
        if (node.kind === 'invoke') reach(node.function, node.native, node.shared)
      },
    })
  }
  if (touched) found.push({ code: 'unsupported-background', message: NO_SCREEN, span: touched })
  return found
}

const NAME = /^[A-Za-z][A-Za-z0-9]*$/
const IDENTIFIER = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

/**
 * What an app is called and told apart by, as they were asked for. The identifier that an app is
 * not given is one to try it with, and not one to release it under.
 */
export function describeApp(name: string, identifier?: string): Pick<App, 'name' | 'identifier'> {
  if (!NAME.test(name)) {
    throw new Error(`An app is called by letters and digits, starting with a letter: ${name}`)
  }
  const given = identifier ?? `com.example.${name.toLowerCase()}`
  if (!IDENTIFIER.test(given)) {
    throw new Error(
      `An identifier is words with dots between them, as in com.example.app: ${given}`,
    )
  }
  return { name, identifier: given }
}
