import { statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { Diagnostic, Span } from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import type { SharedFunctions } from './functions.js'
import type { Stores } from './stores.js'
import type { Natives } from './native.js'
import type { Range } from './origin.js'

export interface VirtualFile {
  path: string
  text: string
}

export interface Project {
  program: ts.Program
  checker: ts.TypeChecker
  /** What the names of the app stand for when they are natives. */
  natives?: Natives
  /** The functions of the `.ts` files that components import. */
  shared?: SharedFunctions
  /** The refs and computed values of `.ts` files, which every component shares. */
  stores?: Stores
}

const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
}

export function createProject(files: VirtualFile[], extra: ts.CompilerOptions = {}): Project {
  const compilerOptions = { ...options, ...extra }
  const virtual = new Map(files.map((file) => [file.path, file.text]))
  const host = ts.createCompilerHost(compilerOptions, true)
  const fileExists = host.fileExists.bind(host)
  const readFile = host.readFile.bind(host)
  host.fileExists = (path) => virtual.has(path) || fileExists(path)
  host.readFile = (path) => virtual.get(path) ?? readFile(path)
  const program = ts.createProgram({
    rootNames: [...virtual.keys()],
    options: compilerOptions,
    host,
  })
  return { program, checker: program.getTypeChecker() }
}

/** How the project names its files: relatively, or through the aliases of its tsconfig.json. */
export interface ModulePaths {
  /** What TypeScript needs to resolve the aliases as the project does. */
  options: ts.CompilerOptions
  /** The file that a specifier names from a file, when it names one of the project's own. */
  resolve(specifier: string, from: string): string | undefined
  /** Whether a specifier names a file of the project rather than a package. */
  isLocal(specifier: string): boolean
}

const isRelative = (specifier: string) =>
  specifier.startsWith('./') || specifier.startsWith('../') || isAbsolute(specifier)

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() === true

function readOptions(config: string): { options: ts.CompilerOptions; references: string[] } {
  const read = ts.readConfigFile(config, ts.sys.readFile)
  if (read.error) return { options: {}, references: [] }
  const host = { ...ts.sys, readDirectory: () => [] }
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    host,
    dirname(config),
    undefined,
    config,
  )
  const references = (parsed.projectReferences ?? []).map(({ path }) =>
    ts.sys.directoryExists(path) ? join(path, 'tsconfig.json') : path,
  )
  return { options: parsed.options, references }
}

/**
 * The options of the tsconfig.json nearest to the entry, or those of the first project it
 * references that names files, as Vite's templates keep their aliases in tsconfig.app.json.
 * Only options are read, through extends: the files a project includes are left alone, so a
 * large project costs nothing more.
 */
function projectOptions(entry: string): ts.CompilerOptions {
  const config = ts.findConfigFile(dirname(entry), ts.sys.fileExists)
  if (!config) return {}
  const { options, references } = readOptions(config)
  if (options.paths || options.baseUrl) return options
  for (const reference of references) {
    const referenced = readOptions(reference).options
    if (referenced.paths || referenced.baseUrl) return referenced
  }
  return options
}

/** How the project names its files, as its tsconfig.json says. */
export function modulePaths(entry: string): ModulePaths {
  const parsed = projectOptions(entry)
  const base = parsed.baseUrl ?? (parsed['pathsBasePath'] as string | undefined)
  const aliases = Object.entries(parsed.paths ?? {}).flatMap(([pattern, targets]) => {
    const star = pattern.indexOf('*')
    if (star !== pattern.lastIndexOf('*') || !base) return []
    return [
      star < 0
        ? { prefix: pattern, suffix: undefined, targets }
        : { prefix: pattern.slice(0, star), suffix: pattern.slice(star + 1), targets },
    ]
  })
  const matched = (specifier: string) => {
    let best: { capture: string; targets: string[]; length: number } | undefined
    for (const { prefix, suffix, targets } of aliases) {
      const fits =
        suffix === undefined
          ? specifier === prefix
          : specifier.length >= prefix.length + suffix.length &&
            specifier.startsWith(prefix) &&
            specifier.endsWith(suffix)
      if (!fits || (best && best.length >= prefix.length)) continue
      const capture =
        suffix === undefined ? '' : specifier.slice(prefix.length, specifier.length - suffix.length)
      best = { capture, targets, length: prefix.length }
    }
    return best
  }
  const options: ts.CompilerOptions = {
    ...(parsed.paths && { paths: parsed.paths }),
    ...(parsed.baseUrl && { baseUrl: parsed.baseUrl }),
    ...(parsed['pathsBasePath'] !== undefined && { pathsBasePath: parsed['pathsBasePath'] }),
  }
  return {
    options,
    isLocal: (specifier) => isRelative(specifier) || matched(specifier) !== undefined,
    resolve(specifier, from) {
      if (isRelative(specifier)) return resolve(dirname(from), specifier)
      const found = matched(specifier)
      if (!found || !base) return undefined
      const candidates = found.targets.map((target) =>
        resolve(base, target.replace('*', found.capture)),
      )
      return candidates.find(isFile) ?? candidates[0]
    },
  }
}

/** Whether a module can be imported from a file, as the project would resolve it. */
export function isInstalled(module: string, from: string): boolean {
  return ts.resolveModuleName(module, from, options, ts.sys).resolvedModule !== undefined
}

/** An error in text that a generated module holds more than once is reported once. */
export function typeErrors(
  project: Project,
  file: ts.SourceFile,
  span: (range: Range) => Span,
): Diagnostic[] {
  const found = new Map<string, Diagnostic>()
  for (const diagnostic of [
    ...project.program.getSyntacticDiagnostics(file),
    ...project.program.getSemanticDiagnostics(file),
  ]) {
    const start = diagnostic.start ?? 0
    const at = span({ start, end: start + (diagnostic.length ?? 0) })
    const message = `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`
    found.set(`${at.start.line}:${at.start.column} ${message}`, {
      code: 'typescript',
      message,
      span: at,
    })
  }
  return [...found.values()]
}
