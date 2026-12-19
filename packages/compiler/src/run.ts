import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { dirname, join, resolve } from 'node:path'
import { kotlinPackage } from '@getcortexlabs/mavis-compiler-compose'
import type { Target } from './compile.js'
import { iosFailure, playOnAndroid } from './drive.js'
import { DRIVER, DRIVER_FILES } from './driver.js'
import { describeStep, type Flow } from './flows.js'
import { androidReader, appleLine, origins, traced } from './logs.js'

export interface Ran {
  code: number
  output: string
}

/** What a run asks of the machine: the commands it runs, and the time it waits. */
export interface Machine {
  exec(
    command: string,
    args: readonly string[],
    options?: { cwd?: string; env?: NodeJS.ProcessEnv },
  ): Promise<Ran>
  /** Starts a program that outlives the run, as an emulator does. */
  start(command: string, args: readonly string[]): void
  /** Starts a program and hands each line it writes, until what it gives back stops it. */
  follow(command: string, args: readonly string[], line: (text: string) => void): () => void
  /** What a file holds, or undefined when there is no file there. */
  read(path: string): string | undefined
  sleep(ms: number): Promise<void>
  exists(path: string): boolean
  write(path: string, contents: string): void
  list(directory: string): string[]
  env: NodeJS.ProcessEnv
  platform: NodeJS.Platform
  home: string
}

export const MACHINE: Machine = {
  exec: (command, args, options = {}) =>
    new Promise((settle) => {
      execFile(
        command,
        [...args],
        { ...options, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
          const missing = error && (error as NodeJS.ErrnoException).code === 'ENOENT'
          settle({
            code,
            output: missing ? `${command} was not found` : `${stdout}${stderr}`,
          })
        },
      )
    }),
  start(command, args) {
    spawn(command, [...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  },
  follow(command, args, line) {
    const child = spawn(command, [...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    child.on('error', () => {})
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on('line', line)
    return () => {
      child.kill()
    }
  },
  read(path) {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return undefined
    }
  },
  sleep: (ms) => new Promise((wake) => setTimeout(wake, ms)),
  exists: existsSync,
  write(path, contents) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  },
  list: (directory) => (existsSync(directory) ? readdirSync(directory) : []),
  env: process.env,
  platform: process.platform,
  home: homedir(),
}

export interface RunOptions {
  /** Where the build writes the app. */
  out: string
  app: { name: string; identifier: string; team?: string; storekit?: string }
  target: Target
  /**
   * A simulator or an iPhone by name or identifier, or an Android device by serial or model or an
   * emulator by name. A part of a name does, when no other name holds it.
   */
  device?: string
  say(line: string): void
}

/** Builds the native app that a build wrote, installs it and opens it again. */
export interface Runner {
  run(): Promise<boolean>
  /** Plays each flow on the app that run opened, installed afresh: whether every one passed. */
  play(flows: Flow[]): Promise<boolean>
  /**
   * Hands what the app that run opened logs, and its crashes, each place in a generated file
   * followed by its source, until what it gives back stops it.
   */
  follow(write: (line: string) => void): Promise<(() => void) | undefined>
}

/** Says how a flow went, and where the step that failed is written. */
function told(
  flow: Flow,
  failed: { step: number; message: string } | undefined,
  say: (line: string) => void,
): boolean {
  if (!failed) {
    say(`Passed ${flow.name} (${flow.file})`)
    return true
  }
  const step = flow.steps[failed.step]
  const line = flow.lines[failed.step] ?? 1
  say(
    `${flow.file}:${line}: error: ${flow.name}, step ${failed.step + 1}${step ? `, ${describeStep(step)}` : ''}: ${failed.message}`,
  )
  return false
}

export interface Simulator {
  name: string
  udid: string
  state: string
  isAvailable?: boolean
  runtime: string
}

const version = (runtime: string): number[] =>
  (/iOS-([\d-]+)$/.exec(runtime)?.[1] ?? '0').split('-').map(Number)

const newer = (a: number[], b: number[]): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const order = (b[i] ?? 0) - (a[i] ?? 0)
    if (order !== 0) return order
  }
  return 0
}

