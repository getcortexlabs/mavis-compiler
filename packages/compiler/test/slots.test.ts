import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { vueFrontend } from '@rafaelaugusto/mavis-compiler-vue'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, targets } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const board = fileURLToPath(new URL('./slots/Board.vue', import.meta.url))

function lowered() {
  const { module, diagnostics } = vueFrontend.lower({ root, files: [board] })
  expect(diagnostics).toEqual([])
  const named = (name: string) => module.components.find((c) => c.name === name)!
  return { module, named }
}

function viewsOf(component: ir.Component): ir.View[] {
  const views: ir.View[] = []
  ir.visitViews([component.view], {
    view(node) {
      views.push(node)
    },
  })
  return views
}

function source(files: ir.OutputFile[], name: string): string {
  return files.find((file) => basename(file.path) === name)!.contents
}

describe('slots', () => {
  it('declare what a component shows and what each place gives it', () => {
    const { named } = lowered()
    expect(named('Panel').slots).toMatchObject([
      { name: ir.DEFAULT_SLOT, fallback: false },
      { name: 'footer', fallback: true },
    ])
    expect(named('Card').slots).toMatchObject([{ name: ir.DEFAULT_SLOT, fallback: false }])
    expect(named('Board').slots).toBeUndefined()

    const outlets = viewsOf(named('Panel')).filter((view) => view.kind === 'slot')
    expect(outlets).toMatchObject([
      { name: ir.DEFAULT_SLOT, fallback: [] },
      { name: 'footer', fallback: [{ kind: 'text' }] },
    ])

    const [tasks, notes, card] = viewsOf(named('Board')).filter((view) => view.kind === 'instance')
    expect(tasks).toMatchObject({
      component: 'Panel',
      slots: [
        {
          slot: ir.DEFAULT_SLOT,
          children: [{ kind: 'each', key: { kind: 'member', name: 'id' } }],
        },
        { slot: 'footer', children: [{ kind: 'button' }, { kind: 'text' }] },
      ],
    })
    expect(notes).toMatchObject({ slots: [{ slot: ir.DEFAULT_SLOT }] })
    expect(card).toMatchObject({ component: 'Card', slots: [{ slot: ir.DEFAULT_SLOT }] })

    const [given] = viewsOf(named('Card')).filter((view) => view.kind === 'instance')
    expect(given).toMatchObject({
      slots: [
        { slot: ir.DEFAULT_SLOT, children: [{ kind: 'slot', name: ir.DEFAULT_SLOT }] },
        { slot: 'footer', children: [{ kind: 'text' }] },
      ],
    })
  })

  it('lay out what they are given in the room of the slot', () => {
    const { named } = lowered()
    const [tasks, notes] = viewsOf(named('Board')).filter(
      (view): view is ir.Instance => view.kind === 'instance',
    )
    const [given, footer] = tasks!.slots!
    expect(given!.children).toMatchObject([
      { kind: 'each', children: [{ kind: 'stack', style: { width: 'fill' } }] },
    ])
    expect(notes!.slots![0]!.children).toMatchObject([{ kind: 'text', style: { width: 'fill' } }])
    const [, words] = footer!.children
    expect(words).toMatchObject({ kind: 'text', style: { height: 'fill' } })
    expect(words).not.toMatchObject({ style: { width: 'fill' } })
  })

  for (const platform of ['mobile', 'desktop'] as const) {
    it(`become generic view parameters in SwiftUI on ${platform}`, { timeout: 120_000 }, () => {
      const { module } = lowered()
      const swift = targets.swiftui.emit(module, { platform })
      expect(swift.diagnostics).toEqual([])
      const panel = source(swift.files, 'Panel.swift')
      for (const native of [
        'struct Panel<Content: View, Footer: View>: View {',
        'let content: Content',
        'let footer: Footer?',
        'init(title: String, @ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer) {',
        'extension Panel where Footer == EmptyView {',
        '        self.footer = nil',
        'if let footer {',
      ])
        expect(panel).toContain(native)
      const card = source(swift.files, 'Card.swift')
      expect(card).toContain('struct Card<Content: View>: View {')
      expect(card).toContain(
        'Panel(title: heading) {\n                content\n            } footer: {',
      )
      expect(card).not.toContain('extension Card')
      const shown = source(swift.files, 'Board.swift')
      expect(shown).toContain('Panel(title: "Tasks") {\n                ForEach(tasks, id: \\.id)')
      expect(shown).toContain('} footer: {\n                Button {')
      if (!hasSwift) return
      const dir = mkdtempSync(join(tmpdir(), 'mavis-slots-'))
      try {
        const paths = swift.files
          .filter((file) => file.path.endsWith('.swift'))
          .map((file) => {
            const path = join(dir, basename(file.path))
            writeFileSync(path, file.contents)
            return path
          })
        const checked = typecheck(paths, platform)
        expect(checked.status, checked.stderr).toBe(0)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })

    it(`become composable lambdas in Compose on ${platform}`, () => {
      const { module } = lowered()
      const kotlin = targets.compose.emit(module, { platform })
      expect(kotlin.diagnostics).toEqual([])
      const panel = source(kotlin.files, 'Panel.kt')
      expect(panel).toContain(
        [
          '    __mvModifier: Modifier = Modifier,',
          '    footer: (@Composable () -> Unit)? = null,',
          '    content: @Composable ColumnScope.() -> Unit,',
          ') {',
        ].join('\n'),
      )
      expect(panel).toContain('if (footer != null) {\n                footer()\n            }')
      const shown = source(kotlin.files, 'Board.kt')
      expect(shown).toContain('            footer = {\n                MvButton(')
      expect(shown).toContain(') {\n            __mvState.tasks.forEach { task ->\n')
      expect(shown).toContain('key(task.id) {')
      expect(shown).toContain('"Read the guide", modifier = Modifier.align(Alignment.End)')
      expect(source(kotlin.files, 'Card.kt')).toContain(
        'content: @Composable ColumnScope.() -> Unit,',
      )
    })
  }

  it('show their fallbacks in a component that nothing shows', { timeout: 120_000 }, () => {
    const panel = fileURLToPath(new URL('./slots/Panel.vue', import.meta.url))
    const swift = compile({ root, files: [panel], platform: 'desktop' })
    expect(swift.diagnostics).toEqual([])
    const view = source(swift.files, 'Panel.swift')
    expect(view).toContain('extension Panel where Content == EmptyView, Footer == EmptyView {')
    expect(view).toContain('    init(title: String) {')
    expect(view).toContain('        self.content = EmptyView()')
    const kotlin = compile({ root, files: [panel], platform: 'desktop', target: 'compose' })
    expect(kotlin.diagnostics).toEqual([])
    expect(source(kotlin.files, 'Panel.kt')).toContain('    content: @Composable () -> Unit = {},')
    if (!hasSwift) return
    const dir = mkdtempSync(join(tmpdir(), 'mavis-slots-'))
    try {
      const path = join(dir, 'Panel.swift')
      writeFileSync(path, `${view}\nlet shown = Panel(title: "Alone")\n`)
      const font = join(dir, 'MvFont.swift')
      writeFileSync(font, source(swift.files, 'MvFont.swift'))
      const checked = typecheck([path, font], 'desktop')
      expect(checked.status, checked.stderr).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('run in the scope of the layout that holds them when what they are given needs it', () => {
    const dir = mkdtempSync(join(root, '.mavis-slots-'))
    try {
      writeFileSync(
        join(dir, 'Shelf.vue'),
        '<template><Stack axis="horizontal"><Text text="Shelf" /><slot /></Stack></template>',
      )
      writeFileSync(
        join(dir, 'Home.vue'),
        `<script setup lang="ts">import Shelf from './Shelf.vue'</script>
        <template><Stack><Shelf><Text text="Low" verticalAlignment="bottom" /></Shelf></Stack></template>`,
      )
      const generated = compile({ root, files: [join(dir, 'Home.vue')], target: 'compose' })
      expect(generated.diagnostics).toEqual([])
      expect(source(generated.files, 'Shelf.kt')).toContain(
        'content: @Composable RowScope.() -> Unit,',
      )
      expect(source(generated.files, 'Home.kt')).toContain('Modifier.align(Alignment.Bottom)')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('are refused where a layout would hug some of what they are given and not the rest', () => {
    const dir = mkdtempSync(join(root, '.mavis-slots-'))
    try {
      writeFileSync(
        join(dir, 'Chip.vue'),
        '<template><Stack><Stack axis="horizontal"><slot /></Stack></Stack></template>',
      )
      writeFileSync(
        join(dir, 'Chips.vue'),
        `<script setup lang="ts">import Chip from './Chip.vue'</script>
        <template><Stack>
          <Chip><Stack><Text text="Tall" /></Stack></Chip>
          <Chip><Text text="Short" height="20" /></Chip>
        </Stack></template>`,
      )
      for (const target of ['swiftui', 'compose'] as const) {
        const generated = compile({ root, files: [join(dir, 'Chips.vue')], target })
        expect(generated.diagnostics).toMatchObject([
          { code: 'unsupported-slot', span: { file: expect.stringMatching(/Chip\.vue$/) } },
        ])
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
