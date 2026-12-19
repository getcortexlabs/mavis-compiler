import { spawnSync } from 'node:child_process'
import {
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
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterAll, describe, expect, it } from 'vitest'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const vueTsc = createRequire(import.meta.url).resolve('vue-tsc/bin/vue-tsc.js')
const TYPES = '@getcortexlabs/mavis-compiler/vue'

const workplace = mkdtempSync(join(tmpdir(), 'mavis-editor-'))
symlinkSync(join(repository, 'node_modules'), join(workplace, 'node_modules'))
afterAll(() => rmSync(workplace, { recursive: true }))

/** What vue-tsc says of the files, with the options of a starter project. */
function check(name: string, include: string[]) {
  const config = join(workplace, `${name}.json`)
  const compilerOptions = {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [TYPES],
  }
  const vueCompilerOptions = { strictTemplates: true }
  writeFileSync(config, JSON.stringify({ compilerOptions, vueCompilerOptions, include }))
  const result = spawnSync(process.execPath, [vueTsc, '--pretty', 'false', '-p', config], {
    encoding: 'utf8',
  })
  return { status: result.status, output: result.stdout + result.stderr }
}

describe('the Vue typings', () => {
  it('accept the Vue examples and the starter', { timeout: 120_000 }, () => {
    const sources = [
      'examples/expenses/src',
      'examples/reading-list/vue',
      'examples/library/vue',
      'examples/messenger/vue',
      'examples/catalog/vue',
      'examples/relay',
      'packages/create-mavis-compiler/templates/vue/src',
    ]
    const { status, output } = check(
      'examples',
      sources.map((source) => join(repository, source)),
    )
    expect(output).toBe('')
    expect(status).toBe(0)
  })

  const mistakes = {
    'Misspelled.vue': ['<Colum spacing="8" />', "TS2339: Property 'Colum' does not exist"],
    'Attribute.vue': ['<Column spacng="8" />', "'spacng' does not exist"],
    'Event.vue': ['<Button @tap="draft = \'\'">Add</Button>', "'onTap' does not exist"],
    'Bound.vue': [
      '<Input v-model="draft" :placeholder="42" />',
      "TS2322: Type 'number' is not assignable to type 'string'",
    ],
    'Model.vue': [
      '<Toggle v-model="draft" />',
      "Type 'string' is not assignable to type 'boolean'",
    ],
    'Symbol.vue': [
      '<Icon name="plux" width="22" height="22" />',
      `Type '"plux"' is not assignable`,
    ],
  }

  it('flag what the compiler would refuse, where it is written', { timeout: 120_000 }, () => {
    const folder = join(workplace, 'mistakes')
    mkdirSync(folder)
    for (const [file, [line]] of Object.entries(mistakes)) {
      writeFileSync(
        join(folder, file),
        `<script setup lang="ts">
import { ref } from 'vue'
const draft = ref('')
</script>
<template>
  ${line}
</template>
`,
      )
    }
    const { status, output } = check('mistakes', [folder])
    expect(status).not.toBe(0)
    for (const [file, [, error]] of Object.entries(mistakes)) {
      const reported = output.split('\n').filter((said) => said.includes(`${file}(6,`))
      expect(reported.join('\n')).toContain(error)
    }
  })

  it(
    'cover every element the compiler knows that Vue does not, and no other',
    { timeout: 60_000 },
    () => {
      const vue = components([])
      const typed = components([TYPES]).filter((name) => !vue.includes(name))
      expect(typed.sort()).toEqual(
        elements()
          .filter((name) => !vue.includes(name))
          .sort(),
      )
    },
  )
})

/** The names of the components a project knows, with the given types. */
function components(types: string[]): string[] {
  const probe = join(workplace, 'components.ts')
  writeFileSync(probe, "export type { GlobalComponents } from 'vue'\n")
  const program = ts.createProgram([probe], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types,
  })
  const checker = program.getTypeChecker()
  const module = checker.getSymbolAtLocation(program.getSourceFile(probe)!)!
  const [exported] = checker.getExportsOfModule(module)
  const declared = checker.getDeclaredTypeOfSymbol(checker.getAliasedSymbol(exported!))
  return checker.getPropertiesOfType(declared).map(({ name }) => name)
}

/** BackButton is named only to say that Navigation shows the back button itself. */
const REFUSED_BY_NAME = ['BackButton']

/** The elements the compiler gives a meaning to, on their own or inside another element. */
function elements(): string[] {
  const folder = join(repository, 'packages/ui/src/elements')
  const registered = readFileSync(join(folder, 'index.ts'), 'utf8').matchAll(/\[\s*'([A-Z]\w*)',/g)
  const interpreted = readdirSync(folder).flatMap((file) => [
    ...readFileSync(join(folder, file), 'utf8').matchAll(/\btag [!=]== '([A-Z]\w*)'/g),
  ])
  const names = [...registered, ...interpreted].map(([, name]) => name!)
  return [...new Set(names)].filter((name) => !REFUSED_BY_NAME.includes(name))
}