/** The iOS simulators that `simctl list devices available --json` lists, the newest iOS first. */
export function simulators(listed: string): Simulator[] {
  const { devices } = JSON.parse(listed) as {
    devices: Record<string, Omit<Simulator, 'runtime'>[]>
  }
  return Object.entries(devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .sort(([a], [b]) => newer(version(a), version(b)))
    .flatMap(([runtime, found]) =>
      found
        .filter(({ isAvailable }) => isAvailable !== false)
        .map((device) => ({ ...device, runtime })),
    )
}

/** An iPhone or iPad paired with this Mac, which an app is signed for to run on. */
export interface AppleDevice {
  name: string
  udid: string
  connected: boolean
}

/** The iPhones and iPads paired with this Mac, or none when Xcode cannot list them. */
async function paired(machine: Machine): Promise<AppleDevice[]> {
  const listed = await machine.exec('xcrun', [
    'devicectl',
    'list',
    'devices',
    '--json-output',
    '-',
    '--quiet',
  ])
  return listed.code === 0 ? appleDevices(listed.output) : []
}

/** The iPhones and iPads that `devicectl list devices --json-output` lists as paired. */
export function appleDevices(listed: string): AppleDevice[] {
  interface Listed {
    hardwareProperties?: { udid?: string; platform?: string; reality?: string }
    deviceProperties?: { name?: string; bootState?: string }
    connectionProperties?: { pairingState?: string; tunnelState?: string; transportType?: string }
  }
  let devices: Listed[]
  try {
    const json = listed.slice(listed.indexOf('{'), listed.lastIndexOf('}') + 1)
    devices = (JSON.parse(json) as { result?: { devices?: Listed[] } }).result?.devices ?? []
  } catch {
    return []
  }
  return devices.flatMap(
    ({ hardwareProperties: hardware, deviceProperties, connectionProperties }) =>
      hardware?.udid &&
      hardware.reality === 'physical' &&
      hardware.platform === 'iOS' &&
      connectionProperties?.pairingState === 'paired'
        ? [
            {
              name: deviceProperties?.name ?? hardware.udid,
              udid: hardware.udid,
              // CoreDevice opens an idle USB tunnel on demand when Xcode builds.
              connected:
                connectionProperties.tunnelState === 'connected' ||
                (connectionProperties.transportType === 'wired' &&
                  deviceProperties?.bootState === 'booted'),
            },
          ]
        : [],
  )
}

/** A name as it is compared: in lowercase, with plain apostrophes, and spaces for underscores. */
const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The one asked for of what is found: by an identifier, else by a whole name, else by the only
 * name that holds each word asked, as `16 pro` does `iPhone 16 Pro`. Else the names that could be
 * meant, which are none when no name holds the words.
 */
export function named<T>(
  found: readonly T[],
  wanted: string,
  ids: (each: T) => readonly string[],
  names: (each: T) => readonly string[],
): T | string[] {
  const exact = wanted.toLowerCase()
  const byId = found.find((each) => ids(each).some((id) => id.toLowerCase() === exact))
  if (byId) return byId
  const asked = plain(wanted)
  const whole = found.find((each) => names(each).some((name) => plain(name) === asked))
  if (whole) return whole
  const words = asked.split(' ')
  const holding = found.filter((each) =>
    names(each).some((name) => words.every((word) => plain(name).includes(word))),
  )
  const meant = [...new Set(holding.map((each) => names(each)[0]!))]
  return meant.length === 1 ? holding[0]! : meant
}

const either = (names: readonly string[]): string =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names.join('')

/**
 * The simulator or device to run on: the one asked for by name or identifier, or else the
 * simulator already open, or else the first iPhone of the newest iOS. A string says why there is
 * none.
 */
export function pickSimulator(
  found: Simulator[],
  wanted?: string,
  devices: AppleDevice[] = [],
): Simulator | AppleDevice | string {
  if (wanted !== undefined) {
    const all: (Simulator | AppleDevice)[] = [...found, ...devices]
    const picked = named(
      all,
      wanted,
      ({ udid }) => [udid],
      ({ name }) => [name],
    )
    if (!Array.isArray(picked)) return picked
    if (picked.length) return `${wanted} could be ${either(picked)}: give more of its name`
    const names = [...new Set(all.map(({ name }) => name))]
    return `There is no iOS ${devices.length ? 'simulator or device' : 'simulator'} called ${wanted}${names.length ? `: try ${names.join(', ')}` : ''}`
  }
  const chosen =
    found.find(({ state }) => state === 'Booted') ??
    found.find(({ name }) => name.startsWith('iPhone')) ??
    found[0]
  return chosen ?? 'No iOS simulator is installed: add one in Xcode, under Settings, Components'
}

/** The serials of the Android devices and emulators that `adb devices` lists as ready. */
export function androidDevices(listed: string): string[] {
  return listed
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial!)
}

