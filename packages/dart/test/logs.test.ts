import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@getcortexlabs/mavis-compiler'
import { hasDart } from '../../../test/support/dart.js'

const root = mkdtempSync(join(tmpdir(), 'mavis-dart-logs-'))
const config = new URL('../../../.dart_tool/package_config.json', import.meta.url)

describe.skipIf(!hasDart)('print in Dart', () => {
  beforeAll(() => {
    const resolved = JSON.parse(readFileSync(config, 'utf8'))
    for (const pkg of resolved.packages) pkg.rootUri = new URL(pkg.rootUri, config).href
    resolved.packages.push({
      name: 'probe',
      rootUri: pathToFileURL(root + '/').href,
      packageUri: 'lib/',
      languageVersion: '3.10',
    })
    mkdirSync(join(root, '.dart_tool'))
    writeFileSync(join(root, '.dart_tool/package_config.json'), JSON.stringify(resolved))
    writeFileSync(join(root, 'pubspec.yaml'), 'name: probe\nenvironment:\n  sdk: ^3.10.0\n')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('writes to the platform log as console.log does', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'shop.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Shop extends Component {
  int count = 0;
  List<String> names = ['Tea'];

  void press() {
    count++;
    print('pressed \${count}');
    print(names);
  }

  @override
  View build() => Button('Press', onClick: press);
}
`,
    )
    const view = (target: 'swiftui' | 'compose', end: string) => {
      const result = compile({ root, files: ['shop.dart'], target })
      expect(result.diagnostics).toEqual([])
      return result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''
    }
    const swift = view('swiftui', 'Views/Shop.swift')
    expect(swift).toContain('MvLog.log("Shop", "pressed \\(count)")')
    expect(swift).toContain(
      `MvLog.log("Shop", "[\\(names.map { __mvLogged0 in "'\\(__mvLogged0)'" }.joined(separator: ", "))]")`,
    )
    expect(view('compose', 'ui/Shop.kt')).toContain('MvLog.log("Shop", ("pressed " + ')
  })
})
