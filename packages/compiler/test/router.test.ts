import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-router-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(dir: string, entry: string, target: Target): ReturnType<typeof compile> {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Routes', identifier: 'com.example.routes' },
  })
}

const file = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const router = `import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ProfileView from '../views/ProfileView.vue'

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/profile/:id', name: 'profile', component: ProfileView, props: true },
    { path: '/about', component: () => import('../views/AboutView.vue') },
  ],
})
`

const app: Record<string, string> = {
  'router/index.ts': router,
  'App.vue': `<script setup lang="ts">
import { RouterView } from 'vue-router'
</script>

<template>
  <RouterView />
</template>
`,
  'views/HomeView.vue': `<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<template>
  <Screen>
    <Toolbar title="Home" />
    <Column>
      <Button text="Open Ana" @click="router.push('/profile/7')" />
      <Button text="About" @click="router.replace('/about')" />
    </Column>
  </Screen>
</template>
`,
  'views/ProfileView.vue': `<script setup lang="ts">
import { useRouter } from 'vue-router'

const props = defineProps<{ id: string }>()
const router = useRouter()
</script>

<template>
  <Screen>
    <Toolbar title="Profile" />
    <Column>
      <Text :text="'Profile ' + props.id" />
      <Button text="Go back" @click="router.back()" />
    </Column>
  </Screen>
</template>
`,
  'views/AboutView.vue': `<template>
  <Screen>
    <Text text="About" />
  </Screen>
</template>
`,
}

const linked: Record<string, string> = {
  ...app,
  'router/index.ts': router.replace(
    "{ path: '/about', component",
    "{ path: '/about/:topic', name: 'about', component",
  ),
  'views/HomeView.vue': `<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

const router = useRouter()
const people = ref([7, 8])

function open(id: number) {
  router.push({ name: 'profile', params: { id } })
}
</script>

<template>
  <Screen>
<Column>
  <Button text="Open" @click="open(7)" />
  <Button text="Help" @click="router.replace({ path: '/about/help' })" />
  <RouterLink v-for="person in people" :key="person" :to="{ name: 'profile', params: { id: person } }">Person {{ person }}</RouterLink>
  <RouterLink to="/about/team" replace>Team</RouterLink>
</Column>
  </Screen>
</template>
`,
  'views/AboutView.vue': `<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const title = computed(() => 'About ' + route.params.topic)
</script>

<template>
  <Screen>
<Column>
  <Text :text="title" />
  <Text :text="'On ' + route.params.topic" />
</Column>
  </Screen>
</template>
`,
}