/** The model of each device that `adb devices -l` lists, as `Pixel 8` for `model:Pixel_8`. */
export function androidModels(listed: string): Map<string, string> {
  const models = new Map<string, string>()
  for (const line of listed.split('\n').slice(1)) {
    const [serial, ...rest] = line.trim().split(/\s+/)
    const model = rest.find((part) => part.startsWith('model:'))
    if (serial && model) models.set(serial, model.slice('model:'.length).replace(/_/g, ' '))
  }
  return models
}

export type AndroidChoice = { serial: string } | { emulator: string }

/**
 * The device to run on: the one asked for by serial, by the name of the emulator it is or by its
 * model, or an emulator asked for by name, which is started unless it runs; or else the first
 * device connected, or else the first emulator, which is started. A string says why there is none.
 */
export function pickAndroid(
  serials: string[],
  emulators: string[],
  wanted?: string,
  known: ReadonlyMap<string, readonly string[]> = new Map(),
): AndroidChoice | string {
  if (wanted !== undefined) {
    const running = new Set(serials.flatMap((serial) => known.get(serial) ?? []))
    const choices: (AndroidChoice & { names: readonly string[] })[] = [
      ...serials.map((serial) => ({ serial, names: [...(known.get(serial) ?? []), serial] })),
      ...emulators
        .filter((emulator) => !running.has(emulator))
        .map((emulator) => ({ emulator, names: [emulator] })),
    ]
    const picked = named(
      choices,
      wanted,
      (choice) => ('serial' in choice ? [choice.serial] : []),
      ({ names }) => names,
    )
    if (!Array.isArray(picked))
      return 'serial' in picked ? { serial: picked.serial } : { emulator: picked.emulator }
    if (picked.length) return `${wanted} could be ${either(picked)}: give more of its name`
    const listed = choices.map(({ names }) => names[0]!)
    return `There is no Android device or emulator called ${wanted}${listed.length ? `: try ${listed.join(', ')}` : ''}`
  }
  const [serial] = serials
  if (serial) return { serial }
  const [emulator] = emulators
  if (emulator) return { emulator }
  return 'No Android device is connected and no emulator is set up: create one in the Device Manager of Android Studio'
}

/** The lines of a failed build that say what failed, or its end when none does. */
export function failure(output: string): string {
  const lines = output.split('\n').map((line) => line.trimEnd())
  const errors = lines.filter((line) => /\berror\b[:]|^e: |FAILURE:|What went wrong/.test(line))
  const shown =
    errors.length > 0 ? [...new Set(errors)].slice(0, 20) : lines.filter(Boolean).slice(-20)
  return shown.join('\n')
}

const seconds = (started: number): string =>
  `${((performance.now() - started) / 1000).toFixed(1)} s`

export function runner(options: RunOptions, machine: Machine = MACHINE): Runner {
  return options.target === 'swiftui' ? onSimulator(options, machine) : onAndroid(options, machine)
}

/**
 * Where Xcode builds an app: the folder of its Xcode project, when it has entitlements, or else
 * its Swift package. Both name their scheme after the app.
 */
