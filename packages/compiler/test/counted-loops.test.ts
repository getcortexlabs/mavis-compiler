import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { hasSwift } from '../../../test/support/swift.js'
import { compile } from '../src/compile.js'
import { hasDart } from '../../../test/support/dart.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))

const logic = `function sample():string {
  const names = ['Maya','Bea']
  let stop = 4
  let text = ''
  for (let i=0; i<stop; i++) {
    text += names[i] ?? '-'
    if (i===1) stop=3
  }
  for (let i=1; i>=0; --i) text += names[i] ?? '-'
  for(let i=0;i<2;i++) { const i = 5; text += i }
  const off = names[-0.5] ?? (stop===3 ? '!' : '?')
  return text+off+(-5 % 3)
}`
const sources = {
  'Arithmetic.vue':
    '<script setup lang="ts">' + logic + '</script><template><Text>{{sample()}}</Text></template>',
  'Arithmetic.tsx': `import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
    export default function Arithmetic(){ ${logic}
 return <Text>{sample()}</Text> }`,
  'arithmetic.dart': `import 'package:mavis_compiler/mavis_compiler.dart';
    class Arithmetic extends Component {
      String sample() {
        final names = ['Maya','Bea'];
        var stop = 4;
        var text = '';
        for (var i=0; i<stop; i++) {
          text += i<names.length ? names[i] : '-';
          if (i==1) stop=3;
        }
        for (var i=1; i>=0; i--) { text+=names[i]; }
        final rest = -5 % 3;
        return '$text!$rest';
      }
      @override View build() => Text(sample());
    }`,
}
for (const [filename, source] of Object.entries(sources)) {
  const dart = filename.endsWith('.dart')
  it.skipIf(dart && !hasDart)(
    `preserves loop bounds, positions and remainder in ${filename}`,
    { timeout: 120_000 },
    () => {
      const dir = mkdtempSync(join(root, '.mavis-loop-'))
      try {
        const entry = join(dir, filename)
        writeFileSync(entry, source)
        for (const target of ['swiftui', 'compose'] as const) {
          const generated = compile({ root, files: [entry], platform: 'desktop', target })
          expect(generated.diagnostics).toEqual([])
          const contents = generated.files.find((file) =>
            file.path.endsWith(target === 'swiftui' ? 'Arithmetic.swift' : 'Arithmetic.kt'),
          )!.contents
          expect(contents).toContain('while ')
          expect(contents).toContain(
            dart ? 'mvModulo' : target === 'swiftui' ? 'truncatingRemainder' : ' % ',
          )
          if (target === 'swiftui' && hasSwift) {
            const file = join(dir, 'main.swift')
            writeFileSync(
              file,
              contents +
                '\nextension Arithmetic { func probe() -> String { sample() } }\nprint(Arithmetic().probe())\n',
            )
            const run = spawnSync('xcrun', ['--sdk', 'macosx', 'swift', file], {
              encoding: 'utf8',
              timeout: 30_000,
            })
            expect(run.status, run.stderr).toBe(0)
            expect(run.stdout.trim()).toBe('MayaBea-BeaMaya' + (dart ? '!1' : '55!-2'))
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
