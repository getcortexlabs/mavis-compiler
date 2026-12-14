import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    'node_modules/@nativescript/core/package.json':
      '{ "name": "@nativescript/core", "types": "index.d.ts" }',
    'node_modules/@nativescript/core/index.d.ts': `export declare namespace ApplicationSettings {
  function getString(key: string): string | undefined
  function getString(key: string, defaultValue: string): string
  function getNumber(key: string): number | undefined
  function getNumber(key: string, defaultValue: number): number
  function getBoolean(key: string): boolean | undefined
  function getBoolean(key: string, defaultValue: boolean): boolean
  function setString(key: string, value: string): void
  function setNumber(key: string, value: number): void
  function setBoolean(key: string, value: boolean): void
  function hasKey(key: string): boolean
  function remove(key: string): void
  function clear(): void
}
export declare namespace Dialogs {
  function alert(message: string): Promise<void>
}
`,
    'node_modules/nativescript-vue/index.d.ts': `export * from 'vue'
export declare function $navigateTo(page: unknown, options?: { props?: Record<string, unknown> }): void
export declare function $navigateBack(): void
`,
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
        <ActionItem
          ios.systemIcon="13"
          android.systemIcon="ic_menu_revert"
          ios.position="left"
          @tap="title = ''"
        />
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

