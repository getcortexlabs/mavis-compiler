import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
