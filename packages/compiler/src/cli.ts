#!/usr/bin/env node
import type { TranslationsConfig } from './translations.js'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { describeApp, type CompileOptions, type Target } from './compile.js'
import { formatDiagnostic, formatWarning } from './report.js'
import { readConfig } from './config.js'
import { readFlow, type Flow } from './flows.js'
import { deviceList, release, runner } from './run.js'
import { schedule, watchSources } from './watch.js'
import { build, RECORDS, type Written } from './write.js'

const USAGE = `Usage: mavis-compiler build <file.vue | file.tsx | file.dart | app.ts | index.js> ... --out <directory> [--target swiftui|compose] [--platform mobile|desktop]
                      [--app <Name>] [--id <identifier>] [--watch] [--run] [--device <name>] [--flow <flow.json>]...
                      [--release]
       mavis-compiler devices

  --out       where generated source files or an app are written
  --target    swiftui (default) or compose (Android and Compose Desktop)
  --platform  mobile (default) or desktop; selects iOS/macOS or Android/desktop JVM
  --app       generate a runnable project whose root is the first component
  --id        app identifier for local storage, also used as the mobile bundle or application ID
  --watch     build again whenever a source file changes, until Ctrl+C
  --run       build the app with Xcode or Gradle, install it and open it on an iOS simulator or an
              Android device or emulator; with --watch, again on every change, showing what the
              app logs
  --device    the simulator, iPhone, Android device or emulator to run on, by name, a part of its
              name or its serial, as --device "16 pro"; by default the simulator or emulator already
              open, or else the first one, which is started. An iPhone runs an app signed by the
              team of mavis.json. mavis-compiler devices lists what it can name
  --flow      after --run, play a flow of steps on the app, installed afresh for each one: on an
              iOS simulator through XCUITest, on Android through adb. Give it once for each flow
  --release   build what a store takes: an .ipa for App Store Connect or an .aab for Google Play

An app takes its version, build, icon, splash, Apple team and entitlements from mavis.json, at the
root of the project.

A build writes only the files whose contents changed. It removes the files its last run wrote that
it no longer generates, as recorded in <out>/${RECORDS}. A build with errors writes nothing.

Build an existing native screen:
  pnpm dlx @getcortexlabs/mavis-compiler build src/App.vue --app MyApp --out ios

Build it again on every change:
  pnpm dlx @getcortexlabs/mavis-compiler build src/App.vue --app MyApp --out ios --watch

Open it on a simulator, and again on every change:
  pnpm dlx @getcortexlabs/mavis-compiler build src/App.vue --app MyApp --out ios --watch --run

Create a new Vue project:
  pnpm create @getcortexlabs/mavis-compiler my-app --framework vue`

function fail(message: string): never {
  console.error(message)
  process.exit(2)
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h' },
    out: { type: 'string', short: 'o' },
    app: { type: 'string' },
    id: { type: 'string' },
    platform: { type: 'string' },
    target: { type: 'string' },
    watch: { type: 'boolean', short: 'w' },
    run: { type: 'boolean', short: 'r' },
    device: { type: 'string' },
    flow: { type: 'string', multiple: true },
    release: { type: 'boolean' },
  },
})
if (values.help) {
  console.log(USAGE)
  process.exit(0)
}
const [command, ...files] = positionals
if (command === 'devices' && files.length === 0) {
  const lines = await deviceList()
  console.log(
    lines.length
      ? `${lines.join('\n')}\n\nGive one to --run with --device, as in --device "${lines[1]?.trim().replace(/ \(.*$/, '') ?? ''}"`
      : 'No simulator, device or emulator is set up',
  )
  process.exit(0)
}
const target = values.target ?? 'swiftui'
if (target !== 'swiftui' && target !== 'compose') fail('--target must be swiftui or compose')
const platform = values.platform ?? 'mobile'

if (command !== 'build' || files.length === 0 || !values.out) fail(USAGE)
const out = values.out
if (platform !== 'mobile' && platform !== 'desktop') {
  fail(`--platform is mobile or desktop, and not ${platform}`)
}
if (values.id && !values.app) fail('--id is the identifier of an app: give --app its name')
if (values.run && !values.app) fail('--run opens an app: give --app its name')
if (values.run && platform !== 'mobile') {
  fail('--run opens the app on an iOS simulator or an Android device: build for --platform mobile')
}
if (values.device !== undefined && !values.run) fail('--device is where --run opens the app')
if (values.flow?.length && !values.run) fail('--flow plays on the app that --run opens: add --run')
if (values.flow?.length && values.watch) fail('--flow plays once: leave out --watch')
if (values.release && !values.app) fail('--release builds an app: give --app its name')
if (values.release && platform !== 'mobile') {
  fail('--release builds an app for the App Store or Google Play: build for --platform mobile')
}
if (values.release && (values.watch || values.run)) {
  fail('--release builds once: leave out --watch and --run')
}