describe('vue-router', () => {
  it('shows the screen of each route in a NavigationStack in Swift', () => {
    const result = build(project(app), 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const shown = file(result, 'App.swift')
    expect(shown).toContain('NavigationStack(path: Bindable(RouterStore.shared).path) {')
    expect(shown).toContain(
      'ProfileView(id: routeParam(route: route, pattern: "/profile/:id", name: "id"))',
    )
    expect(shown).toContain('} else if routeMatches(route: route, pattern: "/about") {')
    expect(file(result, 'RouterStore.swift')).toContain('var path: [String] = []')
    const home = file(result, 'HomeView.swift')
    expect(home).toContain('routerPush("/profile/7")')
    expect(home).toContain('routerReplace("/about")')
    expect(file(result, 'ProfileView.swift')).toContain('routerBack()')
    expect(file(result, 'MvRouter.swift')).toContain(
      'func routeMatches(route: String, pattern: String) -> Bool',
    )
  })

  it('shows the screen of each route in Compose', () => {
    const result = build(project(app), 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = result.files.map(({ contents }) => contents).join('\n')
    expect(kotlin).toContain('routeMatches(route, "/profile/:id")')
    expect(kotlin).toContain('object RouterStore {')
    expect(file(result, 'MavisRouter.kt')).toContain(
      'fun routeParam(route: String, pattern: String, name: String): String',
    )
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(linked)
    const result = build(dir, 'App.vue', 'swiftui')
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

  it('opens places by name, by path and through RouterLink, and reads params with useRoute', () => {
    const result = build(project(linked), 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const home = file(result, 'HomeView.swift')
    expect(home).toContain('routerPush("/profile/\\(id)")')
    expect(home).toContain('routerReplace("/about/help")')
    expect(home).toContain('routerPush("/profile/\\(person)")')
    expect(home).toContain('routerReplace("/about/team")')
    expect(file(result, 'App.swift')).toContain(
      'AboutView(__mvPushed: true, topic: routeParam(route: route, pattern: "/about/:topic", name: "topic"))',
    )
    expect(file(result, 'AboutView.swift')).toContain('let topic: String')
    const compose = build(project(linked), 'App.vue', 'compose')
    expect(compose.diagnostics).toEqual([])
  })

  it('says what of a place it cannot take', () => {
    const result = build(
      project({
        ...app,
        'views/HomeView.vue': `<script setup lang="ts">
import { RouterLink, useRouter } from 'vue-router'

const router = useRouter()
</script>

<template>
  <Screen>
    <Column>
      <Button text="Nowhere" @click="router.push({ name: 'nowhere' })" />
      <Button text="Missing" @click="router.push({ name: 'profile' })" />
      <Button text="Query" @click="router.push({ path: '/about', query: { q: 'a' } })" />
      <RouterLink :to="{ name: 'profile', params: { id: 7, tab: 'x' } }">Ana</RouterLink>
    </Column>
  </Screen>
</template>
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'A Navigation holds the Screen it starts with',
      'No route of createRouter is named nowhere',
      'The route profile takes the param id',
      "A place of vue-router is { name: 'profile', params: { id } } or { path: '/about' }, for now",
      'tab is no param of /profile/:id, the path of profile',
    ])
    const missing = build(project({ 'App.vue': app['App.vue']! }), 'App.vue', 'swiftui')
    expect(missing.diagnostics.map(({ message }) => message)).toEqual([
      'RouterView shows the routes of createRouter in router.ts or router/index.ts beside this component',
    ])
  })
})

const react: Record<string, string> = {
  'router.tsx': `import { createBrowserRouter } from 'react-router'
import Home from './screens/Home'
import Profile from './screens/Profile'

export const router = createBrowserRouter([
  { path: '/', element: <Home /> },
  { path: '/profile/:id', Component: Profile },
])
`,
  'App.tsx': `import { RouterProvider } from 'react-router'
import { router } from './router'

export default function App() {
  return <RouterProvider router={router} />
}
`,
  'screens/Home.tsx': `import { useNavigate } from 'react-router'
import { Button, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Home() {
  const navigate = useNavigate()
  return (
    <Screen>
      <Button onClick={() => navigate('/profile/7', { replace: true })}>Open Ana</Button>
    </Screen>
  )
}
`,
  'screens/Profile.tsx': `import { useNavigate, useParams } from 'react-router'
import { Button, Column, Screen, Text } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Profile() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <Screen>
      <Column>
        <Text>{'Profile ' + id}</Text>
        <Button onClick={() => navigate(-1)}>Go back</Button>
      </Column>
    </Screen>
  )
}
`,
}

describe('React Router', () => {
  it('shows the screen of each route, given the params that it takes apart', () => {
    const result = build(project(react), 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'App.swift')).toContain(
      'id: routeParam(route: route, pattern: "/profile/:id", name: "id"))',
    )
    expect(file(result, 'Home.swift')).toContain('routerReplace("/profile/7")')
    expect(file(result, 'Profile.swift')).toContain('routerBack()')
    const kotlin = build(project(react), 'App.tsx', 'compose')
    expect(kotlin.diagnostics).toEqual([])
  })

  it('says which hooks of the router it cannot take', () => {
    const result = build(
      project({
        ...react,
        'screens/Home.tsx': `import { useLocation } from 'react-router'
import { Screen, Text } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Home() {
  const location = useLocation()
  return (
    <Screen>
      <Text>{location.pathname}</Text>
    </Screen>
  )
}
`,
      }),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toContain(
      'useLocation is not supported yet: a screen takes its params apart with useParams, and goes elsewhere with useNavigate',
    )
  })
})

const navigationTypes = `import type { ReactElement, ReactNode } from 'react'

export type ParamListBase = Record<string, object | undefined>

type Args<P extends ParamListBase, N extends keyof P> = undefined extends P[N]
  ? [screen: N, params?: P[N]]
  : [screen: N, params: P[N]]

export interface NavigationProp<P extends ParamListBase = ParamListBase> {
  navigate<N extends keyof P>(...args: Args<P, N>): void
  goBack(): void
}

export interface RouteProp<P extends ParamListBase, N extends keyof P = keyof P> {
  key: string
  name: N
  params: P[N]
}

export declare function NavigationContainer(props: { children: ReactNode }): ReactElement | null
export declare function useNavigation<T = NavigationProp>(): T
export declare function useRoute<T = RouteProp<ParamListBase>>(): T
export declare function useIsFocused(): boolean
`

const stackTypes = `import type { ReactElement, ReactNode } from 'react'
import type { NavigationProp, ParamListBase, RouteProp } from '@react-navigation/native'

type Args<P extends ParamListBase, N extends keyof P> = undefined extends P[N]
  ? [screen: N, params?: P[N]]
  : [screen: N, params: P[N]]

export interface NativeStackNavigationProp<P extends ParamListBase, N extends keyof P = keyof P>
  extends NavigationProp<P> {
  push<M extends keyof P>(...args: Args<P, M>): void
  replace<M extends keyof P>(...args: Args<P, M>): void
  pop(): void
  popToTop(): void
}

export type NativeStackScreenProps<P extends ParamListBase, N extends keyof P = keyof P> = {
  navigation: NativeStackNavigationProp<P, N>
  route: RouteProp<P, N>
}

export declare function createNativeStackNavigator<P extends ParamListBase>(): {
  Navigator: (props: { initialRouteName?: keyof P; children: ReactNode }) => ReactElement | null
  Screen: <N extends keyof P>(props: {
    name: N
    component: (props: any) => ReactElement | null
  }) => ReactElement | null
}
`

const navigation: Record<string, string> = {
  'node_modules/@react-navigation/native/package.json':
    '{ "name": "@react-navigation/native", "types": "index.d.ts" }',
  'node_modules/@react-navigation/native/index.d.ts': navigationTypes,
  'node_modules/@react-navigation/native-stack/package.json':
    '{ "name": "@react-navigation/native-stack", "types": "index.d.ts" }',
  'node_modules/@react-navigation/native-stack/index.d.ts': stackTypes,
  'types.ts': `export type RootStackParamList = {
  Home: undefined
  Profile: { id: string }
  Settings: undefined
}
`,
  'App.tsx': `import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import Home from './screens/Home'
import Profile from './screens/Profile'
import Settings from './screens/Settings'
import type { RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home">
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Profile" component={Profile} />
        <Stack.Screen name="Settings" component={Settings} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
`,
  'screens/Home.tsx': `import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Button, Column, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { RootStackParamList } from '../types'

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>

export default function Home({ navigation }: Props) {
  return (
    <Screen>
      <Column>
        <Button onClick={() => navigation.navigate('Profile', { id: '7' })}>Open Ana</Button>
        <Button onClick={() => navigation.push('Settings')}>Settings</Button>
      </Column>
    </Screen>
  )
}
`,
  'screens/Profile.tsx': `import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Button, Column, Screen, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { RootStackParamList } from '../types'

export default function Profile() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const route = useRoute<RouteProp<RootStackParamList, 'Profile'>>()
  return (
    <Screen>
      <Column>
        <Text>{'Profile ' + route.params.id}</Text>
        <Button onClick={() => navigation.goBack()}>Back</Button>
        <Button onClick={() => navigation.popToTop()}>Home</Button>
      </Column>
    </Screen>
  )
}
`,
  'screens/Settings.tsx': `import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Button, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { RootStackParamList } from '../types'

export default function Settings({ navigation }: NativeStackScreenProps<RootStackParamList, 'Settings'>) {
  return (
    <Screen>
      <Button onClick={() => navigation.replace('Profile', { id: '8' })}>Ana</Button>
    </Screen>
  )
}
`,
}

describe('React Navigation', () => {
  it('shows a native stack, and goes from screen to screen with the params of each', () => {
    const result = build(project(navigation), 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const app = file(result, 'App.swift')
    expect(app).toContain('NavigationStack(path: Bindable(RouterStore.shared).path) {')
    expect(app).toContain('routeMatches(route: route, pattern: "/Profile/:id")')
    expect(app).toContain('routeParam(route: route, pattern: "/Profile/:id", name: "id")')
    const home = file(result, 'Home.swift')
    expect(home).toContain('routerPush("/Profile/7")')
    expect(home).toContain('routerPush("/Settings")')
    const profile = file(result, 'Profile.swift')
    expect(profile).toContain('routerBack()')
    expect(profile).toContain('RouterStore.shared.path = []')
    expect(profile).toContain('let id: String')
    expect(file(result, 'Settings.swift')).toContain('routerReplace("/Profile/8")')
    const compose = build(project(navigation), 'App.tsx', 'compose')
    expect(compose.diagnostics).toEqual([])
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(navigation)
    const result = build(dir, 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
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

  it('says what of the navigation it cannot take', () => {
    const result = build(
      project({
        ...navigation,
        'screens/Home.tsx': `import { useIsFocused, useNavigation } from '@react-navigation/native'
import { Button, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Home() {
  const navigation = useNavigation()
  const focused = useIsFocused()
  return (
    <Screen>
      <Button onClick={() => navigation.navigate('Profile', { id: '7' })}>Open Ana</Button>
    </Screen>
  )
}
`,
      }),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'A Navigation holds the Screen it starts with',
      'useIsFocused is not supported yet: a screen goes elsewhere with useNavigation, and reads its params with useRoute',
    ])
  })
})

describe('vue-router-ns', () => {
  const sample = (name: string) =>
    readFileSync(join(root, 'examples/routes/nativescript', name), 'utf8')
  const sources: Record<string, string> = Object.fromEntries(
    [
      'package.json',
      'nativescript.config.ts',
      'src/app.ts',
      'src/router.ts',
      'src/App.vue',
      'src/Explore.vue',
      'src/Saved.vue',
      'src/Place.vue',
      'src/MapPage.vue',
      'src/TripPage.vue',
      'src/Notes.vue',
      'src/SignIn.vue',
      'src/session.ts',
      'src/history.ts',
      'src/scroll.ts',
      'src/place-data.ts',
      'src/catalog.ts',
    ].map((name) => [name, sample(name)]),
  )
  // Exercise the same source as the installed example without requiring its npm install in Vitest.
  const directory = (changes: Record<string, string> = {}) =>
    project({
      ...sources,
      'node_modules/nativescript-vue/index.d.ts': "export * from 'vue'\n",
      'node_modules/@nativescript/core/index.d.ts':
        'export const Screen:{mainScreen:{widthDIPs:number}}; export const Dialogs:{alert(options:unknown):Promise<void>}; export interface View {}; export interface ScrollView {scrollableHeight:number;verticalOffset:number;scrollToVerticalOffset(y:number,animated:boolean):void};export interface EventData {object:unknown;eventName:string};export const ApplicationSettings: {getString(key:string,fallback:string):string;setString(key:string,value:string):void;remove(key:string):void}',
      'node_modules/vue-router-ns/index.d.ts': `export const RouterLink: unknown
export type SavedStacks = {version:2, savedAt:number, stacks:Record<string,string[]>}
type Entry={to:{path:string;params:Record<string,string>}}
type Loader<T>={load:(context:Entry)=>Promise<T>}
export function defineRouteLoader<T>(lookup:(context:Entry)=>Promise<T>, options?:{preload:{scope:()=>object, authorize:(context:Entry)=>boolean}}): Loader<T>
export function usePageState<T>(key:string,options:{save:()=>T;restore:(value:T)=>void}):void
export function useRouteData<T>(loader:Loader<T>):{data:import('vue').ComputedRef<T|undefined>; status:import('vue').ComputedRef<'pending'|'success'>}
export function useRouter(): Router
export function useRoute(): {params:Record<string,string>; path:string; fullPath:string; query:Record<string,string|null|string[]|undefined>}
export function createRouter(options:unknown): Router
export type NavigationIntent={version:1;source:string;destination:{route:string};target:{frame:string};delivery:{scope:string;id:string};options:{withParents:boolean}}
export function notificationIntent(data:unknown,options:unknown):NavigationIntent|{status:string}
export function useBackHistoryMenu(options:{title:string;cancelTitle:string;label:(item:{route:{path:string;params:Record<string,string>}})=>string}):{active:{value:boolean};show(view:unknown):void}
interface Router {
  afterEach(hook:(to:{path:string;fullPath:string}, from:{path:string;fullPath:string})=>void):void
  beforeEach(hook:(to:any)=>unknown):void
  history:{value?:{entries:unknown[]}}
  openIntent(input:unknown):Promise<{status:string;failure?:unknown}>
  suspendIntent(input:unknown,options:unknown):{status:string;resume:()=>Promise<{status:string;failure?:unknown}>;cancel():void}
  diagnostics?: {checkpoint():void;recording():{records:unknown[];retainedBytes:number;droppedRecords:number}|undefined}
  pushForResult<T=unknown>(value:string,options?:unknown):Promise<T|undefined>
  preload(value:string):unknown
  preloadData(value:string,loader:unknown):unknown
  push(value: unknown, options?:unknown): Promise<void>
  replace(value:unknown): Promise<void>
  back(options?:unknown): Promise<void>
  backToRoot(options?:unknown): Promise<void>
}`,
      ...changes,
    })
  const entry = 'src/app.ts'
  const changed = (file: string, before: string, after: string) => {
    const source = sample(file)
    expect(source).toContain(before)
    return { [file]: source.replace(before, after) }
  }

  it('carries the page scroll threshold through integer narrowing and into both native hosts', () => {
    const dir = directory({
      'src/Place.vue': sample('src/Place.vue')
        .replace(
          '</script>',
          `import {Screen} from '@nativescript/core'
const upper=ref(0)
const lower=ref(0)
const photo=ref(Math.round(Screen.mainScreen.widthDIPs*0.8))
const style=ref('light')
function measure({object}: EventData){
  const page=object as Page
  const insets=page.ios?.view.safeAreaInsets
  upper.value=insets?.top??0
  lower.value=insets?.bottom??0
  const width=page.getActualSize().width
  if(width>0) photo.value=Math.round(width*0.8)
}
function track({object}:EventData){
  position.moved({object,eventName:'scroll'})
  style.value=(object as ScrollView).verticalOffset<photo.value-18-upper.value?'light':'dark'
}
</script>`,
        )
        .replace(
          '<Page class=',
          '<Page :statusBarStyle="style" @loaded="measure" @layoutChanged="measure" class=',
        )
        .replace('@scroll="position.moved"', '@scroll="track"'),
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const place = file(result, swift ? 'Place.swift' : 'Place.kt')
      expect(place).toContain(swift ? 'statusBoundary: Double(' : 'statusBoundary = ')
      expect(place).toContain(swift ? 'Double(upper)' : '18.0')
      expect(file(result, swift ? 'MvPageScroll.swift' : 'StatusBar.kt')).toContain(
        swift ? 'MvScrollStatus' : 'isAppearanceLightStatusBars',
      )
    }
  })

  it('pairs a zoom image with its destination without requiring a menu or preload', () => {
    const dir = directory({
      'src/Explore.vue': `<script setup lang="ts">
import { RouterLink } from 'vue-router-ns'
</script><template><Page><StackLayout>
<RouterLink to="/saved/Kyoto" zoom><GridLayout height="130">
<Image src="https://example.org/photo.jpg" alt="Temple" sharedTransitionTag="temple"/>
</GridLayout></RouterLink>
</StackLayout></Page></template>`,
      ...changed(
        'src/Place.vue',
        '<Label :text="route.path" />',
        '<Image src="https://example.org/photo.jpg" alt="Temple" sharedTransitionTag="temple" />',
      ),
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const origin = file(result, swift ? 'Explore.swift' : 'Explore.kt')
      expect(origin).toContain(
        swift
          ? 'MvZoomSource(route: "/saved/Kyoto", tag: "temple")'
          : 'mvSharedImage("temple", "/saved/Kyoto")',
      )
      expect(file(result, swift ? 'MvZoom.swift' : 'Zoom.kt')).toContain(
        swift ? 'navigationTransition(.zoom(' : 'sharedElementWithCallerManagedVisibility(',
      )
      if (!swift) expect(file(result, 'Place.kt')).toContain('mvSharedImage("temple", null)')
    }
  })

  it('resets omitted modal props and handles typed replies with different local names', () => {
    const dir = directory({
      'src/Explore.vue': `<script setup lang="ts">
import {ref} from 'nativescript-vue'
import {useRouter} from 'vue-router-ns'
const router=useRouter()
const label=ref('pick')
async function choose(){
  const answer=await router.pushForResult<string>('/notes',{props:{name:label.value}})
  if(typeof answer==='string')label.value=answer
}
</script><template><Page><Button :text="label" @tap="choose" /></Page></template>`,
      'src/Notes.vue': `<script setup lang="ts">
import {ref} from 'nativescript-vue'
import {useRouter} from 'vue-router-ns'
const props=withDefaults(defineProps<{name?:string;active?:boolean}>(),{name:'',active:false})
const localName=ref(props.name)
const enabled=ref(props.active)
const router=useRouter()
</script><template><Page><Button :isEnabled="enabled" :text="localName" @tap="router.back({result:localName})" /></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const caller = file(result, target === 'swiftui' ? 'Explore.swift' : 'Explore.kt')
      expect(caller).toContain('mvNotesIn_active = false')
      expect(caller).toContain('routeWaitString(')
    }
  })

  it('keeps modal inputs out of URLs, including props shadowed by local refs', () => {
    const dir = directory({
      'src/Explore.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
import { useRouter } from 'vue-router-ns'
const router=useRouter()
const seats=ref(1)
async function choose(){
  const answer=await router.pushForResult<number>('/notes',{
    props:{count:seats.value,maximum:6},
    modal:{ios:{detents:['medium','large'],grabber:true},android:{sheet:{state:'expanded',skipCollapsed:true}}}
  })
  if(typeof answer==='number') seats.value=answer
}
</script>
<template><Page><Button :text="String(seats)" @tap="choose" /></Page></template>`,
      'src/Notes.vue': `<script setup lang="ts">
import { computed, ref } from 'nativescript-vue'
import { useRouter } from 'vue-router-ns'
const props=withDefaults(defineProps<{count?:number;maximum?:number}>(),{count:1,maximum:4})
const maximum=computed(()=>Math.max(1,props.maximum))
const count=ref(Math.min(maximum.value,props.count))
const router=useRouter()
</script>
<template><Page><Button :text="String(count)" @tap="router.back({result:count})" /></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const ext = swift ? '.swift' : '.kt'
      const caller = file(result, 'Explore' + ext)
      expect(caller).toContain('mvNotesIn_count =')
      expect(caller).toContain('routeWaitDouble(')
      expect(caller).not.toContain('/notes?')
      expect(file(result, 'Notes' + ext)).toContain('mvNotesIn_maximum')
      expect(file(result, 'App' + ext)).toContain(swift ? 'medium: true' : '"/notes" to "sheet"')
    }
  })

  it('associates each flat reply with its own waiter and consumes it once', () => {
    const dir = directory({
      'src/filter.ts': `import {ref} from 'nativescript-vue'
export interface Filter { text:string; active:boolean }
export const filters=ref<Filter>({text:'',active:false})`,
      'src/Explore.vue': `<script setup lang="ts">
import {useRouter} from 'vue-router-ns'
import {filters,type Filter} from './filter'
const router=useRouter()
async function edit(){
 const answer=await router.pushForResult<Filter>('/notes',{props:{...filters.value}})
 if(answer){filters.value=answer}
}
</script><template><Page><Button text="Edit" @tap="edit"/></Page></template>`,
      'src/Notes.vue': `<script setup lang="ts">
import {ref} from 'nativescript-vue'
import {useRouter} from 'vue-router-ns'
const router=useRouter()
const props=withDefaults(defineProps<{text?:string;active?:boolean}>(),{text:'',active:false})
const note=ref(props.text)
const active=ref(props.active)
function save(){router.back({result:{text:note.value,active:active.value}})}
</script><template><Page><Button text="Done" @tap="save"/></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const ext = target === 'swiftui' ? '.swift' : '.kt'
      const caller = file(result, 'Explore' + ext)
      expect(caller).toContain('mvNotesReplies.filter')
      expect(caller).toContain('mvNotesToken')
      expect(caller).not.toContain('/notes?')
      expect(file(result, 'Notes' + ext)).toContain('routeReplyString(')
    }
  })

  it('keeps independent inputs for nested instances of the same modal with a result', () => {
    const dir = directory({
      'src/Notes.vue': `<script setup lang="ts">
import {ref,computed} from 'nativescript-vue'
import {useRouter} from 'vue-router-ns'
const router=useRouter()
const props=withDefaults(defineProps<{text?:string}>(),{text:'outer'})
const label=computed(()=>props.text)
const note=ref(label.value)
async function nest(){
 const answer=await router.pushForResult<string>('/notes',{props:{text:note.value}})
 if(typeof answer==='string')note.value=answer
}
</script><template><Page actionBarHidden="true"><StackLayout>
<Button :text="label" @tap="nest" /><Button text="Done" @tap="router.back({result:note})"/>
<Button text="Close" @tap="router.back()"/>
</StackLayout></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const ext = target === 'swiftui' ? '.swift' : '.kt'
      const host = file(result, 'App' + ext)
      expect(host).toContain('mvNotesIn_text.read("explore", __mvDepth)')
      expect(host).toContain('mvNotesIn_text.read("saved", __mvDepth)')
      const store = file(result, 'RouterStore' + ext)
      expect(store).toContain('mvNotesIn_text.update("explore"')
      const form = file(result, 'Notes' + ext)
      expect(form).toContain('"pushForResult"')
      expect(form).not.toContain('MvAction("Back"')
      expect(form).not.toContain('/notes?')
    }
  })

  it('projects committed locations to imported refs and mounts page hooks', () => {
    const dir = directory({
      'src/trace.ts': `import {ref} from 'nativescript-vue'
export const last=ref('')
export const prior=ref('')`,
      'src/router.ts':
        `import {last,prior} from './trace'
` +
        sample('src/router.ts') +
        `
router.afterEach((to, from)=>{last.value=to.path; prior.value=from.fullPath})`,
      'src/Notes.vue': `<script setup lang="ts">
import {ref} from 'nativescript-vue'
const visible=ref(false)
function arrive(){visible.value=true}
function leave(){visible.value=false}
</script><template><Page @navigatedTo="arrive" @navigatedFrom="leave"><Label :text="visible?'Shown':'Hidden'"/></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const ext = swift ? '.swift' : '.kt'
      const store = file(result, 'RouterStore' + ext)
      expect(store).toContain('last = routePath(')
      expect(store).toContain(swift ? 'prior = (oldValue.last' : 'prior = previous.lastOrNull')
      const form = file(result, 'Notes' + ext)
      expect(form).toContain(swift ? '.onAppear' : 'DisposableEffect')
      expect(form).toContain(swift ? 'func arrive()' : 'fun arrive()')
      expect(form).toContain(swift ? 'func leave()' : 'fun leave()')
    }
  })

  it('applies a named guard with reversed conditions and a per-route refusal', () => {
    const main = sample('src/router.ts').split('router.beforeEach')[0]!
    const global =
      main +
      `async function check(to:any){
      if(signedIn.value===false && to.meta.requiresSession) return false
      return true
    }
    router.beforeEach(check)`
    const local = main
      .replace('requiresSession: true, ', '')
      .replace(
        "path: '/trips/:id',",
        "path: '/trips/:id', beforeEnter: () => { if(!signedIn.value)return false },",
      )
    for (const source of [global, local]) {
      const dir = directory({ 'src/router.ts': source })
      for (const target of ['swiftui', 'compose'] as const) {
        const result = build(dir, entry, target)
        expect(result.diagnostics).toEqual([])
        const code = result.files.map((f) => f.contents).join('\n')
        expect(code).toContain(
          target === 'swiftui'
            ? 'allowed: SessionStore.shared.signedIn, redirect: ""'
            : 'SessionStore.signedIn, "", ""',
        )
      }
    }
  })

  it('rejects unsupported side effects and guards instead of omitting them', () => {
    for (const extra of [
      'router.afterEach((to)=>{ console.log(to.path) })',
      'router.beforeEach((to)=>{if(!signedIn.value)return false})',
    ]) {
      const result = build(
        directory({ 'src/router.ts': sample('src/router.ts') + '\n' + extra }),
        entry,
        'swiftui',
      )
      expect(result.diagnostics.map((d) => d.message).join(' ')).toContain(extra.split('(')[0])
    }
  })

  it('avoids a name collision between a route component and a shared model', () => {
    const dir = directory({
      'src/catalog.ts': sample('src/catalog.ts').replaceAll('Destination', 'Saved'),
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const ext = target === 'swiftui' ? 'swift' : 'kt'
      expect(file(result, 'SavedPage.' + ext)).toContain('Saved places')
      expect(file(result, 'App.' + ext)).toContain('SavedPage(')
    }
  })

  const historyPage = `<script setup lang="ts">
import { computed } from 'nativescript-vue'
import type { EventData, View } from '@nativescript/core'
import {useBackHistoryMenu, useRouter} from 'vue-router-ns'
import {destinations} from './catalog'
const router=useRouter()
const back=computed(()=>(router.history.value?.entries.length??0)>1)
const menu=useBackHistoryMenu({title:'Previous',cancelTitle:'Stay here',label:({route})=>{
  if(route.path.endsWith('/edit'))return 'Editing'
  if(route.path==='/saved')return 'Saved places'
  return destinations.find(d=>d.id===route.params.id)?.landmark??'Destination'
}})
function show(e:EventData){menu.show(e.object as View)}
</script>
<template><Page><GridLayout columns="44, *, 44">
<Button v-if="back" text="Back" @tap="!menu.active.value && router.back()" @longPress="show"/>
<Label col="1" text="Saved"/>
<Button col="2" v-if="back" text="More" @tap="show"/>
</GridLayout></Page></template>`
  it('keeps both grid tracks and selects a previous entry in the active frame', () => {
    const dir = directory({ 'src/Saved.vue': historyPage })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const ext = target === 'swiftui' ? 'swift' : 'kt'
      const button = file(result, 'Saved.' + ext)
      expect(button.match(/MvHistoryButton\(/g)).toHaveLength(2)
      expect(button).toContain('Belém Tower')
      expect(button).toContain('mvCanGoBack')
      expect(button).not.toContain('MvAction("Back"')
      expect(file(result, 'RouterStore.' + ext)).toContain('mvStack')
      expect(file(result, ext === 'kt' ? 'HistoryButton.kt' : 'MvHistoryButton.swift')).toContain(
        ext === 'kt' ? 'combinedClickable' : 'contextMenu',
      )
    }
  })
  it('refuses extra label side effects rather than dropping them', () => {
    const result = build(
      directory({
        'src/Saved.vue': historyPage.replace(
          'return destinations',
          'console.log(route.path); return destinations',
        ),
      }),
      entry,
      'compose',
    )
    expect(result.diagnostics.some((d) => d.code === 'unsupported-declaration')).toBe(true)
    expect(result.files).toHaveLength(0)
  })

  const delivery = `import {ref} from 'nativescript-vue'
import {Dialogs} from '@nativescript/core'
import {notificationIntent,type NavigationIntent} from 'vue-router-ns'
import {router} from './router'
import {signedIn,selected,scope,read} from './session'
export const busy = ref(false)
let serial = 0
export async function visit(to:string,source='app'){
  if(busy.value)return
  busy.value=true
  try{
    const frame=to.startsWith('/saved')?'saved':'explore'
    const request:NavigationIntent={version:1,source,destination:{route:to},target:{frame},
      delivery:{scope:'routes',id:\`\${Date.now()}-\${++serial}\`},options:{withParents:true}}
    const input=source==='notification'?notificationIntent({version:1,destination:request.destination},
      {target:request.target,delivery:request.delivery,options:request.options}):request
    if('status' in input)throw new Error('Invalid')
    let outcome
    if(!signedIn.value){
      const job=router.suspendIntent(input,{scope:scope,authorize:()=>signedIn.value,maxAge:12_345})
      if(job.status!=='suspended')throw new Error('Unavailable')
      try {
        const ok=await router.pushForResult<boolean>('/login',{frame:selected.value,
          props:{reason:to.startsWith('/saved')?'Open bookmark':'Explore'}})
        if(!ok||!signedIn.value)return
        outcome=await job.resume()
      }finally{job.cancel()}
    }else outcome=await router.openIntent(input)
    if(outcome.status==='ignored')throw new Error('Expired')
    if(!outcome.failure&&source==='notification')read.value=true
  }catch(err){
    await Dialogs.alert({title:'Navigation',message:err instanceof Error?err.message:'Retry',okButtonText:'OK'})
  }finally{busy.value=false}
}`
  const withIntent = (source: string) =>
    directory({
      'src/deliver.ts': source,
      'src/session.ts':
        sample('src/session.ts') +
        `
export const selected=ref('explore')
export const read=ref(false)
let identity:object={}
export const scope=()=>identity`,
      ...changed(
        'src/App.vue',
        "const tab = ref('explore')",
        "import {selected as tab} from './session'",
      ),
      'src/Saved.vue': `<script setup lang="ts">
import {visit,busy} from './deliver'
</script><template><Page><Button text="Visit" :isEnabled="!busy" @tap="visit('/saved/Lima')"/></Page></template>`,
      'src/SignIn.vue': `<script setup lang="ts">
withDefaults(defineProps<{reason?:string}>(),{reason:'Sign in'})
</script><template><Page><Label :text="reason"/></Page></template>`,
    })
  it('keeps the session scope and expiry of a suspended delivery', () => {
    const dir = withIntent(delivery)
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const ext = target === 'swiftui' ? 'swift' : 'kt'
      const store = file(result, 'RouterStore.' + ext)
      expect(store).toContain('routeWaitBoolean')
      expect(store).toContain('12345')
      expect(store).toContain(ext === 'kt' ? 'identity !==' : 'identity ===')
      expect(store).toContain('Open bookmark')
      expect(file(result, 'App.' + ext)).toContain('mvIntentReason')
      expect(file(result, 'Saved.' + ext)).toContain('"/saved/Lima", "app"')
    }
  })
  it('refuses a delivery with a different authorizer', () => {
    const result = build(
      withIntent(delivery.replace('authorize:()=>signedIn.value', 'authorize:()=>true')),
      entry,
      'compose',
    )
    expect(result.diagnostics.length).toBeGreaterThan(0)
    expect(result.files).toHaveLength(0)
  })
  it('builds a distinct native stack per named frame and sends page actions to the selected one', () => {
    const dir = directory()
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const ext = swift ? 'swift' : 'kt'
      const app = file(result, 'App.' + ext)
      const store = file(result, 'RouterStore.' + ext)
      expect(store).toContain('"/saved"')
      expect(store).toContain('selectedTab')
      expect(app).toContain('path2')
      expect(app).toContain('backToRoot')
      expect(app).toContain('mvTabBadge(')
      expect(app).toContain(swift ? 'magnifyingglass' : 'ic_menu_search')
      expect(app).toContain(swift ? 'MvRouteHost(stack: Binding(' : 'MvRouteHost(RouterStore.path,')
      expect(app).toContain('routeQuery(')
      expect(app).toContain('routeCheckpoint()')
      expect(store).toContain('MvRouteDiagnostics(')
      expect(store).toContain('MvSavedStacks(')
      expect(file(result, 'TripPage.' + ext)).toContain('routeWaitBoolean(')
      expect(file(result, 'Notes.' + ext)).toContain('routeReplyBoolean(')
      expect(app).toContain('routeLink(')
      expect(app).toContain('"mavisroutes"')
      expect(file(result, 'Explore.' + ext)).toContain('routePreloadData(')
      const place = file(result, 'Place.' + ext)
      expect(place).toContain('routeFind(')
      expect(place).toContain(
        swift
          ? 'MvPageScroll(entry: mvRouteEntry, key: "position")'
          : 'history.readOffset(mvRouteEntry, "position")',
      )
      expect(place).toContain(swift ? '.scrollIndicators(.hidden)' : 'indicators = false')
      expect(place).toContain(swift ? 'mvLimitedText($draft, 500)' : 'mvLimitedText(500,')
      expect(store).toContain('131072')
      expect(app).toContain(
        swift ? '.onChange(of: RouterStore.shared.selectedTab)' : 'LaunchedEffect(__mvWatch0_0)',
      )
      expect(file(result, 'Explore.' + ext)).toContain(
        swift ? 'allowed: SessionStore.shared.signedIn' : 'SessionStore.signedIn, "/login", "next"',
      )
      expect(file(result, 'SignIn.' + ext)).toContain('mvRouteQuery_next')
      expect(file(result, swift ? 'MvRouteHost.swift' : 'RouteHost.kt')).toContain(
        swift ? '.sheet(isPresented:' : 'skipPartiallyExpanded = true',
      )
      expect(app).toContain('routePath(')
      expect(app).toContain('routeParam(')
      expect(app).toContain('"/saved/:id/map"')
      expect(file(result, 'Place.' + ext)).toContain('selectedTab = "explore"')
      expect(file(result, 'Saved.' + ext)).toContain('routerPush("/saved/Lisbon")')
      expect(file(result, 'Explore.' + ext)).toContain(
        swift ? 'clearHistory: true' : '"/saved/:id"), true,',
      )
    }
  })
  it.skipIf(!hasSwift)(
    'type-checks the native tab host against the iOS SDK',
    { timeout: 60000 },
    () => {
      const dir = directory()
      const result = build(dir, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const paths = result.files
        .filter((f) => f.path.endsWith('.swift') && f.path.includes('/Sources/'))
        .map((f) => {
          const path = join(dir, f.path)
          mkdirSync(dirname(path), { recursive: true })
          writeFileSync(path, f.contents)
          return path
        })
      const checked = typecheck(paths)
      expect(checked.status, checked.stderr).toBe(0)
    },
  )
  it.skipIf(!hasSwift)(
    'preserves escaped segments in parent paths and decodes params once',
    { timeout: 30000 },
    () => {
      const dir = directory()
      const result = build(dir, entry, 'swiftui')
      expect(result.diagnostics).toEqual([])
      const main = join(dir, 'main.swift')
      writeFileSync(
        main,
        file(result, 'MvRouter.swift') +
          '\n' +
          file(result, 'MvRouteResults.swift') +
          '\n' +
          file(result, 'MvSavedStacks.swift') +
          '\n' +
          file(result, 'SessionStore.swift') +
          '\n@MainActor final class SettingsStore { static let shared = SettingsStore(); var routesHistory: String? }\n' +
          file(result, 'MvRouteDiagnostics.swift') +
          '\n' +
          file(result, 'RouterStore.swift') +
          `
let raw = "/trips/A%2FB+C/plan?day=1+2&x=#top"
let gated = routeNavigate(stack:["/", "/saved"],target:raw,action:"replace",patterns:["/login","/trips/:id","/trips/:id/plan"],parents:["","","/trips/:id"],clearHistory:true,modals:["/login"],restricted:["/trips/:id","/trips/:id/plan"],allowed:false,redirect:"/login",query:"next")
precondition(gated.dropLast() == ["/","/saved"])
precondition(routePrune(stack: ["/", "/saved", raw, "/notes"], patterns:["/", "/saved", "/trips/:id/plan", "/notes"],restricted:["/trips/:id/plan"],initial:"/") == ["/","/saved"])
precondition(routePrune(stack:[raw],patterns:["/trips/:id/plan"],restricted:["/trips/:id/plan"],initial:"/saved")==["/saved"])
precondition(routeQuery(route:gated.last!, name:"next") == raw)
precondition(routeQuery(route:"/?v=a&v=b", name:"v") == nil)
precondition(routeQuery(route:"/?v=%C3%A9+a%2B#end",name:"v") == "é a+")
MainActor.assumeIsolated {
    let store = RouterStore.shared
    store.path = gated
    routeCheckpoint()
    precondition(routeMetric(metric:"records") == 4)
    let data = store.diagnostics.records.map { String(decoding:$0, as: UTF8.self) }.joined()
    precondition(data.contains("manual") && !data.contains("day=") && !data.contains("next="))
    let json = try! JSONSerialization.jsonObject(with:Data(routeSnapshot().utf8)) as! [String:Any]
    let rows = json["records"] as! [[String:Any]]
    precondition(json["version"] as? Int == 2 && json["clock"] as? String == "monotonic")
    let event = rows[1]["event"] as! [String:Any]
    precondition(event["status"] as? String == "event" && event["id"] as? Int == rows[2]["eventId"] as? Int)
    precondition(rows[2]["observations"] != nil && rows[2]["snapshot"] != nil)
    let buffer = MvRouteDiagnostics(patterns:["/trip/:id"],maxEvents:1,maxRecords:2,maxBytes:1024)
    for _ in 0..<3 { buffer.event("main","/trip/private") }
    buffer.capture("manual",[("main",Array(repeating:"/trip/private",count:200),true)])
    precondition(buffer.events == ["/trip/:id"])
    precondition(buffer.records.count==2 && buffer.droppedRecords==2)
    precondition(buffer.retainedBytes == buffer.records.reduce(3) { $0 + $1.count })
    precondition(String(decoding:buffer.records.last!,as:UTF8.self).contains("oversized"))
}
precondition(routeMatches(route: "/SAVED/Berlin", pattern: "/saved/:id"))
let target = "/saved/A%2FB+C/map?x=1#top"
let patterns = ["/saved", "/saved/:id", "/saved/:id/map"]
precondition(routeLink(url:"ROUTES://saved/A%2FB+C/map?x=1#top",scheme:"routes",patterns:patterns) == target)
for bad in ["bad://saved", "routes://x@saved", "routes://saved/%C0", "routes://saved/%ff", "routes://saved/%", "routes://saved/a b", "routes://absent"] {
    precondition(routeLink(url:bad,scheme:"routes",patterns:patterns) == "")
}
let history = MvSavedStacks(patterns: ["/", "/saved", "/login", "/trips/:id/plan"], modals: ["/login"], restricted: ["/trips/:id/plan"], maxAge: 100)
let saved = history.save(["main":["/",raw,"/login?next=private"],"saved":["/saved"]], now:100)
precondition(saved?.contains("private") == false)
precondition(history.load(saved,allowed:false,now:200) == ["main":["/"],"saved":["/saved"]])
precondition(history.load(saved,allowed:true,now:200)["main"] == ["/",raw])
precondition(history.load(saved,allowed:true,now:201).isEmpty)
precondition(history.load("invalid",allowed:true,now:200).isEmpty)
let page = MvSavedStacks.key("main",0,"/")
history.write(page,"note","body","draft")
history.writeOffset(page,"position",124.5)
history.writeOffset(page,"position",-1)
history.writeOffset(page,"position",Double.infinity)
let snapshot = history.save(["main":["/"]],now:100)
_ = history.load(snapshot,allowed:true,now:101)
precondition(history.read(page,"note","body",3)=="dra")
precondition(history.readOffset(page,"position")==124.5)
precondition(history.readOffset(page,"note")==nil)
_ = history.save(["main":["/saved"]],now:102)
precondition(history.read(page,"note","body",3)==nil)
precondition(history.readOffset(page,"position")==nil)
let indices = MvRouteIndices()
indices.put(["a"], 0, capacity:1, ttl:100, now:1)
indices.put(["b"], 1, capacity:1, ttl:100, now:1)
precondition(indices.get(["a"],now:1)==nil && indices.get(["b"],now:1)==1 && indices.get(["b"],now:2)==nil)
let form = MvRouteInputs<String>("/notes","default")
var value="outer"
form.update("main",["/"],["/","/notes"],&value)
precondition(value=="default")
value="inner"
form.update("main",["/","/notes"],["/","/notes","/notes"],&value)
value="other"
form.update("second",["/"],["/","/notes"],&value)
precondition(form.read("main",1)=="outer" && form.read("main",2)=="inner" && form.read("second",1)=="other")
form.update("main",["/","/notes","/notes"],["/","/notes"],&value)
precondition(form.read("main",1)=="outer" && form.read("main",2)=="default")
func openNote(_ action:String) -> [String] {
    routeNavigate(stack:["/","/notes"], target:"/notes", action:action, patterns:["/notes"],parents:[],clearHistory:false,modals:["/notes"],restricted:[],allowed:true,redirect:"",query:"")
}
precondition(openNote("push").count==2 && openNote("pushForResult").count==3)
let started=DispatchSemaphore(value:0)
let finish=DispatchSemaphore(value:0)
let ended=DispatchSemaphore(value:0)
for key in ["first","first","second"] {
    indices.prepare([key],capacity:3,ttl:10000,concurrency:2) {
        started.signal()
        _ = finish.wait(timeout:.now()+4)
        ended.signal()
        return 42
    }
}
for _ in 0..<2 { precondition(started.wait(timeout:.now()+2) == .success) }
indices.clear()
for _ in 0..<2 { finish.signal() }
for _ in 0..<2 { precondition(ended.wait(timeout:.now()+2) == .success) }
indices.prepare(["fresh"],capacity:1,ttl:10000,concurrency:1) { 7 }
for _ in 0..<200 where indices.get(["fresh"])==nil { Thread.sleep(forTimeInterval:0.005) }
precondition(indices.get(["fresh"])==7 && indices.get(["first"])==nil && indices.get(["second"])==nil)
let parents = ["", "/saved", "/saved/:id"]
let stack = routeStack(stack: ["/saved"], target: target, action: "push", patterns: patterns, parents: parents, clearHistory: false)
precondition(stack == ["/saved", "/saved/A%2FB+C", target])
precondition(routeParam(route: target, pattern: patterns[2], name: "id") == "A/B+C")
precondition(routeStack(stack: stack, target: target, action: "push", patterns: patterns, parents: [], clearHistory: false) == stack)
precondition(routeStack(stack: stack, target: "/bad", action: "replace", patterns: patterns, parents: [], clearHistory: true) == stack)
`,
      )
      const ran = spawnSync('xcrun', ['swift', main], { encoding: 'utf8' })
      expect(ran.status, ran.stderr).toBe(0)
    },
  )
  it('checks a restored selection against the string keys in a static catalog', () => {
    const dir = directory({
      'src/Explore.vue': `<script setup lang="ts">
import { ref } from 'nativescript-vue'
import { usePageState } from 'vue-router-ns'
import { destinations } from './catalog'
const city = ref('Lisbon')
usePageState('city', {
  save: () => ({ selection: city.value }),
  restore(value) {
    if (destinations.some((row) => row.id === value.selection)) city.value = value.selection
  }
})
</script>
<template><Page><Label :text="city" /></Page></template>`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const built = build(dir, entry, target)
      expect(built.diagnostics).toEqual([])
      expect(file(built, target === 'swiftui' ? 'Explore.swift' : 'Explore.kt')).toContain(
        '"Lisbon", "Lima", "Kyoto"',
      )
    }
  })
  it('keeps a plain frame free of modal and diagnostic support', () => {
    const dir = directory({
      'src/App.vue': '<template><RouterView /></template>',
      'src/router.ts': `import { createRouter } from 'vue-router-ns'
import Saved from './Saved.vue'
export const router = createRouter({routes:[{path:'/',component:Saved}]})`,
    })
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, entry, target)
      expect(result.diagnostics).toEqual([])
      expect(result.files.some((f) => /RouteHost|RouteDiagnostics/.test(f.path))).toBe(false)
      expect(file(result, target === 'swiftui' ? 'App.swift' : 'App.kt')).toContain(
        target === 'swiftui'
          ? 'NavigationStack(path: Binding('
          : 'MvNavigation(RouterStore.path.drop(1)',
      )
    }
  })
  it('reports a broken destination once without blaming the tabs', () => {
    const dir = directory({
      'src/TripPage.vue': '<template><Page><MissingWidget /></Page></template>',
    })
    const result = build(dir, entry, 'compose')
    expect(result.diagnostics.length).toBeGreaterThan(0)
    expect(result.diagnostics.every((d) => d.span.file.endsWith('TripPage.vue'))).toBe(true)
  })
  it('uses the actual initial path for a standalone view and accepts an aliased router factory', () => {
    const dir = directory({
      'src/App.vue': '<template><RouterView name="saved" initial="/saved/Paris" /></template>',
      'src/router.ts': sample('src/router.ts')
        .replace('{ createRouter }', '{ createRouter as make }')
        .replace('createRouter({', 'make({')
        .replace("? tab : 'explore'", "? tab : 'saved'"),
      'src/Place.vue': `<script setup lang="ts">
import { router } from './router'
</script>
<template><Page><Button text="Back" @tap="router.back()" /></Page></template>`,
    })
    const result = build(dir, entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'RouterStore.swift')).toContain('["/saved/Paris"]')
    expect(file(result, 'Place.swift')).toContain('routerBack()')
  })
  it('shares a store-backed selection and honors the tab order when the model is absent', () => {
    const store = directory({
      'src/current.ts':
        "import { ref } from 'nativescript-vue'\nexport const selected = ref('saved')",
      'src/App.vue': sample('src/App.vue').replace(
        "const tab = ref('explore')",
        "import { selected as tab } from './current'",
      ),
    })
    const result = build(store, entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Place.swift')).toContain('CurrentStore.shared.selected')
    const local = build(
      directory(changed('src/App.vue', 'v-model:selected="tab"', '')),
      entry,
      'compose',
    )
    expect(local.diagnostics).toEqual([])
    expect(file(local, 'RouterStore.kt')).toContain('"explore"')
  })
  it.each([
    ['src/App.vue', 'initial="/saved"', 'initial="/unknown"', 'No route matches'],
    ['src/App.vue', 'name="saved" initial', 'name="explore" initial', 'unique nonempty name'],
    ['src/Place.vue', "frame: 'explore'", "frame: 'missing'", 'No RouterView is named missing'],
    ['src/router.ts', "path: ':id'", "path: ':id?'", 'Unsupported route pattern'],
    ['src/router.ts', 'routes: [', 'restore: true, routes: [', 'restore'],
    ['src/App.vue', 'initial="/saved"', 'initial="/login"', 'public, non-modal'],
    ['src/App.vue', 'initial="/saved"', 'initial="/trips/88/plan"', 'public, non-modal'],
    ['src/Place.vue', '@loaded="position.measure"', '', 'page scroll helper'],
    [
      'src/Place.vue',
      '@scroll="position.moved"',
      '@scroll="position.measure"',
      'page scroll helper',
    ],
    ['src/Place.vue', 'maxLength="500"', 'maxLength="0"', 'positive integer'],
    [
      'src/Place.vue',
      'scrollBarIndicatorVisible="false"',
      'scrollBarIndicatorVisible="maybe"',
      'true or false',
    ],
    ['src/scroll.ts', 'top = y', 'console.log(y)\n    top = y', 'useTravelScroll'],
    ['src/Place.vue', 'slice(0, 500)', 'slice(1, 500)', 'usePageState'],
    [
      'src/Place.vue',
      "typeof value.text === 'string'",
      "typeof value.text !== 'number'",
      'usePageState',
    ],
    [
      'src/TripPage.vue',
      "pushForResult<boolean>('/notes')",
      "pushForResult<boolean>('/notes',{ props: {} })",
      'pushForResult',
    ],
    ['src/router.ts', 'maxEvents: 50', 'maxEvents: 0', 'diagnostics'],
    ['src/router.ts', "schemes: ['mavisroutes']", "schemes: ['https']", 'links'],
    ['src/router.ts', "['saved'].includes", "['ghost'].includes", 'No RouterView is named ghost'],
    ['src/router.ts', 'maxEntries: 8', 'maxEntries: 0', 'preload'],
    [
      'src/router.ts',
      'preloadData: { concurrency: 2',
      'preloadData: { concurrency: 0',
      'preloadData',
    ],
    ['src/history.ts', 'navigation?.version !== 2', 'navigation?.version !== 1', 'restore'],
    ['src/history.ts', 'remove(key)', "remove('other')", 'restore'],
    [
      'src/place-data.ts',
      'return destinations.find',
      'console.log(to)\n    return destinations.find',
      'meta.loaders',
    ],
    ['src/place-data.ts', "startsWith('/saved/')", "endsWith('/saved/')", 'meta.loaders'],
    ['src/router.ts', '128 * 1024', '512', 'diagnostics'],
    ['src/router.ts', 'maxRecords: 100', 'maxRecords: config', 'diagnostics'],
    ['src/router.ts', 'skipCollapsed: true', 'skipCollapsed: false', 'modal'],
    ['src/router.ts', "path: '/login', query:", "path: '/missing', query:", 'public path'],
    ['src/router.ts', 'to.fullPath', 'to.path', 'beforeEach'],
    ['src/router.ts', '!signedIn.value', '!signedIn.value && restricted', 'beforeEach'],
    ['src/router.ts', '!signedIn.value', '!missing.value', 'boolean ref'],
    ['src/router.ts', "path: '/saved'", "path: '/saved', modal: true", 'modal'],
  ])('refuses %s with %s changed to %s', (name, before, after, message) => {
    const result = build(directory(changed(name, before, after)), entry, 'swiftui')
    expect(result.files).toEqual([])
    expect(result.diagnostics.map((d) => d.message).join(' ')).toContain(message)
  })
  it('uses the prefix and inherited visibility of a group without adding a phantom page', () => {
    const dir = directory({
      'src/router.ts': sample('src/router.ts')
        .replace("meta: { tabBarVisibility: 'hidden' }", "meta: { tabBarVisibility: 'visible' }")
        .replace('component: Saved,', "meta: { tabBarVisibility: 'hidden' },"),
      'src/App.vue': sample('src/App.vue').replace('initial="/saved"', 'initial="/SAVED/Berlin"'),
    })
    const result = build(dir, entry, 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'RouterStore.kt')).toContain('"/SAVED/Berlin"')
    expect(file(result, 'App.kt')).toContain('"/saved/:id" to true')
    expect(file(result, 'App.kt')).toContain('"/saved/:id/map" to false')
    expect(file(result, 'Explore.kt')).not.toContain('"/saved"')
  })

  it.each([
    'router.beforeEach(() => false)',
    'const remove = router.beforeEach(() => false)',
    'if (enabled) router.beforeEach(() => false)',
  ])('never drops a router guard in %s', (guard) => {
    const result = build(
      directory({ 'src/router.ts': sample('src/router.ts') + '\n' + guard }),
      entry,
      'compose',
    )
    expect(result.files).toEqual([])
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining('router.beforeEach'),
    ])
  })
})
