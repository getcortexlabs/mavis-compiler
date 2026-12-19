import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@getcortexlabs/mavis-compiler'
import { hasDart } from '../../../test/support/dart.js'

const root = mkdtempSync(join(tmpdir(), 'mavis-dart-diagnostics-'))
const config = new URL('../../../.dart_tool/package_config.json', import.meta.url)
const prefix = "import 'package:mavis_compiler/mavis_compiler.dart';\n"

describe.skipIf(!hasDart)('what the Dart frontend reports', () => {
  beforeAll(() => {
    // Keep dependency URIs valid when exercising an independent user's project.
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

  it.each([
    ['Dart type errors', 'dart-type', 'int n = "wrong";', "Text('hello')"],
    [
      'async methods that give a value',
      'unsupported-function',
      'Future<int> load() async => 1;',
      "Text('hello')",
    ],
    [
      'lazy state',
      'unsupported-type',
      'Iterable<int> get values => [1,2].where((n) => n > 0);',
      "Text('hello')",
    ],
    [
      'list aliasing with in-place mutations',
      'unsupported-sharing',
      'List<int> a=[1]; List<int> b=[]; void copy(){ b=a; a.add(2); }',
      "Button('Copy', onClick: copy)",
    ],
    [
      'mutations while rendering',
      'unsupported-call',
      'int n=0; int bump(){ n++; return n; }',
      'Text(numberText(bump()))',
    ],
    [
      'lifecycle methods as event handlers',
      'unsupported-dart',
      'void observe() {}',
      "Button('Repeat', onClick: observe)",
    ],
    ['recursive views', 'unsupported-import', '', 'App()'],
  ])('reports %s at its Dart source', { timeout: 120_000 }, (_description, code, field, view) => {
    writeFileSync(
      join(root, 'app.dart'),
      prefix + `class App extends Component {\n${field}\n@override View build() => ${view};\n}`,
    )
    const result = compile({ root, files: ['app.dart'] })
    expect(result.files).toEqual([])
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code,
        span: expect.objectContaining({
          file: 'app.dart',
          start: { line: expect.any(Number), column: expect.any(Number) },
        }),
      }),
    )
  })

  it('reports a stylesheet error in the CSS file', { timeout: 120_000 }, () => {
    writeFileSync(join(root, 'bad.css'), '.card {\n  unsupported: 4;\n}')
    writeFileSync(
      join(root, 'app.dart'),
      prefix +
        "@Stylesheet('bad.css')\nclass App extends Component { @override View build() => Text('Hello',className:'card'); }",
    )
    const result = compile({ root, files: ['app.dart'] })
    expect(result.files).toEqual([])
    expect(result.diagnostics[0]?.span.start.line).toBe(2)
    expect(result.diagnostics[0]?.span.file).toBe('bad.css')
  })
})
