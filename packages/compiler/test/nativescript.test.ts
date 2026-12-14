import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A NativeScript-Vue project: nativescript-vue hands on what Vue gives, as the real one does. */
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-nativescript-'))
  made.push(dir)
  const all = {
    'package.json': JSON.stringify({
      name: 'tasks',
      dependencies: { '@nativescript/core': '~9.0.0', 'nativescript-vue': '^3.1.0' },
    }),
    'node_modules/nativescript-vue/package.json':
      '{ "name": "nativescript-vue", "types": "index.d.ts" }',
    'node_modules/nativescript-vue/index.d.ts': "export * from 'vue'\n",
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(dir: string, entry: string, target: Target): ReturnType<typeof compile> {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Tasks', identifier: 'com.example.tasks' },
  })
}

const file = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

const tasks: Record<string, string> = {
  'src/store.ts': `import { ref } from 'nativescript-vue'

export const done = ref(0)
`,
  'src/App.vue': `<script setup lang="ts">
import { computed, ref } from 'nativescript-vue'
import { done } from './store'

const title = ref('')
const urgent = ref(false)
const loading = ref(true)
const tasks = ref(['Buy milk', 'Call Ana'])
const left = computed(() => tasks.value.length - done.value)

function add() {
  tasks.value.push(title.value)
  title.value = ''
}
</script>

<template>
  <Frame>
    <Page>
      <ActionBar title="Tasks">
        <ActionItem text="Clear" ios.position="right" @tap="tasks = []" />
      </ActionBar>
      <ScrollView>
        <StackLayout padding="16">
          <Label class="title" text="Today" />
          <Label>
            <FormattedString>
              <Span :text="String(left)" />
              <Span text=" left" />
            </FormattedString>
          </Label>
          <GridLayout columns="*, auto" marginTop="8">
            <TextField v-model="title" hint="What to do" returnKeyType="done" @returnPress="add" />
            <Button col="1" text="Add" :isEnabled="title.length > 0" @tap="add" />
          </GridLayout>
          <StackLayout orientation="horizontal">
            <Label text="Urgent" />
            <Switch v-model="urgent" />
          </StackLayout>
          <ActivityIndicator :busy="loading" />
          <StackLayout v-for="task in tasks" :key="task" @tap="done++">
            <Label :text="task" textWrap="true" />
          </StackLayout>
          <Image src="https://example.com/cover.png" stretch="aspectFill" height="120" />
        </StackLayout>
      </ScrollView>
    </Page>
  </Frame>
</template>

<style scoped>
Label {
  font-size: 15;
}
.title {
  font-size: 22;
  font-weight: bold;
}
</style>
`,
}

describe('NativeScript-Vue', () => {
  it('compiles the elements of NativeScript to SwiftUI', () => {
    const result = build(project(tasks), 'src/App.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    const app = file(result, 'App.swift')
    expect(app).toContain('NavigationStack {')
    expect(app).toContain('.navigationTitle(Text(verbatim: "Tasks"))')
    expect(app).toContain('ToolbarItem(placement: .topBarTrailing) {')
    expect(app).toContain(
      'Text(verbatim: "Today")\n                        .modifier(MvFont(size: 22, weight: .bold))',
    )
    expect(app).toContain('Text(verbatim: "\\(left) left")')
    expect(app).toContain('SwiftUI.TextField(text: $title) { Text(verbatim: "What to do") }')
    expect(app).toContain('.submitLabel(.done)')
    expect(app).toContain('.disabled(!(title.utf16.count > 0))')
    expect(app).toContain('Toggle(isOn: $urgent) {}')
    expect(app).toContain('if loading {\n                        SwiftUI.ProgressView {')
    expect(app).toContain('StoreStore.shared.done += 1')
    expect(app).toContain(
      'MvPicture(source: .uri("https://example.com/cover.png"), alt: "", fill: true)',
    )
  })

  it('compiles the elements of NativeScript to Compose', () => {
    const result = build(project(tasks), 'src/App.vue', 'compose')
    expect(messages(result)).toEqual([])
    const app = file(result, 'App.kt')
    expect(app).toContain('MvToggle(__mvState.urgent, { __mvState.urgent = it }, Modifier)')
    expect(app).toContain('MvProgress("", Modifier.fillMaxWidth())')
  })

  it('starts from app.ts, with the app.css that NativeScript applies to every view', () => {
    const dir = project({
      'nativescript.config.ts': `export default { id: 'org.example.tasks', appPath: 'src' }\n`,
      'src/app.ts': `import { createApp } from 'nativescript-vue'
import App from './App.vue'
import './app.css'

createApp(App).start()
`,
      'src/app.css': `Label {
  color: #222222;
}
.muted {
  color: #717171;
}
`,
      'src/App.vue': `<template>
  <Page>
    <StackLayout>
      <Label text="Tasks" />
      <Label class="muted" text="None yet" />
    </StackLayout>
  </Page>
</template>
`,
    })
    const result = build(dir, 'src/app.ts', 'swiftui')
    expect(messages(result)).toEqual([])
    const app = file(result, 'App.swift')
    expect(app).toContain(
      'Text(verbatim: "Tasks")\n                .foregroundStyle(Color(red: 34 / 255, green: 34 / 255, blue: 34 / 255))',
    )
    expect(app).toContain(
      'Text(verbatim: "None yet")\n                .foregroundStyle(Color(red: 113 / 255, green: 113 / 255, blue: 113 / 255))',
    )
    expect(messages(build(dir, 'src/App.vue', 'swiftui'))).toEqual([])
  })

  it('says what keeps a .ts file from starting an app', () => {
    const dir = project({ 'src/app.ts': "import './app.css'\n" })
    expect(messages(build(dir, 'src/app.ts', 'swiftui'))).toEqual([
      'Start the app with createApp of a component imported from a .vue file',
    ])
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(tasks)
    const result = build(dir, 'src/App.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })

  it(
    'says what of NativeScript it cannot take yet, by the names it was written with',
    { timeout: 60_000 },
    () => {
      const page = (body: string) =>
        messages(
          build(
            project({
              'src/App.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
const shown = ref(true)
const picked = ref(new Date())
</script>

<template>
  <Page>
    <StackLayout>
${body}
    </StackLayout>
  </Page>
</template>
`,
            }),
            'src/App.vue',
            'swiftui',
          ),
        )
      expect(page('<WrapLayout />')).toEqual(['<WrapLayout> is not supported yet'])
      expect(page('<Label text="Hi" maxLines="2" />')).toEqual([
        'maxLines is not supported on Label yet',
      ])
      expect(page('<Label text="Hi" :visibility="shown ? \'visible\' : \'collapsed\'" />')).toEqual(
        ['visibility is not supported yet: show it with v-if or v-show'],
      )
      expect(page('<Image src="https://example.com/a.png" stretch="fill" />')).toEqual([
        'stretch takes aspectFit, aspectFill, written in place, for now',
      ])
      expect(page('<Progress :value="3" :maxValue="10" />')).toEqual([
        'A Progress with a value is not supported yet: an ActivityIndicator shows one that turns',
      ])
      expect(
        page(
          '<Label><FormattedString><Span text="Hi" fontWeight="bold" /></FormattedString></Label>',
        ),
      ).toEqual(['A Span takes its text, for now: give the Label the style of its text'])
    },
  )
})
