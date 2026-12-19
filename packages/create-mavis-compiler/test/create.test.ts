import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile, describeApp } from '@getcortexlabs/mavis-compiler'
import { afterEach, describe, expect, it } from 'vitest'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { parseFramework, parsePlatforms, refuseName, type Choices } from '../src/choices.js'
import { create, type IO } from '../src/create.js'
import { appName, project, title } from '../src/project.js'
import type { Answers, Given } from '../src/wizard.js'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const vueTsc = createRequire(import.meta.url).resolve('vue-tsc/bin/vue-tsc.js')
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

const choices = (parts: Partial<Choices> = {}): Choices => ({
  name: 'my-app',
  platforms: ['mobile'],
  framework: 'vue',
  manager: 'pnpm',
  ...parts,
})

/** The project in a folder of its own, where it finds its packages as it would once installed. */
function written(made: Choices): string {
  const directory = mkdtempSync(join(tmpdir(), 'create-mavis-compiler-'))
  for (const file of project(made, '1.2.3')) {
    const path = join(directory, file.path)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, file.contents)
  }
  symlinkSync(join(repository, 'node_modules'), join(directory, 'node_modules'))
  return directory
}

describe('the name of a project', () => {
  it('is lowercase letters, digits and dashes, starting with a letter', () => {
    for (const name of ['notes', 'my-app', 'app2', 'a-1-b'])
      expect(refuseName(name)).toBeUndefined()
    for (const name of [
      '',
      'My App',
      'MyApp',
      '2go',
      '-app',
      'app-',
      'my--app',
      'my_app',
      'café',
    ]) {
      expect(refuseName(name)).toContain('lowercase letters')
    }
  })

  it('is what the app is called in Swift and in its bar', () => {
    expect(appName('my-app')).toBe('MyApp')
    expect(title('my-app')).toBe('My App')
    expect(appName('notes2')).toBe('Notes2')
    expect(() => describeApp(appName('a-1-b'))).not.toThrow()
  })
})

describe('what the command line says', () => {
  it('names the platforms once each, in one order', () => {
    expect(parsePlatforms('desktop')).toEqual(['desktop'])
    expect(parsePlatforms('desktop, mobile,desktop')).toEqual(['mobile', 'desktop'])
    for (const given of ['', 'tv', 'mobile,tv']) {
      expect(() => parsePlatforms(given)).toThrow('mobile, desktop, android or compose-desktop')
    }
  })

  it('accepts the supported authoring frontends', () => {
    expect(parseFramework('vue')).toBe('vue')
    expect(parseFramework('react')).toBe('react')
    expect(parseFramework('dart')).toBe('dart')
    expect(() => parseFramework('angular')).toThrow(
      '--framework is vue, react, dart, and not angular',
    )
  })
})

