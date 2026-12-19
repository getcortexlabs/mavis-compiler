import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  parseFramework,
  parseManager,
  parsePlatforms,
  refuseName,
  type Manager,
} from './choices.js'
import { nextSteps, project } from './project.js'
import type { Answers, Given } from './wizard.js'

/** What the creator is run with: where, by whom, and how it speaks and asks. */
export interface IO {
  cwd: string
  /** Whether there is someone at a terminal to ask. */
  isInteractive: boolean
  out(line: string): void
  err(line: string): void
  /** Shows lines under a title, as the wizard shows its own. */
  report(title: string, lines: string[]): void
  ask(given: Given, refuse: (name: string) => string | undefined): Promise<Answers | undefined>
  /** Installs the packages of a project, and says whether that went well. */
  install(manager: Manager | 'dart', directory: string): boolean
}

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string }

export const HELP = `Create Mavis Compiler: a Vue, React or Dart project for native UI

  pnpm create @getcortexlabs/mavis-compiler
  pnpm create @getcortexlabs/mavis-compiler my-app --platforms mobile,desktop,android,compose-desktop

  --platforms <list>           mobile (iOS), desktop (macOS), android, compose-desktop.
                               Comma separated. Defaults to mobile
  --framework vue|react|dart   Vue (default), React or Dart with Mavis Compiler components
  --package-manager pnpm|npm|yarn|bun
                               pnpm by default
  --install, --no-install      install its packages now, or leave that for later
  --yes, -y                    ask nothing: what is not said is as above
  --dry-run                    show the files and write none
  --version, -v
  --help, -h

A folder that is already there is never written into.`

/** A mistake in how the creator was called, which it answers by saying how it is called. */
class Misuse extends Error {}

function flags(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      allowNegative: true,
      options: {
        platforms: { type: 'string' },
        framework: { type: 'string' },
        'package-manager': { type: 'string' },
        install: { type: 'boolean' },
        yes: { type: 'boolean', short: 'y' },
        'dry-run': { type: 'boolean' },
        version: { type: 'boolean', short: 'v' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    throw new Misuse(error instanceof Error ? error.message : String(error))
  }
}

function said<Value>(
  given: string | undefined,
  parse: (given: string) => Value,
): Value | undefined {
  if (given === undefined) return undefined
  try {
    return parse(given)
  } catch (error) {
    throw new Misuse(error instanceof Error ? error.message : String(error))
  }
}

/** Makes a project from the command line it was given, and answers with the exit code. */
export async function create(argv: string[], io: IO): Promise<number> {
  try {
    return await made(argv, io)
  } catch (error) {
    if (!(error instanceof Misuse)) throw error
    io.err(error.message)
    return 2
  }
}

async function made(argv: string[], io: IO): Promise<number> {
  const { values, positionals } = flags(argv)
  if (values.help) {
    io.out(HELP)
    return 0
  }
  if (values.version) {
    io.out(version)
    return 0
  }
  if (positionals.length > 1) throw new Misuse(`One project at a time: ${positionals.join(', ')}`)

  /** A project is not written over a folder, whatever that folder holds. */
  const refuse = (name: string) =>
    refuseName(name) ??
    (existsSync(resolve(io.cwd, name)) ? 'There is already a folder called that here' : undefined)

  const [name] = positionals
  const mistake = name === undefined ? undefined : refuse(name)
  if (mistake) throw new Misuse(`${mistake}: ${name}`)
  const given: Given = {
    name,
    platforms: said(values.platforms, parsePlatforms),
    framework: said(values.framework, parseFramework),
    manager: said(values['package-manager'], parseManager) ?? 'pnpm',
    install: values.install,
  }

  const answers = io.isInteractive && !values.yes ? await io.ask(given, refuse) : assumed(given)
  if (!answers) return 1

  const files = project(answers, version)
  if (values['dry-run']) {
    io.report(
      `${answers.name} would be`,
      files.map(({ path }) => path),
    )
    return 0
  }
  const directory = resolve(io.cwd, answers.name)
  for (const file of files) {
    const path = join(directory, file.path)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, file.contents)
  }
  const isInstalled = answers.install && io.install(answers.manager, directory)
  const pubReady = answers.framework !== 'dart' || (isInstalled && io.install('dart', directory))
  const failed = isInstalled
    ? pubReady
      ? undefined
      : 'dart pub get'
    : `${answers.manager} install`
  if (answers.install && failed) {
    io.err(`The project is written, and ${failed} did not finish: run it again there`)
  }
  io.report(`${answers.name} is ready`, nextSteps(answers, isInstalled, pubReady))
  return answers.install && failed ? 1 : 0
}

/** What a project is when nothing is asked: what was said, and the rest as the help says. */
function assumed(given: Given): Answers {
  if (given.name === undefined) {
    throw new Misuse(
      'Say what the project is called, as in: pnpm create @getcortexlabs/mavis-compiler my-app',
    )
  }
  return {
    name: given.name,
    platforms: given.platforms ?? ['mobile'],
    framework: given.framework ?? 'vue',
    manager: given.manager,
    install: given.install ?? false,
  }
}