function xcode(out: string, name: string, machine: Machine): { cwd: string; args: string[] } {
  const folder = resolve(out, name)
  if (machine.exists(join(folder, `${name}.xcodeproj`))) {
    return { cwd: folder, args: ['-project', `${name}.xcodeproj`, '-scheme', name] }
  }
  return { cwd: resolve(out, `${name}.swiftpm`), args: ['-scheme', name] }
}

function onSimulator({ out, app, device, say }: RunOptions, machine: Machine): Runner {
  const derived = resolve(out, '.build', 'xcode')
  const built = join(derived, 'Build', 'Products', 'Debug-iphonesimulator', `${app.name}.app`)
  const xcrun = (...args: string[]) => machine.exec('xcrun', args)
  let playing: string | undefined
  let onDevice: string | undefined

  /** Builds the app signed by its team, installs it on a device and opens it. */
  async function runOnDevice(chosen: AppleDevice, started: number): Promise<boolean> {
    if (!chosen.connected) {
      say(`${chosen.name} is not connected: connect it, unlock it, and try again`)
      return false
    }
    if (!app.team) {
      say(`${chosen.name} runs an app signed by a team: give "ios": { "team": "…" } in mavis.json`)
      return false
    }
    say(`Building ${app.name} for ${chosen.name}…`)
    const project = xcode(out, app.name, machine)
    const compiled = await machine.exec(
      'xcodebuild',
      [
        ...project.args,
        '-destination',
        `id=${chosen.udid}`,
        '-derivedDataPath',
        derived,
        '-allowProvisioningUpdates',
        `DEVELOPMENT_TEAM=${app.team}`,
        '-quiet',
        'build',
      ],
      { cwd: project.cwd },
    )
    if (compiled.code !== 0) {
      say(`Xcode could not build ${app.name}:\n${failure(compiled.output)}`)
      return false
    }
    const product = join(derived, 'Build', 'Products', 'Debug-iphoneos', `${app.name}.app`)
    const installed = await xcrun(
      'devicectl',
      'device',
      'install',
      'app',
      '--device',
      chosen.udid,
      product,
    )
    if (installed.code !== 0) {
      say(`${app.name} could not be installed on ${chosen.name}:\n${failure(installed.output)}`)
      return false
    }
    const opened = await xcrun(
      'devicectl',
      'device',
      'process',
      'launch',
      '--device',
      chosen.udid,
      '--terminate-existing',
      app.identifier,
    )
    if (opened.code !== 0) {
      say(
        `${app.name} could not be opened on ${chosen.name}, which may be locked:\n${failure(opened.output)}`,
      )
      return false
    }
    say(`Opened ${app.name} on ${chosen.name} in ${seconds(started)}`)
    onDevice = chosen.name
    return true
  }

  return {
    async follow(write) {
      if (onDevice) {
        write(`What ${app.name} logs on ${onDevice} shows in Console, on this Mac`)
        return undefined
      }
      if (!playing) return undefined
      const from = origins(out, machine)
      const process = JSON.stringify(app.name)
      const predicate = `subsystem == ${JSON.stringify(app.identifier)} OR (process == ${process} AND (messageType == fault OR eventMessage CONTAINS "Fatal error"))`
      return machine.follow(
        'xcrun',
        [
          'simctl',
          'spawn',
          playing,
          'log',
          'stream',
          '--style',
          'compact',
          '--level',
          'debug',
          '--predicate',
          predicate,
        ],
        (line) => {
          const shown = appleLine(line)
          if (shown !== undefined) write(traced(shown, from))
        },
      )
    },
    async play(flows) {
      if (onDevice) {
        say('Flows play on an iOS simulator: give --device the name of one')
        return false
      }
      if (!playing) return false
      const driver = resolve(out, '.build', 'driver')
      for (const [path, contents] of Object.entries(DRIVER_FILES))
        machine.write(join(driver, path), contents)
      const xcodebuild = (flow: string, ...args: string[]) =>
        machine.exec(
          'xcodebuild',
          [
            '-project',
            `${DRIVER}.xcodeproj`,
            '-scheme',
            DRIVER,
            '-destination',
            `platform=iOS Simulator,id=${playing}`,
            '-derivedDataPath',
            join(driver, '.build'),
            ...args,
          ],
          {
            cwd: driver,
            env: {
              ...machine.env,
              TEST_RUNNER_MAVIS_APP: app.identifier,
              TEST_RUNNER_MAVIS_FLOW: flow,
              TEST_RUNNER_MAVIS_STOREKIT: app.storekit ?? '',
              TEST_RUNNER_MAVIS_APP_PATH: built,
            },
          },
        )
      say('Building the driver of the flows…')
      const prepared = await xcodebuild('[]', '-quiet', 'build-for-testing')
      if (prepared.code !== 0) {
        say(`Xcode could not build the driver of the flows:\n${failure(prepared.output)}`)
        return false
      }
      let passed = true
      for (const flow of flows) {
        say(`Playing ${flow.name}…`)
        await xcrun('simctl', 'terminate', playing, app.identifier)
        await xcrun('simctl', 'uninstall', playing, app.identifier)
        const installed = await xcrun('simctl', 'install', playing, built)
        if (installed.code !== 0) {
          say(`${app.name} could not be installed again:\n${failure(installed.output)}`)
          return false
        }
        const ran = await xcodebuild(
          JSON.stringify(flow.steps),
          'test-without-building',
          `-only-testing:${DRIVER}UITests/Flow/testFlow`,
        )
        const failed =
          ran.code === 0
            ? undefined
            : (iosFailure(ran.output) ?? { step: -1, message: failure(ran.output) })
        passed = told(flow, failed, say) && passed
      }
      return passed
    },
    async run() {
      if (machine.platform !== 'darwin') {
        say('An iOS simulator runs on a Mac')
        return false
      }
      const started = performance.now()
      const listed = await xcrun('simctl', 'list', 'devices', 'available', '--json')
      if (listed.code !== 0) {
        say(`Could not list the iOS simulators, as Xcode is needed:\n${failure(listed.output)}`)
        return false
      }
      const chosen = pickSimulator(
        simulators(listed.output),
        device,
        device === undefined ? [] : await paired(machine),
      )
      if (typeof chosen === 'string') {
        say(chosen)
        return false
      }
      if (!('state' in chosen)) return runOnDevice(chosen, started)
      if (chosen.state !== 'Booted') {
        say(`Starting ${chosen.name}…`)
        const booted = await xcrun('simctl', 'bootstatus', chosen.udid, '-b')
        if (booted.code !== 0) {
          say(`${chosen.name} did not start:\n${failure(booted.output)}`)
          return false
        }
      }
      await machine.exec('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', chosen.udid])
      say(`Building ${app.name} for ${chosen.name}…`)
      const project = xcode(out, app.name, machine)
      const compiled = await machine.exec(
        'xcodebuild',
        [
          ...project.args,
          '-destination',
          `platform=iOS Simulator,id=${chosen.udid}`,
          '-derivedDataPath',
          derived,
          '-quiet',
          'build',
        ],
        { cwd: project.cwd },
      )
      if (compiled.code !== 0) {
        say(`Xcode could not build ${app.name}:\n${failure(compiled.output)}`)
        return false
      }
      const installed = await xcrun('simctl', 'install', chosen.udid, built)
      if (installed.code !== 0) {
        say(`${app.name} could not be installed on ${chosen.name}:\n${failure(installed.output)}`)
        return false
      }
      const opened = await xcrun(
        'simctl',
        'launch',
        '--terminate-running-process',
        chosen.udid,
        app.identifier,
      )
      if (opened.code !== 0) {
        say(`${app.name} could not be opened on ${chosen.name}:\n${failure(opened.output)}`)
        return false
      }
      say(`Opened ${app.name} on ${chosen.name} in ${seconds(started)}`)
      playing = chosen.udid
      return true
    },
  }
}

