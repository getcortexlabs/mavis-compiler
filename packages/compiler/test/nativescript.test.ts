import { spawnSync } from 'node:child_process'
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

const guardedSettings = {
  'src/catalog.ts': `export interface City { id: string; title: string; rating: number }
const label = (id:string) => \`Stay \${id}\`
function city(value: Pick<City, 'id' | 'title'> & Partial<City>): City {
  return { rating: 4, ...value }
}
export const cities: City[] = [
  city({id: 'a', title: label('A')}),
  city({id: 'b', title: label('B'), rating: 5}),
]`,
  'src/filters.ts': `import { ApplicationSettings as settings } from '@nativescript/core'
import { ref, watch as observe, computed } from 'nativescript-vue'
import { cities } from './catalog'

export interface Search { city:string; price:number }
export const defaults: Readonly<Search> = { city:'', price:100 }
function loadSearch(): Search {
  try {
    const value = JSON.parse(settings.getString('search','null'))
    if (typeof value?.city === 'string' && Number.isFinite(value.price)) {
      return { city:value.city, price:Math.min(value.price,defaults.price) }
    }
  } catch {}
  return { ...defaults }
}
function loadSaved(): string[] {
  try {
    const value: unknown = JSON.parse(settings.getString('saved','[]'))
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string' && cities.some(city => city.id === id))
      : []
  } catch { return [] }
}
function loadThreads(): Record<string,string[]> {
  try {
    const value = JSON.parse(settings.getString('threads','{}'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value)
      .filter(([key,items]) => key.length > 0 && Array.isArray(items) && items.every(item => typeof item === 'string' && item.length <= 5))
      .slice(-2)) as Record<string,string[]>
  } catch { return {} }
}
const flags = [{price:5}, {price:8}] as const
function loadOffers():Record<string, Search> {
  try {
    const value=JSON.parse(settings.getString('offers','{}'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([key,entry])=>{
      const offer=entry as Search
      const city=cities.find(c=>c.id === key)
      return city && offer?.city === key && Number.isInteger(offer.price) && flags.some(f=>f.price===offer.price) && offer.price<=city.rating
    })) as Record<string, Search>
  } catch { return {} }
}
export const saved=ref(loadSaved())
observe(saved, v=>settings.setString('saved', JSON.stringify(v)))
export const search=ref<Search>(loadSearch())
observe(search, v=>settings.setString('search', JSON.stringify(v)))
export const threads=ref(loadThreads())
observe(threads, v=>settings.setString('threads',JSON.stringify(v)), {flush:'sync'})
export const offers=ref(loadOffers())
export const count=computed(()=>saved.value.length || undefined)
export const score=ref(0)
observe(score, n=>settings.setNumber('score',n))
export const selected=ref(settings.getString('tab','home'))
observe(selected, v=>settings.setString('tab',v))
let token: object = {}
export const currentToken=()=>token
export function reset(){ token={} }
`,
  'src/App.vue': `<script setup lang="ts">
import { saved, search, selected, reset, currentToken } from './filters'
</script>
<template><Page><StackLayout>
  <Label :text="saved.join(',')" />
  <Label :text="search.city" />
  <Label :text="selected" />
  <Button text="Reset" @tap="reset" />
</StackLayout></Page></template>`,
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

// A small sfnt directory for testing name lookup and packaging without vendoring a font.
function fontDirectory(name: string, weight: number): Buffer {
  const text = Buffer.from(name, 'utf16le').swap16()
  const bytes = Buffer.alloc(100 + text.length)
  bytes.write('OTTO')
  bytes.writeUInt16BE(4, 4)
  for (const [i, tag] of ['cmap', 'head', 'OS/2', 'name'].entries()) {
    const at = 12 + 16 * i
    bytes.write(tag, at)
    bytes.writeUInt32BE(i === 3 ? 82 : 76, at + 8)
    bytes.writeUInt32BE(i === 3 ? 18 + text.length : 6, at + 12)
  }
  bytes.writeUInt16BE(weight, 80)
  bytes.writeUInt16BE(1, 84)
  bytes.writeUInt16BE(18, 86)
  bytes.writeUInt16BE(3, 88)
  bytes.writeUInt16BE(1, 94)
  bytes.writeUInt16BE(text.length, 96)
  text.copy(bytes, 100)
  return bytes
}

const savedSelection = {
  'src/tabs.ts': `import { ref } from 'nativescript-vue'
import { ApplicationSettings } from '@nativescript/core'

const key = 'recent.tab'
const tabs = ['home', 'saved', 'settings']
const restored = ApplicationSettings.getString(key, 'home')
export const current = ref(tabs.includes(restored) ? restored : 'home')

export function select() {
  current.value = 'saved'
  ApplicationSettings.setString(key, current.value)
}
`,
  'src/App.vue': `<script setup lang="ts">
import { current, select } from './tabs'
</script>
<template><Page><Button :text="current" @tap="select" /></Page></template>`,
}

const tabbed = {
  'nativescript.config.ts': "export default { appPath: 'src' }",
  'src/app.css': `Page { color: #222; font-size: 15; }
TabView {
  tab-background-color: white;
  tab-text-color: #717171;
  selected-tab-text-color: #ff385c;
  tab-text-font-size: 10;
}
.primary { background: linear-gradient(to right, #e61e4d, rgba(255, 40, 0, 0.5) 30%, #d70466); }`,
  'src/App.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
const selected = ref(1)
function next() { selected.value = 0 }
</script>
<template>
  <TabView v-model:selectedIndex="selected">
    <TabViewItem title="List">
      <Page>
        <StackLayout>
          <GridLayout columns="2*, 1, 3*" rows="auto, auto">
            <Label id="heading" accessible="true" text="Title" />
            <StackLayout col="1" backgroundColor="#ddd" />
            <Label col="2" text="Price" />
            <Label row="1" text="A" />
            <StackLayout row="1" col="1" />
            <Label row="1" col="2" text="B" scaleX="-1" />
          </GridLayout>
        </StackLayout>
      </Page>
    </TabViewItem>
    <TabViewItem title="Saved">
      <Button class="primary" text="Open" @tap="next" />
    </TabViewItem>
  </TabView>
</template>`,
}

describe('NativeScript-Vue', () => {
  it('skips decorative private-use glyphs and keeps labels and descriptions readable', () => {
    const dir = project({
      'src/App.vue': `<template><Page><StackLayout>
        <Label text="&#xe001;" isUserInteractionEnabled="false"/>
        <Label text="Hello" isUserInteractionEnabled="false"/>
        <Label text="&#xe002;" isUserInteractionEnabled="false" accessibilityLabel="Info"/>
    </StackLayout></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(result.diagnostics).toEqual([])
      const code = file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')
      expect(
        code.split(
          target === 'swiftui' ? '.accessibilityHidden(true)' : '.mvAccess(hidden = true)',
        ),
      ).toHaveLength(2)
      expect(code).toContain('Info')
      expect(code).toContain('Hello')
    }
  })

  it('requires page actions to have an ancestor provider', () => {
    const dir = project({
      'src/state.ts': `import {ref} from 'nativescript-vue'
export const marks=ref<string[]>([])
export function toggle(id:string){marks.value.push(id)}`,
      'src/actions.ts': `import {computed,provide,inject} from 'nativescript-vue'
import {usePageActions} from 'vue-router-ns'
import {marks,toggle} from './state'
const key=Symbol('mark')
const books=[{id:'a'}]
export function register(){
  const menu=usePageActions(books.map(book=>({
    id:book.id,title:()=>marks.value.includes(book.id)?'Clear':'Mark',
    image:()=>(marks.value.includes(book.id)?'minus':'plus'),run:()=>toggle(book.id)
  })))
  provide(key,menu)
}
export function useMark(id:()=>string){
  const menu=inject(key)
  if(!menu)throw new Error('Missing menu')
  const marked=computed(()=>marks.value.includes(id()))
  const entry=computed(()=>menu.get(id())!)
  return {menu,entry,marked}
}`,
      'src/App.vue': `<script setup lang="ts">
import {useMark} from './actions'
const props=defineProps<{id:string}>()
const {menu,entry,marked}=useMark(()=>props.id)
</script><template><Page><Button :text="entry.title" @tap="menu.dispatch(id)" /></Page></template>`,
    })
    expect(messages(build(dir, 'src/App.vue', 'compose')).join(' ')).toContain(
      'Page actions need a provider',
    )
  })

  it('renders measured sizes, inline emphasis and selected state and copies plain text', () => {
    const dir = project({
      'node_modules/@nativescript/core/index.d.ts':
        'export const Utils:{copyToClipboard(value:string):void}; export const Screen:{mainScreen:{widthDIPs:number}}',
      'src/App.vue': `<script setup lang="ts">
import {computed,ref} from 'nativescript-vue'
import {Screen,Utils} from '@nativescript/core'
const chosen=ref(true)
const note=ref('')
const size=computed(()=>Math.round(Screen.mainScreen.widthDIPs*0.5))
function copy(){ Utils.copyToClipboard('Sample') }
</script>
<template>
  <Page><StackLayout>
    <Label :height="size+12" marginTop="-4"><FormattedString><Span text="One" fontWeight="700" /><Span text=" place" /></FormattedString></Label>
    <TextView v-model="note" returnKeyType="done" @returnPress="$event.object.dismissSoftInput()" />
    <Button text="Copy" :accessibilityState="chosen ? 'selected' : undefined" @tap="copy" />
  </StackLayout></Page>
</template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const view = file(result, swift ? 'App.swift' : 'App.kt')
      expect(view).toContain('copyToClipboard(')
      expect(view).toContain(
        swift ? 'MvDoneEditor(text:' : 'multiline = true, dismissOnDone = true',
      )
      expect(view).toContain(swift ? '.isSelected' : 'this.selected =')
      expect(view).toContain(swift ? '.bold' : 'FontWeight(700)')
    }
  })

  it('uses numeric tab selection, inherited page styles and proportional grids on both targets', () => {
    const dir = project(tabbed)
    const swift = build(dir, 'src/App.vue', 'swiftui')
    expect(messages(swift)).toEqual([])
    const app = file(swift, 'App.swift')
    expect(app).toContain('selection: mvTabIndex($selected)')
    expect(app).toContain('background: .white, size: 10')
    expect(app).toContain('.modifier(MvFont(size: 15))')
    expect(app).toContain('MvWeightedStack(axis: .horizontal, weights: [2, 0, 3])')
    expect(app).toContain('.accessibilityIdentifier("heading")')
    expect(app).toContain('.scaleEffect(x: -1, y: 1)')
    expect(app).toContain('location: 0.3)')
    expect(app).toContain('startPoint: .leading, endPoint: .trailing')
    const kotlin = build(dir, 'src/App.vue', 'compose')
    expect(messages(kotlin)).toEqual([])
    const view = file(kotlin, 'App.kt')
    expect(view).toContain('__mvState.selected = it.toLong()')
    expect(view).toContain(
      'selected = Color(0xFFFF385C), normal = Color(0xFF717171), background = Color(0xFFFFFFFF), size = 10.sp',
    )
    expect(view).toContain('Modifier.weight(3f)')
    expect(view).toContain('.testTag("heading")')
    expect(view).toContain('.scale(-1f, 1f)')
    expect(view).toContain(
      'Brush.horizontalGradient(0f to Color(0xFFE61E4D), 0.3f to Color(0x80FF2800)',
    )
  })

  it('inherits Page text defaults across TabView and preserves fractional indices for fallback', () => {
    const dir = project({
      ...tabbed,
      'src/App.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
const tab = ref(1.5)
</script>
<template><Page><TabView v-model:selectedIndex="tab">
  <TabViewItem title="One"><Label text="First" /></TabViewItem>
  <TabViewItem title="Two"><Label text="Second" fontSize="20" /></TabViewItem>
</TabView></Page></template>`,
    })
    const swift = build(dir, 'src/App.vue', 'swiftui')
    expect(messages(swift)).toEqual([])
    expect(file(swift, 'App.swift')).toContain('MvFont(size: 15)')
    expect(file(swift, 'App.swift')).toContain('MvFont(size: 20)')
    const kotlin = build(dir, 'src/App.vue', 'compose')
    expect(messages(kotlin)).toEqual([])
    expect(file(kotlin, 'App.kt')).toContain('tab.toString().removeSuffix(".0")')
  })

  it('starts at a literal index and diagnoses invalid or ambiguous tab selections', () => {
    const page = (attr: string) =>
      build(
        project({
          ...tabbed,
          'src/App.vue': tabbed['src/App.vue'].replace('v-model:selectedIndex="selected"', attr),
        }),
        'src/App.vue',
        'swiftui',
      )
    expect(file(page('selectedIndex="1"'), 'App.swift')).toContain('initial: 1')
    expect(messages(page('selectedIndex="2"'))).toContainEqual(
      expect.stringContaining('zero-based index'),
    )
    expect(messages(page('v-model:selectedIndex="selected" selectedIndex="0"'))).toContainEqual(
      expect.stringContaining('either selectedIndex'),
    )
  })

  it('resolves ~/ images from appPath even for nested components', () => {
    const dir = project({
      'nativescript.config.ts': tabbed['nativescript.config.ts'],
      'src/nested/App.vue':
        '<template><Page><Image src="~/assets/cover.jpg" alt="Cover" /></Page></template>',
      'src/assets/cover.jpg': '',
    })
    writeFileSync(join(dir, 'src/assets/cover.jpg'), Buffer.from([255, 216, 255, 217]))
    const result = build(dir, 'src/nested/App.vue', 'swiftui')
    expect(messages(result)).toEqual([])
    expect(result.files.some((f) => f.path.endsWith('.jpg'))).toBe(true)
  })

  it('describes titled catalog pictures without overwriting explicit accessibility labels', () => {
    const dir = project({
      'src/photos.ts': `export interface Photo { id:string; title:string; image:string }
export const photos:Photo[]=[{id:'1',title:'Wild meadow',image:'https://example.org/field.jpg'}]`,
      'src/App.vue': `<script setup lang="ts">
import {photos} from './photos'
</script><template><Page><StackLayout><StackLayout v-for="p in photos" :key="p.id">
<Image :src="p.image" height="80"/>
<Image :src="p.image" height="80" accessibilityLabel="Flowers"/>
</StackLayout></StackLayout></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(result.diagnostics).toEqual([])
      const view = file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')
      expect(view).toContain('p.title')
      expect(view).toContain('"Flowers"')
    }
  })

  it('packages the distinct local images of a catalog field accessed through a lookup', () => {
    const dir = project({
      'nativescript.config.ts': tabbed['nativescript.config.ts'],
      'src/assets/city.jpg': '',
      'src/cards.ts': `export interface Card {id:string; image:string}
export const cards:Card[]=[{id:'x',image:'~/assets/city.jpg'},{id:'y',image:'~/assets/city.jpg'}]`,
      'src/App.vue': `<script setup lang="ts">
import {cards} from './cards'
const card=cards.find(c=>c.id==='x')!
</script><template><Page><Image :src="card.image" alt="City" /></Page></template>`,
    })
    writeFileSync(join(dir, 'src/assets/city.jpg'), Buffer.from([255, 216, 255, 217]))
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(messages(result)).toEqual([])
      expect(result.files.filter((f) => f.path.endsWith('.jpg'))).toHaveLength(1)
      expect(file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')).toContain(
        '~/assets/city.jpg',
      )
    }
  })

  it('matches family lists against font metadata, selects by weight and packages each used face once', () => {
    const dir = project({
      'nativescript.config.ts': tabbed['nativescript.config.ts'],
      'src/app.css': `.title { font-family: 'Missing', 'Example Text' }`,
      'src/fonts/Unused.otf': '',
      'src/App.vue': `<template><StackLayout>
        <Label class="title" text="One" />
        <Label class="title" text="Two" fontWeight="bold" />
        <Label fontFamily="Regular" text="Three" />
      </StackLayout></template>`,
    })
    const regular = fontDirectory('Example Text', 400)
    const bold = fontDirectory('Example Text', 700)
    writeFileSync(join(dir, 'src/fonts/Regular.otf'), regular)
    writeFileSync(join(dir, 'src/fonts/Bold.otf'), bold)
    writeFileSync(join(dir, 'src/fonts/Unused.otf'), fontDirectory('Other', 400))
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(messages(result)).toEqual([])
      const assets = result.files.filter((f) => f.path.endsWith('.otf'))
      expect(assets).toHaveLength(2)
      const app = file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')
      for (const [bytes, times] of [
        [regular, 2],
        [bold, 1],
      ] as const) {
        const asset = assets.find((f) => f.contents === bytes.toString('base64'))
        expect(asset?.encoding).toBe('base64')
        expect(app.split(asset!.path.split('/').at(-1)!)).toHaveLength(times + 1)
      }
    }
  })

  it('refuses an unknown or damaged font without writing a partial app', () => {
    const dir = project({
      'app/App.vue': '<template><Label text="Test" fontFamily="Bad" /></template>',
      'app/fonts/Bad.otf': 'OTTO',
    })
    const result = build(dir, 'app/App.vue', 'compose')
    expect(result.files).toEqual([])
    expect(result.diagnostics.map((d) => d.code)).toEqual(['invalid-font'])
  })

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
    ['the guarded settings', guardedSettings, 'src/App.vue'],
    ['the restored tab', savedSelection, 'src/App.vue'],
    ['indexed tabs and grids', tabbed, 'src/App.vue'],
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
          '<Label><FormattedString><Span text="Hi" letterSpacing="2" /></FormattedString></Label>',
        ),
      ).toEqual(['A Span takes its text, for now: give the Label the style of its text'])
    },
  )

  it('resolves a saved selection from a list and a named settings key at store initialization', () => {
    const dir = project(savedSelection)
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(messages(result)).toEqual([])
      const source = file(result, target === 'swiftui' ? 'TabsStore.swift' : 'TabsStore.kt')
      expect(source).toContain('contains(')
      expect(source).toContain('SettingsStore')
      expect(source).toContain('"home"')
      expect(source).toContain('"settings"')
      expect(
        file(result, target === 'swiftui' ? 'SettingsStore.swift' : 'SettingsStore.kt'),
      ).toContain('"recent.tab"')
    }
    const conflict = project({
      ...savedSelection,
      'src/tabs.ts': savedSelection['src/tabs.ts'].replace(
        'setString(key, current.value)',
        "setBoolean('recent.tab', true)",
      ),
    })
    expect(messages(build(conflict, 'src/App.vue', 'swiftui'))).toContain(
      'recent.tab is kept as one type, the same in every get and set',
    )
    const dynamic = project({
      ...savedSelection,
      'src/tabs.ts': savedSelection['src/tabs.ts'].replace(
        'setString(key, current.value)',
        'setString(current.value, current.value)',
      ),
    })
    expect(messages(build(dynamic, 'src/App.vue', 'swiftui'))).toContain(
      'setString takes a string literal or a const initialized with one',
    )
  })

  it.skipIf(!hasSwift)(
    'runs guarded store restoration and serialization in Swift',
    { timeout: 60000 },
    () => {
      const dir = project(guardedSettings)
      const result = build(dir, 'src/App.vue', 'swiftui')
      expect(messages(result)).toEqual([])
      const sources = result.files
        .filter(
          ({ path }) =>
            /\/(Models|Stores)\/|\/(MvJSON(Field|Record)?|MvMap)\.swift$/.test(path) &&
            path.endsWith('.swift'),
        )
        .map(({ path, contents }) => {
          const filename = join(dir, path.split('/').at(-1)!)
          writeFileSync(filename, contents)
          return filename
        })
      const main = join(dir, 'Validate.swift')
      writeFileSync(
        main,
        `import Foundation

enum MavisStorage {
  static func read<T>(_ key:String, default initial:T) -> T { initial }
  static var writes = [String]()
  static func save<T>(_ value:T, key:String) { writes.append(key) }
  static func track<T>(_ key:String, _ value:()->T) {}
}

@main struct Validate {
  @MainActor static func main() throws {
    let settings=SettingsStore.shared
    settings.saved = #"["bad", "a", 10, true, "b"]"#
    settings.search = #"{"city":"Porto","price":true}"#
    settings.threads = #"{"q":["first"],"bad":[false],"z":["good"],"bad2":["too long"],"a":["last"]}"#
    settings.offers = #"{"a":{"city":"a","price":5},"b":{"city":"b","price":5},"c":false}"#
    let data=FiltersStore.shared
    precondition(data.saved == ["a","b"] && data.count == 2)
    precondition(data.search.price == 100 && data.search.city.isEmpty)
    precondition(data.threads.keys == ["z","a"] && data.offers.keys == ["b"])
    data.score = 4
    precondition(settings.score == 4)
    data.selected = "away"
    data.saved = []
    precondition(data.count == nil && settings.saved == "[]" && settings.tab == "away")
    data.threads = MvMap([("z",["one"]),("a",["two"])])
    precondition(settings.threads == #"{"z":["one"],"a":["two"]}"#)
    precondition(MavisStorage.writes.last == "threads")
    let updated = data.threads.refreshing("z", ["again"], keeping: 2)
    precondition(updated.keys == ["a","z"] && updated["z"] == ["again"])
    precondition(updated.refreshing("b",["new"],keeping:2).keys == ["z","b"])
    let raw = try MvJSON.parse(#"{"z":1,"11":2,"3":3,"a":{"key":true}}"#)
    precondition(raw.keys == ["3","11","z","a"])
    precondition((try? MvJSON.parse("[")) == nil)
    print("Restored")
  }
}`,
      )
      const binary = join(dir, 'Validate')
      const compiled = spawnSync(
        'xcrun',
        ['swiftc', '-parse-as-library', ...sources, main, '-o', binary],
        { encoding: 'utf8' },
      )
      expect(compiled.status, compiled.stderr).toBe(0)
      const run = spawnSync(binary, [], { encoding: 'utf8' })
      expect(run.status, run.stderr).toBe(0)
      expect(run.stdout.trim()).toBe('Restored')
    },
  )

  it('compiles the persisted list from both editions of the guide', () => {
    for (const locale of ['', 'pt']) {
      const guide = readFileSync(join(root, 'docs', locale, 'guide/nativescript.md'), 'utf8')
      const dir = project({
        'src/saved.ts': guide.split('```ts [src/saved.ts]')[1]!.split('```')[0]!,
        'src/App.vue': `<script setup lang="ts">
import { saved } from './saved'
</script>
<template><Page><Label :text="saved.join(',')" /></Page></template>`,
      })
      for (const target of ['swiftui', 'compose'] as const)
        expect(messages(build(dir, 'src/App.vue', target))).toEqual([])
    }
  })

  it('attaches module settings watchers once and emits the helpers that initialize the store', () => {
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(project(guardedSettings), 'src/App.vue', target)
      expect(messages(result)).toEqual([])
      const source = file(result, target === 'swiftui' ? 'FiltersStore.swift' : 'FiltersStore.kt')
      expect(source).toContain('MvJSON.parse(')
      expect(source).toContain('MvJSON.encode(')
      expect(source).toContain('loadThreads()')
      expect(source).toContain('loadOffers()')
      expect(source).toContain('SettingsStore')
      expect(source).toContain(
        target === 'swiftui' ? 'MvJSON.encodeRecord(threads)' : 'MvCodecs.record(',
      )
      expect(file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')).not.toContain(
        'loadThreads',
      )
    }
  })

  it.each([
    ["typeof value?.city === 'string' && ", '', 'Check a parsed JSON value'],
    [
      "typeof value?.city === 'string' && Number.isFinite(value.price)",
      "typeof value?.city === 'string' || Number.isFinite(value.price)",
      'Check a parsed JSON value',
    ],
    ["{flush:'sync'}", '{immediate:true}', 'A module watch'],
    ["settings.setString('tab',v)", "settings.setString('tab','other')", 'A module watch'],
    [
      "settings.getString('saved','[]')",
      "settings.getString('saved','[]'), customReviver",
      'Read JSON.parse',
    ],
    ['let token: object = {}', 'let token: object = { owner: 1 }', 'A .ts file that holds state'],
    ['token={} }', 'token={ owner: 1 } }', 'An opaque identity'],
  ])('refuses unsafe settings change from %s to %s', (before, after, reason) => {
    expect(guardedSettings['src/filters.ts']).toContain(before)
    const dir = project({
      ...guardedSettings,
      'src/filters.ts': guardedSettings['src/filters.ts'].replace(before, after),
    })
    const result = build(dir, 'src/App.vue', 'compose')
    expect(messages(result).join(' ')).toContain(reason)
    expect(result.files).toEqual([])
  })

  it('uses a bounded prefix for NativeScript text read from settings', () => {
    const dir = project({
      ...settings,
      'src/session.ts':
        settings['src/session.ts']! +
        "\nexport const display = ref(ApplicationSettings.getString('username', '').slice(0, 40))\n",
      'src/App.vue': settings['src/App.vue']!.replace(
        "getString('user.name', '')",
        "getString('user.name', '').slice(0, 40)",
      ),
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'src/App.vue', target)
      expect(messages(result)).toEqual([])
      expect(file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')).toContain('.mvPrefix(40)')
      expect(
        file(result, target === 'swiftui' ? 'SessionStore.swift' : 'SessionStore.kt'),
      ).toContain('.mvPrefix(40)')
    }
  })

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

  it('compiles the tabs example in both editions of the guide', { timeout: 60_000 }, () => {
    for (const locale of ['', 'pt']) {
      const guide = readFileSync(join(root, 'docs', locale, 'guide/nativescript.md'), 'utf8')
      const example = guide.split('## ' + (locale ? 'Abas' : 'Tabs'))[1]!
      const dir = project({
        'app/App.vue': example.split('```vue')[1]!.split('```')[0]!,
        'app/app.css': example.split('```css [app.css]')[1]!.split('```')[0]!,
      })
      for (const target of ['swiftui', 'compose'] as const)
        expect(messages(build(dir, 'app/App.vue', target))).toEqual([])
    }
  })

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
