import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'
import { androidReader, appleLine, origins, traced } from '../src/logs.js'
import { runner, type Machine, type Ran } from '../src/run.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-logs-'))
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

const vue = `<script setup lang="ts">
import { ref } from 'vue'

interface Item {
  id: number
  title: string
}

const count = ref(0)
const price = ref(2.5)
const note = ref<string | null>(null)
const items = ref<Item[]>([{ id: 1, title: 'Tea' }])
const first = ref<Item | null>(null)
const scores = ref<Record<string, number>>({ tea: 3 })
const opened = ref(new Date('2026-12-10T10:00:00Z'))

function press() {
  count.value++
  console.log('pressed', count.value, price.value, true)
  console.info(\`note is \${note.value ?? 'missing'}\`, note.value)
  console.debug('items', items.value, scores.value)
  console.warn('first', first.value)
  console.error('opened', opened.value)
}
</script>

<template>
  <Button text="Press" @click="press()" />
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = project(files)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Shop', identifier: 'com.example.shop' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

describe('console.log', () => {
  it(
    'writes to the unified log on iOS, as JavaScript writes the values',
    { timeout: 120_000 },
    () => {
      const { dir, result } = build({ 'Shop.vue': vue }, 'Shop.vue', 'swiftui')
      expect(result.diagnostics).toEqual([])
      const view = file(result, 'Views/Shop.swift')
      expect(view).toContain('MvLog.log("Shop", "pressed \\(count) \\(price.text) \\(true)")')
      expect(view).toContain(
        'MvLog.info("Shop", "note is \\((note ?? "missing")) \\((note != nil) ? note! : "null")")',
      )
      expect(view).toContain(
        `MvLog.debug("Shop", "items [\\(items.map { __mvLogged0 in "{ id: \\(__mvLogged0.id), title: '\\(__mvLogged0.title)' }" }.joined(separator: ", "))]`,
      )
      expect(view).toContain('MvLog.warn("Shop", "first \\((first != nil) ?')
      expect(view).toContain(
        `{ \\(scores.keys.map { __mvLogged1 in "\\(__mvLogged1): \\((scores[__mvLogged1] != nil) ? "\\(scores[__mvLogged1]!.text)" : "null")" }.joined(separator: ", ")) }`,
      )
      expect(view).toContain('MvLog.error("Shop", "opened \\(opened.iso)")')
      const helper = file(result, 'Support/MvLog.swift')
      expect(helper).toContain('Logger(subsystem: Bundle.main.bundleIdentifier')
      expect(helper).toContain('.warning("warning: ')
      if (hasSwift) {
        const paths = result.files
          .filter(({ path }) => path.endsWith('.swift') && path.includes('Sources/'))
          .map(({ path, contents }) => {
            const written = join(dir, 'out', path)
            mkdirSync(dirname(written), { recursive: true })
            writeFileSync(written, contents)
            return written
          })
        const checked = typecheck(paths)
        expect(checked.status, checked.stderr).toBe(0)
      }
    },
  )

  it('writes to Logcat on Android under one tag, and to the terminal on a desktop', () => {
    const { result } = build({ 'Shop.vue': vue }, 'Shop.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'ui/Shop.kt')
    expect(view).toContain(
      'MvLog.log("Shop", ("pressed " + this.count.toString() + " " + mvText(this.price) + " " + true.toString()))',
    )
    expect(view).toContain('MvLog.error("Shop", ("opened " + this.opened.iso))')
    const android = file(result, 'util/Log.kt')
    expect(android).toContain('private const val TAG = "Mavis"')
    expect(android).toContain('Log.w(TAG, "[$category] $message")')
    const desktop = build({ 'Shop.vue': vue }, 'Shop.vue', 'compose', 'desktop').result
    expect(desktop.diagnostics).toEqual([])
    expect(file(desktop, 'util/Log.kt')).toContain('System.err.println')
  })

  it('logs from React components too', () => {
    const tsx = `import { useState } from 'react'
import { Button } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Shop() {
  const [count, setCount] = useState(0)
  function press() {
    setCount(count + 1)
    console.warn('pressed', count)
  }
  return <Button text="Press" onClick={press} />
}
`
    const ios = build({ 'Shop.tsx': tsx }, 'Shop.tsx', 'swiftui').result
    expect(ios.diagnostics).toEqual([])
    expect(file(ios, 'Views/Shop.swift')).toContain(
      'MvLog.warn("Shop", "pressed \\(render_count)")',
    )
    const android = build({ 'Shop.tsx': tsx }, 'Shop.tsx', 'compose').result
    expect(android.diagnostics).toEqual([])
    expect(file(android, 'ui/Shop.kt')).toContain('MvLog.warn("Shop"')
  })

  it('refuses a console method that has no platform log, and spread values', () => {
    const refused = (call: string) =>
      build(
        {
          'Shop.vue': vue.replace("console.error('opened', opened.value)", call),
        },
        'Shop.vue',
        'swiftui',
      ).result.diagnostics.map(({ code, message }) => ({ code, message }))
    expect(refused('console.table(items.value)')).toEqual([
      {
        code: 'unsupported-call',
        message:
          'console.table is not supported: write with console.log, info, debug, warn or error',
      },
    ])
    expect(refused('console.log(...items.value)')).toEqual([
      { code: 'unsupported-call', message: 'Give console.log each value on its own' },
    ])
  })

  it('leaves alone a console of the app', () => {
    const own = vue
      .replace(
        'const count = ref(0)',
        'const console = { log: (text: string) => text }\nconst count = ref(0)',
      )
      .replace(/ {2}console\.(info|debug|warn|error)\(.*\n/g, '')
      .replace("console.log('pressed', count.value, price.value, true)", "console.log('pressed')")
    const { result } = build({ 'Shop.vue': own }, 'Shop.vue', 'swiftui')
    expect(file(result, 'Views/Shop.swift')).not.toContain('MvLog')
  })
})

