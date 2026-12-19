import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import {
  accept,
  component,
  literal,
  model,
  navigation,
  screen,
  text,
} from '../../../test/support/ir.js'
import { swiftui } from '../src/index.js'

const app: ir.App = { name: 'Notes', root: 'Home', identifier: 'com.example.notes' }
const hello = text(literal('Hello', 'string'))

function emit(parts: Partial<ir.Component>, platform?: ir.Platform, ...others: ir.Component[]) {
  const home = component({ name: 'Home', ...parts })
  return swiftui.emit(
    { version: ir.IR_VERSION, models: [], components: [home, ...others] },
    { app, platform },
  )
}

/** What the app shows in its window. */
function opened(parts: Partial<ir.Component>): string[] {
  const { files, diagnostics } = emit(parts)
  expect(diagnostics).toEqual([])
  const entry = files.find(({ path }) => path.endsWith('NotesApp.swift'))!
  const lines = entry.contents.split('\n')
  const start = lines.indexOf('        WindowGroup {')
  return lines.slice(start + 1, lines.indexOf('        }', start)).map((line) => line.trim())
}

describe('an app', () => {
  it('is a package that holds its manifest, where it starts and its views', () => {
    const { files, diagnostics } = emit({ view: hello }, 'mobile', component({ name: 'Row' }))
    expect(diagnostics).toEqual([])
    expect(files.map(({ path }) => path)).toEqual([
      'Notes.swiftpm/Package.swift',
      'Notes.swiftpm/Sources/App/NotesApp.swift',
      'Notes.swiftpm/Sources/Views/Home.swift',
      'Notes.swiftpm/Sources/Views/Row.swift',
    ])
    const [manifest, entry] = files.map(({ contents }) => contents)
    expect(manifest).toContain('name: "Notes",')
    expect(manifest).toContain('bundleIdentifier: "com.example.notes",')
    expect(manifest).toContain('.executableTarget(name: "AppModule", path: "Sources"),')
    expect(entry).toContain('@main\nstruct NotesApp: App {')
  })

  it('writes the views as it writes them alone, with a preview each', () => {
    const module: ir.Module = {
      version: ir.IR_VERSION,
      models: [],
      components: [component({ view: hello })],
    }
    const alone = swiftui.emit(module)
    const inApp = swiftui.emit(module, { app: { ...app, root: 'Example' } })
    const preview =
      '\n#if DEBUG\nstruct Example_Previews: PreviewProvider {\n    static var previews: some View {\n        Example()\n    }\n}\n#endif\n'
    expect(inApp.files.slice(2).map(({ contents }) => contents)).toEqual(
      alone.files.map(({ contents }) => contents + preview),
    )
  })

  it('is for a Mac a package that is run, which says itself that it is an app', () => {
    const { files, diagnostics } = emit({ view: screen(hello, 'Home') }, 'desktop')
    expect(diagnostics).toEqual([])
    expect(files.map(({ path }) => path)).toEqual([
      'Notes/Package.swift',
      'Notes/Sources/App/NotesApp.swift',
      'Notes/Sources/Views/Home.swift',
    ])
    const [manifest, entry] = files.map(({ contents }) => contents)
    expect(manifest).toContain('platforms: [.macOS(.v14)],')
    expect(manifest).toContain('.executableTarget(name: "Notes", path: "Sources"),')
    expect(manifest).not.toContain('com.example.notes')
    expect(entry!.split('\n').slice(4, 17)).toEqual([
      '@main',
      'struct NotesApp: App {',
      '    init() {',
      '        NSApplication.shared.setActivationPolicy(.regular)',
      '        NSApplication.shared.activate()',
      '    }',
      '',
      '    var body: some Scene {',
      '        WindowGroup {',
      '            NavigationStack {',
      '                Home()',
      '            }',
      '        }',
    ])
  })

  it('opens on its component', () => {
    expect(opened({ view: hello })).toEqual(['Home()'])
  })

  it('gives a screen the navigation that a frame would have given it', () => {
    expect(opened({ view: screen(hello, 'Home') })).toEqual(['NavigationStack {', 'Home()', '}'])
    expect(opened({ view: navigation(screen(hello, 'Home')) })).toEqual(['Home()'])
  })

  it('writes a type of SwiftUI by its full name when a component is called as it is', () => {
    const { files, diagnostics } = swiftui.emit(
      { version: ir.IR_VERSION, models: [], components: [component({ name: 'App', view: hello })] },
      { app: { ...app, root: 'App' } },
    )
    expect(diagnostics).toEqual([])
    expect(files[1]!.contents).toContain('struct NotesApp: SwiftUI.App {')
    expect(files[1]!.contents).toContain('            App()\n')
    expect(opened({ view: hello })).toEqual(['Home()'])
  })

  it('refuses to open on a component that has to be given something', () => {
    const { files, diagnostics } = emit({ view: hello, props: [accept('title', 'string')] })
    expect(files).toEqual([])
    expect(diagnostics.map(({ code }) => code)).toEqual(['unsupported-app'])
  })

  it('refuses a component or a kind of object called as the app is', () => {
    const clashing = emit({ view: hello }, 'mobile', component({ name: 'NotesApp' }))
    expect(clashing.files).toEqual([])
    expect(clashing.diagnostics.map(({ code }) => code)).toEqual(['reserved-name'])
    const shared = swiftui.emit(
      {
        version: ir.IR_VERSION,
        models: [model('NotesApp', { title: 'string' })],
        components: [component({ name: 'Home', view: hello })],
      },
      { app },
    )
    expect(shared.diagnostics.map(({ code }) => code)).toEqual(['reserved-name'])
  })
})