/**
 * What --device can name, as lines to show: the iOS simulators, the iPhones and iPads paired with
 * this Mac, and the Android devices connected and emulators set up.
 */
export async function deviceList(machine: Machine = MACHINE): Promise<string[]> {
  const lines: string[] = []
  const section = (title: string, rows: string[]) => {
    if (!rows.length) return
    if (lines.length) lines.push('')
    lines.push(title, ...rows.map((row) => `  ${row}`))
  }
  if (machine.platform === 'darwin') {
    const listed = await machine.exec('xcrun', ['simctl', 'list', 'devices', 'available', '--json'])
    const found = listed.code === 0 ? simulators(listed.output) : []
    const seen = new Set<string>()
    section(
      'iOS simulators',
      found.flatMap(({ name, runtime, state }) => {
        if (seen.has(name)) return []
        seen.add(name)
        return [`${name} (iOS ${version(runtime).join('.')}${state === 'Booted' ? ', open' : ''})`]
      }),
    )
    section(
      'iPhones and iPads',
      (await paired(machine)).map(
        ({ name, connected }) => `${name} (${connected ? 'connected' : 'not connected'})`,
      ),
    )
  }
  const home = androidHome(machine)
  const windows = machine.platform === 'win32'
  const tool = (folder: string, name: string) =>
    home ? join(home, folder, windows ? `${name}.exe` : name) : name
  const adb = (...args: string[]) => machine.exec(tool('platform-tools', 'adb'), args)
  const listed = await adb('devices', '-l').catch(() => ({ code: 1, output: '' }))
  const serials = listed.code === 0 ? androidDevices(listed.output) : []
  const models = androidModels(listed.code === 0 ? listed.output : '')
  const running = new Set<string>()
  const connected: string[] = []
  for (const serial of serials) {
    let name = models.get(serial) ?? serial
    if (serial.startsWith('emulator-')) {
      const avd = await adb('-s', serial, 'emu', 'avd', 'name')
      const given = avd.code === 0 ? avd.output.split('\n')[0]?.trim() : undefined
      if (given && given !== 'OK') {
        running.add(given)
        name = given
      }
    }
    connected.push(`${name} (${serial})`)
  }
  const emulators = await machine
    .exec(tool('emulator', 'emulator'), ['-list-avds'])
    .catch(() => ({ code: 1, output: '' }))
  const avds =
    emulators.code === 0
      ? emulators.output
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => /^[\w.-]+$/.test(line) && !running.has(line))
      : []
  section('Android', [...connected, ...avds.map((avd) => `${avd} (emulator, started when chosen)`)])
  return lines
}