const flows: Flow[] = []
for (const path of values.flow ?? []) {
  const { flow, diagnostics } = readFlow(path, process.cwd())
  for (const diagnostic of diagnostics) console.error(formatDiagnostic(diagnostic))
  if (!flow) process.exit(2)
  flows.push(flow)
}

const built: Target = target
const root = process.cwd()
const options: CompileOptions = {
  root,
  files: files.map((file) => resolve(root, file)),
  platform,
  target,
}
const watching = values.watch === true
let isOpened = false
let theme: string | undefined
let translations: TranslationsConfig | undefined
let following: (() => void) | undefined
const keeping = watching && values.run === true
const session = (): string => Date.now().toString(36)
let kept = session()

/** The app as it is asked for, and as mavis.json describes it, which is read again each build. */
function described(): CompileOptions['app'] | false {
  const { config, diagnostics } = readConfig(root)
  for (const diagnostic of diagnostics) console.error(formatDiagnostic(diagnostic))
  if (diagnostics.length) return false
  const { identifier, theme: styled, translations: translated, ...store } = config ?? {}
  theme = styled
  translations = translated
  if (values.app === undefined) return undefined
  try {
    return { ...describeApp(values.app, values.id ?? identifier), ...store }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return false
  }
}

const stamp = (): string => (watching ? `[${new Date().toTimeString().slice(0, 8)}] ` : '')
const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`

function summary(written: Written): string {
  const counts = (['created', 'changed', 'removed', 'unchanged'] as const)
    .filter((kind) => written[kind].length > 0)
    .map((kind) => `${written[kind].length} ${kind}`)
  return counts.length > 0 ? counts.join(', ') : 'no files'
}

async function run(): Promise<boolean> {
  const started = performance.now()
  const app = described()
  if (app === false) {
    console.error(`${stamp()}Failed: mavis.json or the app's name is not right`)
    return false
  }
  const { diagnostics, warnings, written } = build(
    {
      ...options,
      app,
      ...(theme && { theme }),
      ...(translations && { translations }),
      ...(keeping && app && { keepState: kept }),
    },
    out,
  )
  const took = `${Math.round(performance.now() - started)} ms`
  for (const diagnostic of diagnostics) console.error(formatDiagnostic(diagnostic))
  for (const warning of warnings ?? []) console.error(formatWarning(warning))
  if (!written) {
    console.error(`${stamp()}Failed in ${took} with ${counted(diagnostics.length, 'error')}`)
    return false
  }
  for (const kind of ['created', 'changed', 'removed'] as const) {
    for (const path of written[kind]) console.log(`${kind} ${join(out, path)}`)
  }
  console.log(`${stamp()}Built ${out} in ${took}: ${summary(written)}`)
  const say = (line: string) => console.log(`${stamp()}${line}`)
  if (app && values.release) {
    const team = app.apple?.team
    return release({ out: resolve(root, out), app: { ...app, team }, target: built, say })
  }
  if (!app || !values.run) return true
  const isChanged = written.created.length + written.changed.length + written.removed.length > 0
  if (isOpened && !isChanged) return true
  const opener = runner({
    out: resolve(root, out),
    app: {
      ...app,
      team: app.apple?.team,
      ...(app.apple?.storekit && { storekit: resolve(root, app.apple.storekit) }),
    },
    target: built,
    device: values.device,
    say,
  })
  following?.()
  following = undefined
  isOpened = await opener.run()
  if (isOpened && watching) {
    following = await opener.follow((line) => console.log(line))
    if (following) say(`Showing what ${app.name} logs, until Ctrl+C`)
    if (process.stdin.isTTY) say('Press r to open it again from its initial state')
  }
  if (!isOpened || !flows.length) return isOpened
  return opener.play(flows)
}

if (!watching) {
  process.exitCode = (await run()) ? 0 : 1
} else {
  const builds = schedule(run, 100, (error) => {
    console.error(
      `${stamp()}${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    )
  })
  const watcher = watchSources(
    root,
    [out],
    () => builds.request(),
    () => (translations ? [translations.folder] : []),
  )
  watcher.on('error', (error) => {
    console.error(`Stopped watching: ${error.message}`)
    process.exit(1)
  })
  const stop = (): void => {
    following?.()
    watcher.close()
    builds.close()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  if (keeping && process.stdin.isTTY) {
    process.stdin.setRawMode(true)
    process.stdin.resume()
    process.stdin.on('data', (key: Buffer) => {
      const pressed = key.toString()
      if (pressed === '\u0003') stop()
      if (pressed.toLowerCase() !== 'r') return
      kept = session()
      builds.request()
    })
  }
  await builds.now()
  console.log('Watching for changes. Press Ctrl+C to stop.')
}
