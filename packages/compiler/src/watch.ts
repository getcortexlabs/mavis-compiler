import { watch, type FSWatcher } from 'node:fs'
import { extname, isAbsolute, relative, resolve } from 'node:path'

const SOURCES = new Set([
  '.vue',
  '.ts',
  '.tsx',
  '.dart',
  '.swift',
  '.kt',
  '.css',
  '.ttf',
  '.otf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
])
const SKIPPED = new Set(['node_modules', '.git', 'build', '.gradle', '.build', '.dart_tool'])

const parts = (path: string): string[] =>
  path.split(/[\\/]/).filter((part) => part !== '' && part !== '.')

/**
 * Whether a path under the root, as `fs.watch` names it, is a file that a build can read. The JSON
 * files a build reads are mavis.json, and those of the folders in `data`, as the translations.
 */
export function isSource(
  path: string,
  skipped: readonly string[] = [],
  data: readonly string[] = [],
): boolean {
  const names = parts(path)
  if (names.length === 1 && names[0] === 'mavis.json') return true
  if (names.some((name) => SKIPPED.has(name))) return false
  if (extname(path).toLowerCase() === '.json')
    return data
      .map(parts)
      .some(
        (folder) =>
          folder.length > 0 &&
          names.length === folder.length + 1 &&
          folder.every((name, index) => names[index] === name),
      )
  for (const directory of skipped.map(parts)) {
    if (directory.length > 0 && directory.every((name, index) => names[index] === name)) {
      return false
    }
  }
  return SOURCES.has(extname(path).toLowerCase())
}

/**
 * Calls `changed` for every change to a source under the root. The directories in `skipped`, such
 * as the output, are not watched for sources.
 */
export function watchSources(
  root: string,
  skipped: readonly string[],
  changed: (path: string | undefined) => void,
  data: () => readonly string[] = () => [],
): FSWatcher {
  const inner = skipped
    .map((directory) => relative(root, resolve(root, directory)))
    .filter((path) => path !== '' && parts(path)[0] !== '..' && !isAbsolute(path))
  return watch(root, { recursive: true }, (_event, filename) => {
    if (filename === null) changed(undefined)
    else if (isSource(filename, inner, data())) changed(filename)
  })
}

export interface Schedule {
  /** Builds once no change has come for the delay. */
  request(): void
  /** Builds now, or after the build that is running. Settles once no build is left to run. */
  now(): Promise<void>
  close(): void
}

/** Runs one build at a time. A request during a build queues a single build after it. */
export function schedule(
  build: () => unknown,
  delay = 100,
  report: (error: unknown) => void = console.error,
): Schedule {
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled: Promise<void> = Promise.resolve()
  let running = false
  let queued = false
  let closed = false

  const drain = async (): Promise<void> => {
    do {
      queued = false
      try {
        await build()
      } catch (error) {
        report(error)
      }
    } while (queued && !closed)
    running = false
  }

  const start = (): Promise<void> => {
    clearTimeout(timer)
    timer = undefined
    if (closed) return settled
    if (running) {
      queued = true
      return settled
    }
    running = true
    settled = drain()
    return settled
  }

  return {
    request() {
      if (closed) return
      clearTimeout(timer)
      timer = setTimeout(start, delay)
    },
    now: start,
    close() {
      closed = true
      clearTimeout(timer)
      timer = undefined
    },
  }
}
