import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OutputFile } from '@getcortexlabs/mavis-compiler-ir'
import { afterEach, describe, expect, it } from 'vitest'
import { describeApp, type CompileOptions } from '../src/compile.js'
import { build, outputScope, RECORDS, writeOutput } from '../src/write.js'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const PAST = new Date('2020-01-01T00:00:00Z')

const made: string[] = []
afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function temporary(parent = tmpdir()): string {
  const path = mkdtempSync(join(parent, '.mavis-write-'))
  made.push(path)
  return path
}

const file = (path: string, contents = path): OutputFile => ({ path, contents })
const put = (path: string, contents = '') => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
}
const age = (path: string) => utimesSync(path, PAST, PAST)
const aged = (path: string) => statSync(path).mtimeMs === PAST.getTime()
const listed = (out: string, scope: string): unknown =>
  JSON.parse(readFileSync(join(out, RECORDS, `${scope}.json`), 'utf8')).files

/** Every entry under a directory, with the contents and modification time of each file. */
function tree(root: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .sort()
      .map((path) => {
        const stats = statSync(join(root, path))
        if (stats.isDirectory()) return [path, 'directory']
        return [path, `${stats.mtimeMs} ${readFileSync(join(root, path), 'base64')}`]
      }),
  )
}

describe('writeOutput', () => {
  it('writes every file of a first build and records them', () => {
    const out = temporary()
    const files = [file('App/Package.swift'), file('App/Sources/App.swift')]
    expect(writeOutput(out, 'App.swiftui.mobile', files)).toEqual({
      created: ['App/Package.swift', 'App/Sources/App.swift'],
      changed: [],
      removed: [],
      unchanged: [],
    })
    expect(readFileSync(join(out, 'App/Sources/App.swift'), 'utf8')).toBe('App/Sources/App.swift')
    expect(listed(out, 'App.swiftui.mobile')).toEqual([
      'App/Package.swift',
      'App/Sources/App.swift',
    ])
  })

  it('leaves files with the same bytes alone and rewrites the ones that changed', () => {
    const out = temporary()
    writeOutput(out, 'App', [file('A.swift', 'a'), file('B.swift', 'b')])
    age(join(out, 'A.swift'))
    age(join(out, 'B.swift'))
    age(join(out, RECORDS, 'App.json'))
    const written = writeOutput(out, 'App', [file('A.swift', 'a'), file('B.swift', 'b, again')])
    expect(written).toMatchObject({ unchanged: ['A.swift'], changed: ['B.swift'], created: [] })
    expect(aged(join(out, 'A.swift'))).toBe(true)
    expect(aged(join(out, 'B.swift'))).toBe(false)
    expect(aged(join(out, RECORDS, 'App.json'))).toBe(true)
    expect(readFileSync(join(out, 'B.swift'), 'utf8')).toBe('b, again')
  })

  it('removes the files it no longer produces and the directories they leave empty', () => {
    const out = temporary()
    writeOutput(out, 'App', [
      file('App/Sources/Main.swift'),
      file('App/Sources/Old/Deep/Gone.swift'),
      file('App/Kept/Other.swift'),
    ])
    const written = writeOutput(out, 'App', [file('App/Sources/Main.swift')])
    expect(written.removed.sort()).toEqual([
      'App/Kept/Other.swift',
      'App/Sources/Old/Deep/Gone.swift',
    ])
    expect(written.unchanged).toEqual(['App/Sources/Main.swift'])
    expect(existsSync(join(out, 'App/Sources/Old'))).toBe(false)
    expect(existsSync(join(out, 'App/Kept'))).toBe(false)
    expect(existsSync(join(out, 'App/Sources/Main.swift'))).toBe(true)
    expect(listed(out, 'App')).toEqual(['App/Sources/Main.swift'])
    expect(writeOutput(out, 'App', [file('App/Sources/Main.swift')]).removed).toEqual([])
  })

  it('removes a file that comes back as a directory, and one that a directory becomes', () => {
    const out = temporary()
    writeOutput(out, 'App', [file('App/Views'), file('App/Model/Item.swift')])
    const written = writeOutput(out, 'App', [file('App/Views/List.swift'), file('App/Model')])
    expect(written.removed.sort()).toEqual(['App/Model/Item.swift', 'App/Views'])
    expect(readFileSync(join(out, 'App/Views/List.swift'), 'utf8')).toBe('App/Views/List.swift')
    expect(readFileSync(join(out, 'App/Model'), 'utf8')).toBe('App/Model')
  })

  it('keeps every file it did not write', () => {
    const out = temporary()
    const theirs = [
      'local.properties',
      'App/.gradle/8.14/fileHashes.bin',
      'App/build/outputs/app.apk',
      'App.swiftpm/.build/debug.yaml',
      'App/Sources/Mine.swift',
    ]
    for (const path of theirs) put(join(out, path), 'theirs')
    writeOutput(out, 'App', [file('App/Sources/Old.swift'), file('App/build.gradle.kts')])
    const written = writeOutput(out, 'App', [file('App/build.gradle.kts')])
    expect(written.removed).toEqual(['App/Sources/Old.swift'])
    for (const path of theirs) expect(readFileSync(join(out, path), 'utf8')).toBe('theirs')
  })

  it('keeps a file that took the place of a directory it wrote', () => {
    const out = temporary()
    writeOutput(out, 'App', [file('App/Views/List.swift'), file('App/Main.swift')])
    rmSync(join(out, 'App/Views'), { recursive: true })
    put(join(out, 'App/Views'), 'theirs')
    expect(writeOutput(out, 'App', [file('App/Main.swift')]).removed).toEqual([])
    expect(readFileSync(join(out, 'App/Views'), 'utf8')).toBe('theirs')
  })

  it('removes, on a first build, what version 0.2 wrote before files went into folders', () => {
    const out = temporary()
    const sources = 'App.swiftpm/Sources/'
    const kotlin = 'App/src/main/kotlin/'
    put(join(out, sources, 'Home.swift'), '// Generated by Typewing from src/Home.vue\n')
    put(join(out, sources, 'Gone.swift'), '// Generated by Typewing from src/Gone.vue\n')
    put(join(out, sources, 'TwPicture.swift'), 'import SwiftUI\n')
    put(join(out, sources, 'Row.swift'), 'struct Row {}\n')
    put(join(out, kotlin, 'typewing/generated/Home.kt'), '// Generated by Typewing from Home.vue\n')
    put(join(out, kotlin, 'typewing/generated/TypewingActivity.kt'), 'package typewing.generated\n')
    put(join(out, kotlin, 'typewing/generated/Mine.kt'), 'package mine\n')
    const written = writeOutput(out, 'App', [
      file(sources + 'Views/Home.swift'),
      file(sources + 'Views/Row.swift'),
      file(sources + 'Support/MvPicture.swift'),
      file(kotlin + 'com/example/app/ui/Home.kt'),
    ])
    expect(written.removed.sort()).toEqual([
      sources + 'Gone.swift',
      sources + 'Home.swift',
      sources + 'TwPicture.swift',
      kotlin + 'typewing/generated/Home.kt',
      kotlin + 'typewing/generated/TypewingActivity.kt',
    ])
    expect(existsSync(join(out, sources, 'Row.swift'))).toBe(true)
    expect(existsSync(join(out, kotlin, 'typewing/generated/Mine.kt'))).toBe(true)
  })

  it('removes nothing else on a first build, when there is no record', () => {
    const out = temporary()
    put(join(out, 'App/Sources/Leftover.swift'))
    expect(writeOutput(out, 'App', [file('App/Sources/Main.swift')]).removed).toEqual([])
    expect(existsSync(join(out, 'App/Sources/Leftover.swift'))).toBe(true)
  })

  it('removes nothing that a broken record lists, or that is not inside the output', () => {
    const parent = temporary()
    const out = join(parent, 'out')
    for (const path of ['outside.txt', 'out/App/Real.swift', 'out/Broken/Old.swift']) {
      put(join(parent, path))
    }
    put(join(out, 'Future/Old.swift'))
    put(join(out, RECORDS, 'Broken.json'), '{ "version": 1, "files": ["Broken/Old.swift"')
    put(join(out, RECORDS, 'Future.json'), '{ "version": 2, "files": ["Future/Old.swift"] }')
    put(
      join(out, RECORDS, 'App.json'),
      JSON.stringify({
        version: 1,
        files: [
          '../outside.txt',
          join(parent, 'outside.txt'),
          'App/../../outside.txt',
          `${RECORDS}/Broken.json`,
          'App/Real.swift',
        ],
      }),
    )
    expect(writeOutput(out, 'App', [file('App/Main.swift')]).removed).toEqual(['App/Real.swift'])
    expect(writeOutput(out, 'Broken', [file('Broken/Main.swift')]).removed).toEqual([])
    expect(writeOutput(out, 'Future', [file('Future/Main.swift')]).removed).toEqual([])
    expect(existsSync(join(parent, 'outside.txt'))).toBe(true)
    expect(existsSync(join(out, 'Broken/Old.swift'))).toBe(true)
    expect(existsSync(join(out, 'Future/Old.swift'))).toBe(true)
  })

  it('keeps the records of two apps in one directory apart', () => {
    const out = temporary()
    writeOutput(out, 'One.swiftui.mobile', [
      file('One.swiftpm/A.swift'),
      file('One.swiftpm/B.swift'),
    ])
    writeOutput(out, 'Two.swiftui.mobile', [
      file('Two.swiftpm/A.swift'),
      file('Two.swiftpm/B.swift'),
    ])
    const one = writeOutput(out, 'One.swiftui.mobile', [file('One.swiftpm/A.swift')])
    expect(one.removed).toEqual(['One.swiftpm/B.swift'])
    expect(existsSync(join(out, 'Two.swiftpm/B.swift'))).toBe(true)
    expect(listed(out, 'Two.swiftui.mobile')).toEqual([
      'Two.swiftpm/A.swift',
      'Two.swiftpm/B.swift',
    ])
    const two = writeOutput(out, 'Two.swiftui.mobile', [file('Two.swiftpm/B.swift')])
    expect(two.removed).toEqual(['Two.swiftpm/A.swift'])
    expect(existsSync(join(out, 'One.swiftpm/A.swift'))).toBe(true)
  })

  it('keeps a file that another build in the directory still records', () => {
    const out = temporary()
    writeOutput(out, 'first', [file('First.swift'), file('Shared.swift')])
    writeOutput(out, 'second', [file('Second.swift'), file('Shared.swift')])
    expect(writeOutput(out, 'first', [file('First.swift')]).removed).toEqual([])
    expect(existsSync(join(out, 'Shared.swift'))).toBe(true)
  })

  it.skipIf(process.platform === 'win32')(
    'keeps binary files byte for byte and the wrapper script executable',
    () => {
      const out = temporary()
      const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x80])
      const files: OutputFile[] = [
        { path: 'App/gradlew', contents: '#!/bin/sh\n', executable: true },
        { path: 'App/gradle/wrapper.jar', contents: bytes.toString('base64'), encoding: 'base64' },
      ]
      expect(writeOutput(out, 'App', files).created).toHaveLength(2)
      const script = join(out, 'App/gradlew')
      const jar = join(out, 'App/gradle/wrapper.jar')
      expect(statSync(script).mode & 0o777).toBe(0o755)
      expect(readFileSync(jar).equals(bytes)).toBe(true)
      age(script)
      age(jar)
      expect(writeOutput(out, 'App', files).unchanged).toEqual([
        'App/gradlew',
        'App/gradle/wrapper.jar',
      ])
      expect(aged(script) && aged(jar)).toBe(true)
      chmodSync(script, 0o644)
      expect(writeOutput(out, 'App', files).changed).toEqual(['App/gradlew'])
      expect(statSync(script).mode & 0o777).toBe(0o755)
      expect(aged(script)).toBe(true)
    },
  )
})