const pages: Record<string, string> = {
  'nativescript.config.ts': `export default { id: 'org.example.expenses', appPath: 'src' }\n`,
  'src/app.ts': `import { createApp } from 'nativescript-vue'
import App from './App.vue'

createApp(App).start()
`,
  'src/models.ts': `export interface Expense {
  id: number
  title: string
  amount: number
}
`,
  'src/App.vue': `<script setup lang="ts">
import Home from './Home.vue'
</script>

<template>
  <Frame>
    <Home />
  </Frame>
</template>
`,
  'src/Home.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
import Detail from './Detail.vue'
import type { Expense } from './models'

const expenses = ref<Expense[]>([{ id: 1, title: 'Rent', amount: 950 }])
</script>

<template>
  <Page>
    <ActionBar title="Expenses" />
    <ListView :items="expenses" @itemTap="$navigateTo(Detail, { props: { expense: $event.item } })">
      <template #default="{ item, index }">
        <Label :text="\`\${index + 1}. \${item.title}\`" />
      </template>
    </ListView>
  </Page>
</template>
`,
  'src/Detail.vue': `<script setup lang="ts">
import { $navigateTo } from 'nativescript-vue'
import Editor from './Editor.vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()

function edit() {
  $navigateTo(Editor, { props: { expense: props.expense, step: 5 } })
}
</script>

<template>
  <Page>
    <ActionBar :title="expense.title" />
    <Button text="Edit" @tap="edit" />
  </Page>
</template>
`,
  'src/Editor.vue': `<script setup lang="ts">
import { $navigateBack } from 'nativescript-vue'
import type { Expense } from './models'

const props = withDefaults(defineProps<{ expense: Expense; step?: number }>(), { step: 1 })

function more() {
  props.expense.amount += props.step
  $navigateBack()
}
</script>

<template>
  <Page>
    <ActionBar title="Amount" />
    <Button text="More" @tap="more" />
  </Page>
</template>
`,
}

const settings: Record<string, string> = {
  'src/session.ts': `import { ref } from 'nativescript-vue'
import { ApplicationSettings } from '@nativescript/core'

export const signedIn = ref(ApplicationSettings.getBoolean('signed-in', false))

export function signIn() {
  signedIn.value = true
  ApplicationSettings.setBoolean('signed-in', true)
}
`,
  'src/App.vue': `<script setup lang="ts">
import { computed, ref } from 'nativescript-vue'
import { ApplicationSettings, Dialogs } from '@nativescript/core'
import { signedIn, signIn } from './session'

const name = ref(ApplicationSettings.getString('user.name', ''))
const visits = ref(ApplicationSettings.getNumber('visits', 0) + 1)
const known = computed(() => ApplicationSettings.hasKey('user.name'))

function save() {
  ApplicationSettings.setString('user.name', name.value)
  ApplicationSettings.setNumber('visits', visits.value)
}

function forget() {
  ApplicationSettings.remove('user.name')
}
</script>

<template>
  <Page>
    <StackLayout>
      <TextField v-model="name" hint="Name" />
      <Label :text="known ? 'Saved' : 'New'" />
      <Button text="Save" @tap="save" />
      <Button text="Forget" @tap="forget" />
      <Button v-if="!signedIn" text="Sign in" @tap="signIn" />
    </StackLayout>
  </Page>
</template>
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
    expect(app).toContain('ToolbarItem(placement: .topBarLeading) {')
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

  it(
    'goes from page to page with $navigateTo and $navigateBack, given the props of each',
    { timeout: 60_000 },
    () => {
      const result = build(project(pages), 'src/app.ts', 'swiftui')
      expect(messages(result)).toEqual([])
      const app = file(result, 'App.swift')
      expect(app).toContain(
        'NavigationStack(path: _MavisRoute<FrameRoute>.path(Bindable(FrameStore.shared).path))',
      )
      expect(app).toContain('if route.screen == "Editor" {')
      expect(app).toContain(
        'Editor(expense: route.editorExpense!, step: (route.editorStep ?? 1.0))',
      )
      expect(app).toContain('Detail(expense: route.detailExpense!)')
      const home = file(result, 'Home.swift')
      expect(home).toContain('SwiftUI.List {')
      expect(home).toContain('ForEach(MvIndexed(expenses), id: \\.element.id) { index, item in')
      expect(home).toContain('Text(verbatim: "\\(index + 1). \\(item.title)")')
      expect(home).toContain(
        'FrameStore.shared.path = FrameStore.shared.path + [FrameRoute(screen: "Detail", editorExpense: nil, editorStep: nil, detailExpense: item)]',
      )
      const detail = file(result, 'Detail.swift')
      expect(detail).toContain(
        'FrameRoute(screen: "Editor", editorExpense: expense, editorStep: 5.0, detailExpense: nil)',
      )
      expect(file(result, 'Editor.swift')).toContain(
        'FrameStore.shared.path = FrameStore.shared.path.mvSlice(',
      )
      expect(messages(build(project(pages), 'src/app.ts', 'compose'))).toEqual([])
    },
  )

  it.skipIf(!hasSwift).each([
    ['the tasks', tasks, 'src/App.vue'],
    ['the pages', pages, 'src/app.ts'],
    ['the settings', settings, 'src/App.vue'],
  ])('type-checks %s in Swift', { timeout: 120_000 }, (_, files, entry) => {
    const dir = project(files)
    const result = build(dir, entry, 'swiftui')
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

  it('keeps on the device what ApplicationSettings keeps', { timeout: 60_000 }, () => {
    const swift = build(project(settings), 'src/App.vue', 'swiftui')
    expect(messages(swift)).toEqual([])
    const store = file(swift, 'SettingsStore.swift')
    expect(store).toContain('var userName: String? = MavisStorage.read("user.name", default: nil)')
    expect(store).toContain('var visits: Double? = MavisStorage.read("visits", default: nil)')
    const session = file(swift, 'SessionStore.swift')
    expect(session).toContain('var signedIn: Bool = (SettingsStore.shared.signedIn ?? false)')
    expect(swift.files.map(({ contents }) => contents).join('\n')).toContain(
      'SettingsStore.shared.signedIn = true',
    )
    const app = file(swift, 'App.swift')
    expect(app).toContain('(SettingsStore.shared.userName ?? "")')
    expect(app).toContain('SettingsStore.shared.userName = name')
    expect(app).toContain('SettingsStore.shared.userName = nil')
    expect(app).toContain('(SettingsStore.shared.userName != nil)')
    const kotlin = build(project(settings), 'src/App.vue', 'compose')
    expect(messages(kotlin)).toEqual([])
    const refused = build(
      project({
        ...settings,
        'src/App.vue': settings['src/App.vue']!.replace(
          "ApplicationSettings.remove('user.name')",
          "Dialogs.alert('Forgotten')",
        ).replace(
          "ApplicationSettings.setNumber('visits', visits.value)",
          "ApplicationSettings.setString('visits', 'many')",
        ),
      }),
      'src/App.vue',
      'swiftui',
    )
    expect(messages(refused)).toEqual([
      'visits is kept as one type, the same in every get and set',
      'visits is kept as one type, the same in every get and set',
      'Dialogs.alert of @nativescript/core is not supported yet: show an <Alert v-model="shown" title="…"> in the Page',
    ])
  })

  it(
    'says why a page is refused once, and not again where it is opened',
    { timeout: 60_000 },
    () => {
      const broken = {
        ...pages,
        'src/Editor.vue': pages['src/Editor.vue']!.replace(
          'withDefaults(defineProps<{ expense: Expense; step?: number }>(), { step: 1 })',
          'withDefaults(defineProps<{ expense: Expense; step?: number }>(), { step: 1 })\nconst draft = ref(props.expense.title)',
        ).replace(
          "import { $navigateBack } from 'nativescript-vue'",
          "import { $navigateBack, ref } from 'nativescript-vue'",
        ),
      }
      expect(messages(build(project(broken), 'src/app.ts', 'swiftui'))).toEqual([
        'An initial value cannot read props, state or computed values yet',
      ])
    },
  )

  it('compiles the example of the guide', { timeout: 60_000 }, () => {
    const guide = readFileSync(join(root, 'docs/guide/nativescript.md'), 'utf8')
    const written = (name: string) =>
      new RegExp('```(?:ts|vue) \\[' + name.replace('.', '\\.') + '\\]\\n([\\s\\S]*?)```').exec(
        guide,
      )![1]!
    const dir = project({
      'src/app.ts': written('src/app.ts'),
      'src/App.vue': written('src/App.vue'),
    })
    for (const target of ['swiftui', 'compose'] as const)
      expect(messages(build(dir, 'src/app.ts', target))).toEqual([])
  })

  it('says what a ListView needs to keep its rows', { timeout: 60_000 }, () => {
    const list = (body: string) =>
      messages(
        build(
          project({
            'src/App.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'

interface Thing {
  title: string
}

const words = ref(['one', 'two'])
const things = ref<Thing[]>([{ title: 'one' }])
const picked = ref('')

function open(word: string) {
  picked.value = word
}
</script>

<template>
  <Page>
${body}
  </Page>
</template>
`,
          }),
          'src/App.vue',
          'swiftui',
        ),
      )
    const row = '<template #default="{ item }"><Label :text="item" /></template>'
    expect(list(`<ListView :items="words" @itemTap="open($event.item)">${row}</ListView>`)).toEqual(
      [],
    )
    expect(list(`<ListView>${row}</ListView>`)).toContain(
      'A ListView shows its :items, as <ListView :items="expenses">',
    )
    expect(
      list(
        '<ListView :items="things"><template #default="{ item }"><Label :text="item.title" /></template></ListView>',
      ),
    ).toContain(
      'A ListView keeps each row by its item, a string or a number, or by an id field of it',
    )
    expect(list(`<ListView :items="words" @itemTap="open">${row}</ListView>`)).toContain(
      'itemTap gives $event.item and $event.index: call the function with them, as @itemTap="open($event.item)"',
    )
  })
})