/** Where the Android SDK is: as the environment says, or where Android Studio puts it. */
function androidHome(machine: Machine): string | undefined {
  const given = machine.env.ANDROID_HOME ?? machine.env.ANDROID_SDK_ROOT
  if (given) return given
  const usual =
    machine.platform === 'darwin'
      ? join(machine.home, 'Library', 'Android', 'sdk')
      : machine.platform === 'win32'
        ? join(machine.env.LOCALAPPDATA ?? join(machine.home, 'AppData', 'Local'), 'Android', 'Sdk')
        : join(machine.home, 'Android', 'Sdk')
  return machine.exists(usual) ? usual : undefined
}

function onAndroid({ out, app, device, say }: RunOptions, machine: Machine): Runner {
  const project = resolve(out, app.name)
  const home = androidHome(machine)
  const windows = machine.platform === 'win32'
  const tool = (folder: string, name: string) =>
    home ? join(home, folder, windows ? `${name}.exe` : name) : name
  const adb = (...args: string[]) => machine.exec(tool('platform-tools', 'adb'), args)
  const env = { ...machine.env, ...(home && { ANDROID_HOME: home }) }
  const activity = `${app.identifier}/${kotlinPackage(app.identifier)}.MainActivity`
  let playing: string | undefined
  let openedAt = ''
  const logcat = tool('platform-tools', 'adb')

  /** Starts an emulator and waits until Android has started on it. */
  async function boot(emulator: string): Promise<string | undefined> {
    const before = new Set(androidDevices((await adb('devices')).output))
    say(`Starting ${emulator}…`)
    machine.start(tool('emulator', 'emulator'), ['-avd', emulator])
    for (let waited = 0; waited < 600; waited++) {
      await machine.sleep(1000)
      const serial = androidDevices((await adb('devices')).output).find(
        (found) => !before.has(found) && found.startsWith('emulator-'),
      )
      if (!serial) continue
      const started = await adb('-s', serial, 'shell', 'getprop', 'sys.boot_completed')
      if (started.output.trim() === '1') return serial
    }
    return undefined
  }

  return {
    async follow(write) {
      const serial = playing
      if (!serial) return undefined
      const since = openedAt ? ['-T', openedAt] : ['-T', '1']
      return machine.follow(
        logcat,
        ['-s', serial, 'logcat', ...since, '-v', 'tag', 'Mavis:V', 'AndroidRuntime:E', '*:S'],
        androidReader(app.identifier, origins(out, machine), write),
      )
    },
    async play(flows) {
      const serial = playing
      if (!serial) return false
      let passed = true
      for (const flow of flows) {
        say(`Playing ${flow.name}…`)
        const failed = await playOnAndroid(flow, {
          adb: (...args) => adb('-s', serial, ...args),
          sleep: (ms) => machine.sleep(ms),
          identifier: app.identifier,
          activity,
        })
        passed = told(flow, failed, say) && passed
      }
      return passed
    },
    async run() {
      const started = performance.now()
      const listed = await adb('devices', '-l')
      if (listed.code !== 0) {
        say(
          `Could not list the Android devices, as the Android SDK is needed:\n${failure(listed.output)}`,
        )
        return false
      }
      const emulators = await machine.exec(tool('emulator', 'emulator'), ['-list-avds'])
      const avds =
        emulators.code === 0 ? emulators.output.split('\n').map((line) => line.trim()) : []
      const serials = androidDevices(listed.output)
      const known = new Map<string, string[]>()
      if (device !== undefined) {
        const models = androidModels(listed.output)
        for (const serial of serials) {
          const names: string[] = []
          if (serial.startsWith('emulator-')) {
            const avd = await adb('-s', serial, 'emu', 'avd', 'name')
            const name = avd.code === 0 ? avd.output.split('\n')[0]?.trim() : undefined
            if (name && name !== 'OK') names.push(name)
          }
          const model = models.get(serial)
          if (model) names.push(model)
          known.set(serial, names)
        }
      }
      const chosen = pickAndroid(
        serials,
        avds.filter((line) => /^[\w.-]+$/.test(line)),
        device,
        known,
      )
      if (typeof chosen === 'string') {
        say(chosen)
        return false
      }
      const serial = 'serial' in chosen ? chosen.serial : await boot(chosen.emulator)
      if (!serial) {
        say(`${'emulator' in chosen ? chosen.emulator : 'The emulator'} did not start in time`)
        return false
      }
      say(`Building ${app.name} for ${serial}…`)
      const gradle = windows
        ? machine.exec('cmd.exe', ['/d', '/s', '/c', 'gradlew.bat', 'installDebug', '-q'], {
            cwd: project,
            env: { ...env, ANDROID_SERIAL: serial },
          })
        : machine.exec('./gradlew', ['installDebug', '-q'], {
            cwd: project,
            env: { ...env, ANDROID_SERIAL: serial },
          })
      const installed = await gradle
      if (installed.code !== 0) {
        say(`Gradle could not build ${app.name}:\n${failure(installed.output)}`)
        return false
      }
      const clock = (await adb('-s', serial, 'shell', 'date', '+%s')).output.trim()
      openedAt = /^\d+$/.test(clock) ? `${clock}.000` : ''
      const opened = await adb('-s', serial, 'shell', 'am', 'start', '-S', '-W', '-n', activity)
      if (opened.code !== 0 || /Error:/.test(opened.output)) {
        say(`${app.name} could not be opened on ${serial}:\n${failure(opened.output)}`)
        return false
      }
      say(`Opened ${app.name} on ${serial} in ${seconds(started)}`)
      playing = serial
      return true
    },
  }
}

