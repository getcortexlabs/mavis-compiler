import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { placeComponents, type LayoutDraft } from '@getcortexlabs/mavis-compiler-frontend'
import { AuthoredFile, changingReads, sharedArrays } from '@getcortexlabs/mavis-compiler-typescript'
import { readSheet, type Node } from '@getcortexlabs/mavis-compiler-ui'

interface DartOutput {
  drafts: {
    declared: Omit<ir.Component, 'view'>
    root: Node
    styles: { path: string; span: ir.Span }[]
  }[]
  models: ir.Model[]
  natives: ir.Native[]
  requirements: ir.NativeRequirements[]
  diagnostics: ir.Diagnostic[]
}

/**
 * A draft with each `print` the frontend read as a log of its values, written as `console.log`
 * writes them, under the name of its component.
 */
function logged<T>(value: T, models: readonly ir.Model[], category: string): T {
  if (Array.isArray(value)) return value.map((item: unknown) => logged(item, models, category)) as T
  if (!value || typeof value !== 'object') return value
  const node = Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, logged(item, models, category)]),
  ) as Record<string, unknown>
  if (node.kind !== 'log' || !Array.isArray(node.parts)) return node as T
  const { parts, ...log } = node
  return {
    ...log,
    category,
    message: ir.logText(parts as ir.Expression[], (name) => models.find((m) => m.name === name)),
  } as T
}

const worker = fileURLToPath(new URL('../bin/frontend.dart', import.meta.url))

let sources: string | undefined

/**
 * Where a project keeps the frontend compiled and warmed by the JIT, in its `.dart_tool`. The name
 * comes from the frontend's sources and from the packages the project resolved, so a new version
 * of either gets a snapshot of its own.
 */
function snapshotOf(config: string): string {
  if (sources === undefined) {
    const lib = join(dirname(worker), '..', 'lib')
    const hash = createHash('sha256').update(readFileSync(worker))
    for (const name of readdirSync(lib, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.dart'))
      .sort())
      hash.update(name).update(readFileSync(join(lib, name)))
    sources = hash.digest('hex')
  }
  const key = createHash('sha256').update(sources).update(readFileSync(config)).digest('hex')
  return join(dirname(config), 'mavis_compiler', `frontend-${key.slice(0, 16)}.jit`)
}

/**
 * Reads the Dart sources with the frontend's snapshot. Without one, the frontend is compiled to a
 * kernel and this first build runs it with the JIT recording what it compiled, which leaves the
 * snapshot for the next builds. When any of it fails the frontend runs from its sources.
 */
function analyze(config: string, input: string): SpawnSyncReturns<string> {
  const run = (args: string[]) =>
    spawnSync('dart', args, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const fromSources = () => run([`--packages=${config}`, worker])
  let snapshot: string
  try {
    snapshot = snapshotOf(config)
  } catch {
    return fromSources()
  }
  if (existsSync(snapshot)) {
    const warm = run([snapshot])
    if (warm.status === 0 || warm.error) return warm
    rmSync(snapshot, { force: true })
  }
  const kernel = `${snapshot}.${process.pid}.dill`
  const written = `${snapshot}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(snapshot), { recursive: true })
    const compiled = spawnSync(
      'dart',
      ['compile', 'kernel', `--packages=${config}`, worker, '-o', kernel],
      { encoding: 'utf8' },
    )
    if (compiled.status !== 0) return fromSources()
    const trained = run(['--snapshot-kind=app-jit', `--snapshot=${written}`, kernel])
    if (trained.status !== 0) return fromSources()
    try {
      renameSync(written, snapshot)
      for (const name of readdirSync(dirname(snapshot)))
        if (name.endsWith('.jit') && join(dirname(snapshot), name) !== snapshot)
          rmSync(join(dirname(snapshot), name), { force: true })
    } catch {}
    return trained
  } catch {
    return fromSources()
  } finally {
    rmSync(kernel, { force: true })
    rmSync(written, { force: true })
  }
}

function packageConfig(directory: string): string | undefined {
  const config = join(directory, '.dart_tool', 'package_config.json')
  if (existsSync(join(directory, 'pubspec.yaml'))) return existsSync(config) ? config : undefined
  const parent = dirname(directory)
  return parent === directory ? undefined : packageConfig(parent)
}

export const dartFrontend: ir.Frontend = {
  name: 'dart',
  lower({ root, files, theme }) {
    const empty: ir.Module = { version: ir.IR_VERSION, models: [], components: [] }
    if (!files.length) return { module: empty, diagnostics: [] }
    const file = relative(root, resolve(root, files[0]!))
    const fail = (message: string) => ({
      module: empty,
      diagnostics: [
        { code: 'dart-frontend', message, span: new AuthoredFile(file, '').span(0, 0) },
      ],
    })
    const config = packageConfig(dirname(resolve(root, file)))
    if (!config)
      return fail('Run dart pub get in the Dart project with the mavis-compiler path dependency.')
    const result = analyze(config, JSON.stringify({ root: resolve(root), files }))
    if (result.error || result.status !== 0)
      return fail(
        result.error?.message.includes('ENOENT')
          ? 'Install the Dart SDK and put dart on PATH.'
          : result.stderr.trim() || result.error?.message || 'The Dart analyzer could not start.',
      )
    const read = JSON.parse(result.stdout) as DartOutput
    const { models, natives, requirements, diagnostics } = read
    const drafts = read.drafts.map((draft) => logged(draft, models, draft.declared.name))
    if (diagnostics.length) return { module: empty, diagnostics: diagnostics.sort(ir.byPosition) }
    const layout: LayoutDraft[] = drafts.map(({ declared, root: node, styles }) => {
      let variables = theme
      const rules = styles.flatMap(({ path, span }) => {
        let contents: string
        try {
          contents = readFileSync(resolve(root, path), 'utf8')
        } catch {
          diagnostics.push({ code: 'unsupported-style', message: `Cannot read ${path}`, span })
          return []
        }
        const read = readSheet(
          [{ text: contents, offset: 0 }],
          new AuthoredFile(path, contents),
          diagnostics,
          theme,
        )
        variables = read.variables ?? variables
        return read.rules
      })
      return {
        declared,
        root: node,
        sheet: variables ? { rules, variables } : { rules },
        diagnostics,
      }
    })
    const components = [...placeComponents(layout, natives).values()]
    diagnostics.push(...sharedArrays(components), ...components.flatMap((c) => changingReads(c)))
    const module: ir.Module = {
      version: ir.IR_VERSION,
      models,
      components,
      ...(natives.length > 0 && { natives }),
      ...(requirements.length > 0 && { requirements }),
    }
    return {
      module: diagnostics.length ? empty : module,
      diagnostics: diagnostics.sort(ir.byPosition),
    }
  },
}
