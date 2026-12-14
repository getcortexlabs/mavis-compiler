import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSource, schedule, watchSources } from '../src/watch.js'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const cli = join(repository, 'packages/compiler/dist/cli.js')

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const flush = async () => {
  for (let tick = 0; tick < 10; tick++) await Promise.resolve()
}

/**
 * Waits for `done`, calling `nudge` first and again every few seconds: a watcher may not see a
 * change that comes while it is still starting.
 */
async function until(done: () => boolean, nudge: () => void, explain: () => string) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    nudge()
    const next = Math.min(Date.now() + 3_000, deadline)
    while (Date.now() < next) {
      if (done()) return
      await pause(50)
    }
  }
  throw new Error(`Timed out\n${explain()}`)
}

describe('isSource', () => {
  it.each([
    'src/App.vue',
    'src/App.tsx',
    'src/models.ts',
    'src/env.d.ts',
    'lib/app.dart',
    'src/App.css',
    'assets/cover.png',
    'assets/Photo.JPG',
    'src/fonts/Text.ttf',
    'src/fonts/Icon.OTF',
    'src\\App.vue',
    'iosApp/cover.png',
  ])('takes %s', (path) => {
    expect(isSource(path, ['ios'])).toBe(true)
  })

  it.each([
    'README.md',
    'package.json',
    'src/.App.vue.swp',
    'node_modules/vue/dist/vue.d.ts',
    'node_modules\\vue\\index.ts',
    '.git/hooks/check.ts',
    '.dart_tool/build/app.dart',
    'build/generated/R.ts',
    'android/App/.gradle/cache.ts',
    'macos/App/.build/checkouts/Package.ts',
    'ios/App.swiftpm/Resources/tw_1.png',
    'ios\\App.swiftpm\\cover.png',
  ])('skips %s', (path) => {
    expect(isSource(path, ['ios'])).toBe(false)
  })

  it('skips the output when it is nested', () => {
    expect(isSource('apps/ios/cover.png', ['apps/ios'])).toBe(false)
    expect(isSource('apps/cover.png', ['apps/ios'])).toBe(true)
  })

  it('builds again when mavis.json at the root changes, and not for other JSON', () => {
    expect(isSource('mavis.json')).toBe(true)
    expect(isSource('package.json')).toBe(false)
    expect(isSource('apps/mavis.json')).toBe(false)
  })

  it('builds again when a translation changes', () => {
    expect(isSource('locales/pt-BR.json', [], ['locales'])).toBe(true)
    expect(isSource('src/locales/en.json', [], ['src/locales'])).toBe(true)
    expect(isSource('locales/old/en.json', [], ['locales'])).toBe(false)
    expect(isSource('locales/en.json')).toBe(false)
  })
})

describe('schedule', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('builds once when a burst of changes has stopped', () => {
    vi.useFakeTimers()
    const build = vi.fn()
    const builds = schedule(build, 100)
    for (let change = 0; change < 5; change++) {
      builds.request()
      vi.advanceTimersByTime(50)
    }
    expect(build).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(build).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('runs one build at a time and one more for the changes made during it', async () => {
    vi.useFakeTimers()
    const finish: (() => void)[] = []
    let running = 0
    let most = 0
    const build = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          most = Math.max(most, ++running)
          finish.push(() => {
            running--
            resolve()
          })
        }),
    )
    const builds = schedule(build, 100)
    const settled = builds.now()
    for (let change = 0; change < 3; change++) {
      builds.request()
      await vi.advanceTimersByTimeAsync(100)
    }
    void builds.now()
    expect(build).toHaveBeenCalledTimes(1)
    finish.shift()?.()
    await flush()
    expect(build).toHaveBeenCalledTimes(2)
    finish.shift()?.()
    await settled
    expect(build).toHaveBeenCalledTimes(2)
    expect(most).toBe(1)
  })

  it('reports a build that fails and builds again on the next change', async () => {
    vi.useFakeTimers()
    const report = vi.fn()
    const build = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('thrown')
      })
      .mockImplementationOnce(() => Promise.reject(new Error('rejected')))
    const builds = schedule(build, 100, report)
    await builds.now()
    builds.request()
    await vi.advanceTimersByTimeAsync(100)
    await flush()
    builds.request()
    await vi.advanceTimersByTimeAsync(100)
    expect(build).toHaveBeenCalledTimes(3)
    expect(report.mock.calls.map(([error]) => (error as Error).message)).toEqual([
      'thrown',
      'rejected',
    ])
  })

  it('builds nothing once it is closed', async () => {
    vi.useFakeTimers()
    const build = vi.fn()
    const builds = schedule(build, 100)
    builds.request()
    builds.close()
    vi.advanceTimersByTime(1_000)
    await builds.now()
    builds.request()
    vi.advanceTimersByTime(1_000)
    expect(build).not.toHaveBeenCalled()
  })
})