describe('the log of a running app', () => {
  it('reads the unified log of a simulator', () => {
    expect(
      appleLine(
        '2026-12-10 07:50:49.324 Df Shop[95175:51dbdf2] [com.example.shop:Shop] count is 0',
      ),
    ).toBe('[Shop] count is 0')
    expect(
      appleLine('2026-12-10 07:50:49.324 E  Shop[95175:51dbdf2] [com.example.shop:Cart] failed'),
    ).toBe('[Cart] error: failed')
    expect(
      appleLine(
        '2026-12-10 07:50:49.324 E  Shop[95175:51dbdf2] [com.example.shop:Cart] warning: low',
      ),
    ).toBe('[Cart] warning: low')
    expect(
      appleLine(
        '2026-12-10 07:50:49.324 Df Shop[95175:51dbdf2] (libswiftCore.dylib) AppModule/Shop.swift:40: Fatal error: Unexpectedly found nil',
      ),
    ).toBe('crash: Shop.swift:40: Fatal error: Unexpectedly found nil')
    for (const line of [
      'getpwuid_r did not find a match for uid 501',
      'Filtering the log data using "subsystem == "com.example.shop""',
      'Timestamp               Ty Process[PID:TID]',
      'Child process terminated with signal 15: Terminated',
    ])
      expect(appleLine(line)).toBeUndefined()
  })

  it('reads Logcat, with only the frames of the app in its crash', () => {
    const shown: string[] = []
    const read = androidReader('com.example.shop', new Map([['Shop.kt', 'src/Shop.vue']]), (line) =>
      shown.push(line),
    )
    for (const line of [
      '--------- beginning of main',
      'I/Mavis   : [Shop] count is 0',
      'W/Mavis   : [Shop] low',
      'E/AndroidRuntime: FATAL EXCEPTION: main',
      'E/AndroidRuntime: Process: com.example.other, PID: 3000',
      'E/AndroidRuntime: java.lang.IllegalStateException',
      'E/AndroidRuntime: FATAL EXCEPTION: main',
      'E/AndroidRuntime: Process: com.example.shop, PID: 3272',
      'E/AndroidRuntime: java.lang.NullPointerException',
      'E/AndroidRuntime: \tat com.example.shop.ui.ShopState.press(Shop.kt:47)',
      'E/AndroidRuntime: \tat android.os.Handler.handleCallback(Handler.java:959)',
      'E/AndroidRuntime: \tSuppressed: kotlinx.coroutines.internal.DiagnosticCoroutineContextException',
    ])
      read(line)
    expect(shown).toEqual([
      '[Shop] count is 0',
      '[Shop] warning: low',
      'crash: java.lang.NullPointerException',
      '\tat com.example.shop.ui.ShopState.press(Shop.kt:47 in src/Shop.vue)',
    ])
  })

  it('finds the source of each generated file by its first line', () => {
    const files: Record<string, string[] | string> = {
      '/out': ['Shop', 'gradlew', 'build'],
      '/out/Shop': ['Shop.kt', 'Theme.kt', 'Cart.kt'],
      '/out/Shop/Shop.kt': '// Generated by Mavis Compiler from src/Shop.vue\npackage shop',
      '/out/Shop/Cart.kt': '// Generated by Mavis Compiler from src/Cart.vue\npackage shop',
      '/out/Shop/Theme.kt': 'package shop',
    }
    const from = origins('/out', {
      list(directory) {
        const listed = files[directory]
        if (!Array.isArray(listed)) throw new Error(`${directory} is not a folder`)
        return listed
      },
      read: (path) => (typeof files[path] === 'string' ? files[path] : undefined),
    })
    expect([...from]).toEqual([
      ['Shop.kt', 'src/Shop.vue'],
      ['Cart.kt', 'src/Cart.vue'],
    ])
    expect(traced('at Cart.press(Cart.kt:12) and Shop.swift:3', from)).toBe(
      'at Cart.press(Cart.kt:12 in src/Cart.vue) and Shop.swift:3',
    )
  })

  function machine(answers: Record<string, Ran> = {}) {
    const followed: string[] = []
    let stopped = 0
    const fake: Machine = {
      async exec(command, args) {
        const line = [command.split('/').at(-1), ...args].join(' ')
        const key = Object.keys(answers).find((start) => line.startsWith(start))
        return (key && answers[key]) || { code: 0, output: '' }
      },
      start: () => {},
      follow(command, args, line) {
        followed.push([command.split('/').at(-1), ...args].join(' '))
        line('E/AndroidRuntime: FATAL EXCEPTION: main')
        return () => {
          stopped++
        }
      },
      read: () => undefined,
      sleep: async () => {},
      exists: (path) => !path.endsWith('.xcodeproj'),
      write: () => {},
      list: () => [],
      env: {},
      platform: 'darwin',
      home: '/home',
    }
    return { fake, followed, stopped: () => stopped }
  }

  it('follows the log of the app that a run opened, on a simulator', async () => {
    const listed = JSON.stringify({
      devices: {
        'com.apple.CoreSimulator.SimRuntime.iOS-18-0': [
          { name: 'iPhone 16', udid: 'PHONE', state: 'Booted', isAvailable: true },
        ],
      },
    })
    const { fake, followed } = machine({ 'xcrun simctl list': { code: 0, output: listed } })
    const opener = runner(
      {
        out: '/work/ios',
        app: { name: 'Shop', identifier: 'com.example.shop' },
        target: 'swiftui',
        say: () => {},
      },
      fake,
    )
    expect(await opener.follow(() => {})).toBeUndefined()
    expect(await opener.run()).toBe(true)
    expect(await opener.follow(() => {})).toBeTypeOf('function')
    expect(followed).toEqual([
      'xcrun simctl spawn PHONE log stream --style compact --level debug --predicate subsystem == "com.example.shop" OR (process == "Shop" AND (messageType == fault OR eventMessage CONTAINS "Fatal error"))',
    ])
  })

  it('follows Logcat from the time the app was opened, on Android', async () => {
    const { fake, followed, stopped } = machine({
      'adb devices': { code: 0, output: 'List of devices attached\nemulator-5554\tdevice\n' },
      'adb -s emulator-5554 shell date +%s': { code: 0, output: '1765360000\n' },
    })
    const opener = runner(
      {
        out: '/work/android',
        app: { name: 'Shop', identifier: 'com.example.shop' },
        target: 'compose',
        say: () => {},
      },
      fake,
    )
    expect(await opener.run()).toBe(true)
    const stop = await opener.follow(() => {})
    stop?.()
    expect(stopped()).toBe(1)
    expect(followed).toEqual([
      'adb -s emulator-5554 logcat -T 1765360000.000 -v tag Mavis:V AndroidRuntime:E *:S',
    ])
  })
})