describe('outputScope', () => {
  const root = join(tmpdir(), 'project')
  const entries = [join(root, 'src/App.vue'), join(root, 'src/Settings.vue')]

  it('names an app by its name, target and platform', () => {
    const app = describeApp('Notes')
    expect(outputScope({ root, files: entries, app })).toBe('Notes.swiftui.mobile')
    expect(outputScope({ root, files: entries, app, target: 'compose', platform: 'desktop' })).toBe(
      'Notes.compose.desktop',
    )
  })

  it('names sources without an app by their entry files', () => {
    const scope = outputScope({ root, files: entries })
    expect(scope).toMatch(/^sources\.swiftui\.mobile\.[0-9a-f]{8}$/)
    expect(outputScope({ root, files: [...entries].reverse() })).toBe(scope)
    expect(outputScope({ root, files: entries.slice(0, 1) })).not.toBe(scope)
  })
})

describe('build', () => {
  const COUNTER = join(repository, 'fixtures/counter/vue/Counter.vue')

  function project(): { options: CompileOptions; out: string; source: string } {
    const root = temporary(join(repository, 'node_modules'))
    const source = join(root, 'src/Counter.vue')
    mkdirSync(dirname(source))
    copyFileSync(COUNTER, source)
    const options = { root, files: [source], app: describeApp('Counter') }
    return { options, out: join(root, 'ios'), source }
  }

  it(
    'writes nothing and removes nothing when the build has diagnostics',
    { timeout: 60_000 },
    () => {
      const { options, out, source } = project()
      const first = build(options, out)
      expect(first.diagnostics).toEqual([])
      expect(first.written?.created).toContain('Counter.swiftpm/Sources/Views/Counter.swift')
      const before = tree(out)
      writeFileSync(
        source,
        readFileSync(source, 'utf8').replace('count.value++', "count.value = 'one'"),
      )
      const failed = build(options, out)
      expect(failed.diagnostics).not.toEqual([])
      expect(failed.written).toBeUndefined()
      expect(tree(out)).toEqual(before)
    },
  )

  it('removes the view of a component that is no longer imported', { timeout: 60_000 }, () => {
    const { options, out, source } = project()
    const counter = readFileSync(source, 'utf8')
    writeFileSync(join(dirname(source), 'Label.vue'), '<template><Text>Label</Text></template>\n')
    writeFileSync(
      source,
      counter
        .replace(
          "import { ref } from 'vue'",
          "import { ref } from 'vue'\nimport Label from './Label.vue'",
        )
        .replace('<Column>', '<Column>\n    <Label />'),
    )
    expect(build(options, out).written?.created).toContain(
      'Counter.swiftpm/Sources/Views/Label.swift',
    )
    writeFileSync(source, counter)
    const written = build(options, out).written
    expect(written?.removed).toEqual(['Counter.swiftpm/Sources/Views/Label.swift'])
    expect(written?.changed).toEqual(['Counter.swiftpm/Sources/Views/Counter.swift'])
    expect(existsSync(join(out, 'Counter.swiftpm/Sources/Views/Label.swift'))).toBe(false)
  })
})