describe('watchSources', () => {
  it(
    'reports the sources that change and nothing from the output or dependencies',
    { timeout: 90_000 },
    async () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'mavis-watch-')))
      for (const directory of ['src', 'out/App.swiftpm', 'node_modules/dep', 'android/build']) {
        mkdirSync(join(root, directory), { recursive: true })
      }
      const seen: string[] = []
      const watcher = watchSources(root, ['out'], (path) => {
        seen.push(path === undefined ? '' : path.split(/[\\/]/).join('/'))
      })
      try {
        await until(
          () => seen.includes('src/App.vue'),
          () => {
            for (const path of [
              'out/App.swiftpm/cover.png',
              'out/App.swiftpm/View.ts',
              'node_modules/dep/index.ts',
              'android/build/R.ts',
              'notes.md',
              'src/App.vue',
            ]) {
              writeFileSync(join(root, path), String(Date.now()))
            }
          },
          () => seen.join('\n'),
        )
        await pause(500)
        expect(seen.filter((path) => path !== 'src/App.vue' && path !== '')).toEqual([])
      } finally {
        watcher.close()
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
})

describe('mavis-compiler build --watch', () => {
  it(
    'builds again when a source changes and keeps watching after an error',
    { timeout: 180_000 },
    async () => {
      const root = mkdtempSync(join(repository, 'node_modules/.mavis-watch-'))
      const source = join(root, 'src/Counter.vue')
      const view = join(root, 'out/Views/Counter.swift')
      const counter = readFileSync(join(repository, 'fixtures/counter/vue/Counter.vue'), 'utf8')
      mkdirSync(join(root, 'src'))
      writeFileSync(source, counter)
      const child = spawn(
        process.execPath,
        [cli, 'build', 'src/Counter.vue', '--out', 'out', '--watch'],
        { cwd: root },
      )
      let stdout = ''
      let stderr = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
      const exited = new Promise<number | null>((resolve) => child.once('exit', resolve))
      const explain = () => `exit code ${child.exitCode}\nstdout:\n${stdout}\nstderr:\n${stderr}`
      const wait = (done: () => boolean, nudge = () => {}) =>
        until(
          () => {
            if (child.exitCode !== null) throw new Error(`The watcher stopped\n${explain()}`)
            return done()
          },
          nudge,
          explain,
        )
      const shows = (text: string) => () =>
        existsSync(view) && readFileSync(view, 'utf8').includes(text)
      const edit = (contents: string) => () => writeFileSync(source, contents)
      try {
        await wait(() => stdout.includes('Watching for changes'))
        expect(stdout).toContain(`created ${join('out', 'Views', 'Counter.swift')}`)
        expect(readFileSync(view, 'utf8')).toContain('Count: ')

        await wait(shows('Total: '), edit(counter.replace('Count:', 'Total:')))
        await wait(() => /\] Built out in \d+ ms: 1 changed/.test(stdout))

        await wait(
          () => stderr.includes('Failed in'),
          edit(counter.replace('count.value++', "count.value = 'one'")),
        )
        expect(stderr).toMatch(/Counter\.vue:7:\d+: error: TS2322/)
        expect(readFileSync(view, 'utf8')).toContain('Total: ')

        await wait(shows('Sum: '), edit(counter.replace('Count:', 'Sum:')))
        child.kill('SIGTERM')
        expect(await exited).toBe(0)
      } finally {
        child.kill('SIGKILL')
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
})