export interface ReleaseOptions {
  out: string
  app: { name: string; identifier: string; team?: string }
  target: Target
  say(line: string): void
}

/** The keys of App Store Connect that xcodebuild signs and uploads with, when they are given. */
function storeKey(env: NodeJS.ProcessEnv): string[] {
  const { MAVIS_ASC_KEY_PATH: path, MAVIS_ASC_KEY_ID: key, MAVIS_ASC_ISSUER_ID: issuer } = env
  if (!path || !key || !issuer) return []
  return [
    '-authenticationKeyPath',
    path,
    '-authenticationKeyID',
    key,
    '-authenticationKeyIssuerID',
    issuer,
  ]
}

/**
 * Builds what a store takes: an `.ipa` signed for App Store Connect, which TestFlight gives to its
 * testers, or an `.aab` for Google Play, signed with the upload key when one is given.
 */
export async function release(
  { out, app, target, say }: ReleaseOptions,
  machine: Machine = MACHINE,
): Promise<boolean> {
  const started = performance.now()
  if (target === 'compose') {
    const project = resolve(out, app.name)
    const home = androidHome(machine)
    const env = { ...machine.env, ...(home && { ANDROID_HOME: home }) }
    say(`Building ${app.name} for Google Play…`)
    const built =
      machine.platform === 'win32'
        ? await machine.exec('cmd.exe', ['/d', '/s', '/c', 'gradlew.bat', 'bundleRelease', '-q'], {
            cwd: project,
            env,
          })
        : await machine.exec('./gradlew', ['bundleRelease', '-q'], { cwd: project, env })
    if (built.code !== 0) {
      say(`Gradle could not build ${app.name}:\n${failure(built.output)}`)
      return false
    }
    const folder = join(project, 'build', 'outputs', 'bundle', 'release')
    const bundle = machine.list(folder).find((name) => name.endsWith('.aab'))
    if (!bundle) {
      say(`Gradle built ${app.name}, and wrote no .aab in ${folder}`)
      return false
    }
    say(`Wrote ${join(folder, bundle)} in ${seconds(started)}`)
    return true
  }
  if (machine.platform !== 'darwin') {
    say('An iOS app is built on a Mac')
    return false
  }
  if (!app.team) {
    say('The App Store takes an app signed by a team: give "ios": { "team": "…" } in mavis.json')
    return false
  }
  const project = xcode(out, app.name, machine)
  const folder = resolve(out, '.build', 'release')
  const archive = join(folder, `${app.name}.xcarchive`)
  const options = join(folder, 'ExportOptions.plist')
  const exported = resolve(out, 'release')
  const key = storeKey(machine.env)
  say(`Archiving ${app.name} for the App Store…`)
  const archived = await machine.exec(
    'xcodebuild',
    [
      'archive',
      ...project.args,
      '-destination',
      'generic/platform=iOS',
      '-archivePath',
      archive,
      '-derivedDataPath',
      resolve(out, '.build', 'xcode-release'),
      '-allowProvisioningUpdates',
      ...key,
      '-quiet',
    ],
    { cwd: project.cwd },
  )
  if (archived.code !== 0) {
    say(`Xcode could not archive ${app.name}:\n${failure(archived.output)}`)
    return false
  }
  machine.write(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>destination</key>
    <string>export</string>
    <key>method</key>
    <string>app-store-connect</string>
    <key>signingStyle</key>
    <string>automatic</string>
    <key>teamID</key>
    <string>${app.team}</string>
</dict>
</plist>
`,
  )
  const signed = await machine.exec(
    'xcodebuild',
    [
      '-exportArchive',
      '-archivePath',
      archive,
      '-exportPath',
      exported,
      '-exportOptionsPlist',
      options,
      '-allowProvisioningUpdates',
      ...key,
      '-quiet',
    ],
    { cwd: project.cwd },
  )
  if (signed.code !== 0) {
    say(`Xcode could not sign ${app.name} for the App Store:\n${failure(signed.output)}`)
    return false
  }
  say(`Wrote ${join(exported, `${app.name}.ipa`)} in ${seconds(started)}`)
  return true
}