describe('a project', () => {
  const file = (made: ReturnType<typeof project>, path: string) =>
    made.find((each) => each.path === path)!.contents

  it('is a manifest, a guide to itself, and the sources of its framework', () => {
    const made = project(choices(), '1.2.3')
    expect(made.map(({ path }) => path)).toEqual([
      'package.json',
      'README.md',
      '.gitignore',
      'src/App.vue',
      'src/TaskRow.vue',
      'src/env.d.ts',
      'src/models.ts',
      'tsconfig.json',
    ])
    expect(file(made, 'src/App.vue')).toContain('<Toolbar title="My App">')
    expect(made.map(({ contents }) => contents).join('')).not.toMatch(/__[A-Z]+__/)
  })

  it('gives its editor the Mavis Compiler elements, and flags what is not one', () => {
    const made = project(choices(), '1.2.3')
    expect(file(made, 'src/env.d.ts')).toBe(
      '/// <reference types="@getcortexlabs/mavis-compiler/vue" />\n',
    )
    expect(JSON.parse(file(made, 'tsconfig.json')).vueCompilerOptions).toEqual({
      strictTemplates: true,
    })
  })

  it('type-checks its templates against the Mavis Compiler elements', { timeout: 60_000 }, () => {
    const directory = written(choices())
    const result = spawnSync(process.execPath, [vueTsc, '--pretty', 'false', '-p', directory], {
      encoding: 'utf8',
    })
    rmSync(directory, { recursive: true })
    expect(result.stdout + result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('builds with the compiler of its creator and what its sources import', () => {
    const root = read(join(repository, 'package.json'))
    expect(JSON.parse(file(project(choices(), '1.2.3'), 'package.json')).devDependencies).toEqual({
      '@getcortexlabs/mavis-compiler': '^1.2.3',
      vue: root.devDependencies['vue'],
    })
  })

  it('generates Gradle build and run scripts for Android and desktop from one Vue screen', () => {
    const platforms = parsePlatforms('compose-desktop,android')
    const made = project(choices({ platforms }), '0.2.0')
    const manifest = JSON.parse(file(made, 'package.json'))
    expect(platforms).toEqual(['android', 'compose-desktop'])
    expect(manifest.scripts.android).toBe(
      'mavis-compiler build src/App.vue --out android --app MyApp --target compose --run',
    )
    expect(manifest.scripts['dev:android']).toBe(
      'mavis-compiler build src/App.vue --out android --app MyApp --target compose --watch --run',
    )
    expect(manifest.scripts.desktop).toContain(
      '--target compose --platform desktop && cd desktop/MyApp && ./gradlew run',
    )
    expect(file(made, 'src/App.vue')).toContain("from 'vue'")
    expect(file(made, 'src/App.vue')).toContain('<Box>')
    expect(file(made, 'README.md')).toContain('JDK 17')
  })

  it('has a script for each platform it runs on, and keeps what they write out of git', () => {
    const build = 'mavis-compiler build src/App.vue --out'
    const mobile = project(choices(), '1.2.3')
    expect(JSON.parse(file(mobile, 'package.json')).scripts).toEqual({
      build: `${build} ios --app MyApp`,
      dev: `${build} ios --app MyApp --watch --run`,
      ios: `${build} ios --app MyApp --run`,
      devices: 'mavis-compiler devices',
    })
    expect(file(mobile, 'README.md')).toContain('keep `pnpm dev` running')
    expect(file(mobile, 'README.md')).toContain('opens it again on the simulator or device')
    expect(file(mobile, 'README.md')).toContain('`pnpm dev --device "17 pro"`')
    expect(file(mobile, 'README.md')).toContain('`pnpm devices` lists them')
    expect(file(mobile, 'README.md')).not.toContain('dev:')
    expect(file(mobile, '.gitignore').split('\n')).toContain('ios/')
    expect(file(mobile, '.gitignore')).not.toContain('macos/')
    expect(file(mobile, 'README.md')).not.toContain('mac')

    const both = project(choices({ platforms: ['mobile', 'desktop'], manager: 'pnpm' }), '1.2.3')
    const desktop = `${build} macos --app MyApp --platform desktop`
    expect(JSON.parse(file(both, 'package.json')).scripts).toEqual({
      build: `${build} ios --app MyApp && ${desktop}`,
      dev: `${build} ios --app MyApp --watch --run`,
      'dev:ios': `${build} ios --app MyApp --watch --run`,
      'dev:mac': `${desktop} --watch`,
      ios: `${build} ios --app MyApp --run`,
      mac: `${desktop} && swift run --package-path macos/MyApp`,
      devices: 'mavis-compiler devices',
    })
    expect(file(both, '.gitignore').split('\n')).toEqual(expect.arrayContaining(['ios/', 'macos/']))
    expect(file(both, 'README.md')).toContain('pnpm ios')
    expect(file(both, 'README.md')).toContain('pnpm mac')
    expect(file(both, 'README.md')).toContain('`pnpm dev:ios` and `pnpm dev:mac` do the same')
  })
})

describe('the creator', () => {
  const made: string[] = []
  afterEach(() => made.splice(0).forEach((directory) => rmSync(directory, { recursive: true })))

  /** Somewhere to make projects in, with what the creator said and did there. */
  function workplace(parts: Partial<IO> = {}) {
    const cwd = mkdtempSync(join(tmpdir(), 'create-mavis-compiler-'))
    made.push(cwd)
    const said = { out: [] as string[], err: [] as string[], installs: [] as string[] }
    const io: IO = {
      cwd,
      isInteractive: false,
      out: (line) => said.out.push(line),
      err: (line) => said.err.push(line),
      report: (heading, lines) => said.out.push(heading, ...lines),
      ask: () => Promise.reject(new Error('Nothing was to be asked')),
      install(manager, directory) {
        said.installs.push(`${manager} in ${directory}`)
        return true
      },
      ...parts,
    }
    return { cwd, io, said }
  }

  it('makes a project for an iPhone in Vue when it is given a name and nothing else', async () => {
    const { cwd, io, said } = workplace()
    expect(await create(['notes'], io)).toBe(0)
    expect(readdirSync(join(cwd, 'notes')).sort()).toEqual([
      '.gitignore',
      'README.md',
      'package.json',
      'src',
      'tsconfig.json',
    ])
    expect(Object.keys(read(join(cwd, 'notes/package.json')).scripts)).toEqual([
      'build',
      'dev',
      'ios',
      'devices',
    ])
    expect(said.out).toEqual(['notes is ready', 'cd notes', 'pnpm install', 'pnpm ios'])
    expect(said.installs).toEqual([])
  })

  it('defaults to pnpm even when npm starts the published CLI entry point', () => {
    const { cwd } = workplace()
    const result = spawnSync(
      process.execPath,
      [join(repository, 'packages/create-mavis-compiler/dist/cli.js'), 'notes', '--yes'],
      {
        cwd,
        env: { ...process.env, npm_config_user_agent: 'npm/10.9.4 node/v22.23.3' },
        encoding: 'utf8',
      },
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('pnpm install')
    expect(result.stdout).toContain('pnpm ios')
    expect(readFileSync(join(cwd, 'notes/README.md'), 'utf8')).toContain('pnpm ios')
  })

  it.each([
    ['npm', 'npm run mac'],
    ['yarn', 'yarn mac'],
    ['bun', 'bun mac'],
  ])(
    'honors an explicit %s for installs, run instructions and the generated README',
    async (manager, command) => {
      const { cwd, io, said } = workplace()
      expect(
        await create(
          ['notes', '--package-manager', manager, '--platforms', 'desktop', '--install'],
          io,
        ),
      ).toBe(0)
      expect(said.installs).toEqual([`${manager} in ${join(cwd, 'notes')}`])
      expect(said.out).toEqual(['notes is ready', 'cd notes', command])
      expect(readFileSync(join(cwd, 'notes/README.md'), 'utf8')).toContain(command)
    },
  )

  it.each((['react', 'dart'] as const).filter((framework) => framework !== 'dart' || hasDart))(
    'builds the %s starter for all four destinations through its own npm script',
    { timeout: 120_000 },
    async (framework) => {
      const { cwd, io } = workplace()
      expect(
        await create(
          [
            'notes',
            '--framework',
            framework,
            '--platforms',
            'mobile,android,desktop,compose-desktop',
            '--package-manager',
            'npm',
            '--no-install',
          ],
          io,
        ),
      ).toBe(0)
      const app = join(cwd, 'notes')
      symlinkSync(join(repository, 'node_modules'), join(app, 'node_modules'))
      if (framework === 'dart') {
        const resolved = spawnSync('dart', ['pub', 'get', '--offline'], {
          cwd: app,
          encoding: 'utf8',
        })
        expect(resolved.status, resolved.error?.message ?? resolved.stderr).toBe(0)
      }
      const built = spawnSync('npm', ['run', 'build'], { cwd: app, encoding: 'utf8' })
      expect(built.status, built.stderr).toBe(0)
      for (const path of [
        'ios/Notes.swiftpm/Sources/Views/App.swift',
        'macos/Notes/Sources/Views/App.swift',
        'android/Notes/src/main/kotlin/com/example/notes/ui/App.kt',
        'desktop/Notes/src/main/kotlin/com/example/notes/ui/App.kt',
      ])
        expect(readFileSync(join(app, path), 'utf8')).toContain(
          framework === 'dart' ? 'lib/app.dart' : 'src/App.tsx',
        )
      expect(read(join(app, 'package.json')).devDependencies).toHaveProperty(
        `@getcortexlabs/mavis-compiler-${framework}`,
      )
    },
  )

  it('installs Dart dependencies after the selected package manager and reports a failed Pub step', async () => {
    const { cwd, io, said } = workplace()
    expect(
      await create(['notes', '--framework', 'dart', '--package-manager', 'yarn', '--install'], io),
    ).toBe(0)
    const app = join(cwd, 'notes')
    expect(said.installs).toEqual([`yarn in ${app}`, `dart in ${app}`])
    expect(readFileSync(join(app, '.yarnrc.yml'), 'utf8')).toContain('nodeLinker: node-modules')
    expect(said.out).toEqual(['notes is ready', 'cd notes', 'yarn ios'])
    const retry = workplace({ install: (manager) => manager !== 'dart' })
    expect(await create(['notes', '--framework', 'dart', '--install'], retry.io)).toBe(1)
    expect(retry.said.err[0]).toContain('dart pub get')
    expect(retry.said.out).toContain('dart pub get')
    expect(retry.said.out).not.toContain('pnpm install')
  })

  it('shows the files and writes none when it is asked to', async () => {
    const { cwd, io, said } = workplace()
    expect(await create(['notes', '--dry-run'], io)).toBe(0)
    expect(readdirSync(cwd)).toEqual([])
    expect(said.out).toContain('src/App.vue')
  })

  it('never writes into a folder that is there', async () => {
    const { cwd, io, said } = workplace()
    mkdirSync(join(cwd, 'notes'))
    expect(await create(['notes'], io)).toBe(2)
    expect(readdirSync(join(cwd, 'notes'))).toEqual([])
    expect(said.err).toEqual(['There is already a folder called that here: notes'])
  })

  it.each([
    [['My App'], 'lowercase letters'],
    [[], 'Say what the project is called'],
    [['notes', 'other'], 'One project at a time'],
    [['notes', '--framework', 'angular'], '--framework is vue, react, dart'],
    [['notes', '--platforms', 'watch'], '--platforms takes mobile, desktop'],
    [['notes', '--package-manager', 'deno'], '--package-manager is pnpm, npm, yarn, bun'],
    [['notes', '--template', 'x'], "Unknown option '--template'"],
  ])('refuses %j', async (argv, message) => {
    const { cwd, io, said } = workplace()
    expect(await create(argv, io)).toBe(2)
    expect(said.err.join('\n')).toContain(message)
    expect(readdirSync(cwd)).toEqual([])
  })

  it('asks for what was not said when there is someone to ask', async () => {
    const asked: Given[] = []
    const { cwd, io } = workplace({
      isInteractive: true,
      ask(given, refuse) {
        asked.push(given)
        expect(refuse('My App')).toContain('lowercase letters')
        expect(refuse('notes')).toBeUndefined()
        const answers: Answers = {
          ...given,
          name: 'notes',
          platforms: given.platforms ?? ['mobile'],
          framework: 'vue',
          install: false,
        }
        return Promise.resolve(answers)
      },
    })
    expect(await create(['--platforms', 'mobile,desktop'], io)).toBe(0)
    expect(asked).toEqual([
      {
        name: undefined,
        platforms: ['mobile', 'desktop'],
        framework: undefined,
        manager: 'pnpm',
        install: undefined,
      },
    ])
    expect(Object.keys(read(join(cwd, 'notes/package.json')).scripts)).toEqual([
      'build',
      'dev',
      'dev:ios',
      'dev:mac',
      'ios',
      'mac',
      'devices',
    ])
  })

  it('writes nothing when the questions are left', async () => {
    const { cwd, io } = workplace({ isInteractive: true, ask: () => Promise.resolve(undefined) })
    expect(await create([], io)).toBe(1)
    expect(readdirSync(cwd)).toEqual([])
  })

  it('asks nothing with --yes, even of someone who is there', async () => {
    const { cwd, io } = workplace({ isInteractive: true })
    expect(await create(['notes', '--yes'], io)).toBe(0)
    expect(existsSync(join(cwd, 'notes/src/App.vue'))).toBe(true)
  })

  it('installs the packages when it is told to, and says so when that fails', async () => {
    const installed = workplace()
    expect(await create(['notes', '--install'], installed.io)).toBe(0)
    expect(installed.said.installs).toEqual([`pnpm in ${join(installed.cwd, 'notes')}`])
    expect(installed.said.out).toEqual(['notes is ready', 'cd notes', 'pnpm ios'])

    const failed = workplace({ install: () => false })
    expect(await create(['notes', '--install'], failed.io)).toBe(1)
    expect(failed.said.err.join('\n')).toContain('pnpm install did not finish')
    expect(failed.said.out).toContain('pnpm install')
    expect(existsSync(join(failed.cwd, 'notes/package.json'))).toBe(true)
  })
})

describe.each(['mobile', 'desktop'] as const)('what is made for %s', (platform) => {
  function built() {
    const directory = written(choices({ platforms: [platform] }))
    const result = compile({
      root: directory,
      files: [join(directory, 'src/App.vue')],
      app: describeApp(appName('my-app')),
      platform,
    })
    return { directory, ...result }
  }

  it('compiles with nothing refused', { timeout: 30_000 }, () => {
    const { directory, files, diagnostics, warnings } = built()
    rmSync(directory, { recursive: true })
    expect(diagnostics).toEqual([])
    expect(warnings).toBeUndefined()
    expect(files.map(({ path }) => path.split('/').slice(1).join('/'))).toEqual([
      'Package.swift',
      'Sources/App/MyAppApp.swift',
      'Sources/Models/Task.swift',
      'Sources/Views/App.swift',
      'Sources/Views/TaskRow.swift',
      'Sources/Support/MvComputed.swift',
      'Sources/Support/MvFont.swift',
    ])
  })

  it.skipIf(!hasSwift)('is Swift that type-checks as one app', { timeout: 120_000 }, () => {
    const { directory, files } = built()
    const sources = files
      .filter(({ path }) => !path.endsWith('Package.swift'))
      .map((file) => {
        const path = join(directory, 'written', file.path)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, file.contents)
        return path
      })
    const swiftc = typecheck(sources, platform)
    rmSync(directory, { recursive: true })
    expect(swiftc.stderr).toBe('')
    expect(swiftc.status).toBe(0)
  })
})
