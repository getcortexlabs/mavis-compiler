# Screens and toolbars

`Navigation` holds the root `Screen`. A screen accepts a `Toolbar` and one content element. Each `Action` takes a title or semantic action, a `start` or `end` placement and a click handler. Vue conditions can show different actions as the screen changes.

```vue
<Navigation>
  <Screen>
    <Toolbar title="Expenses" large-title>
      <Action v-if="isAdding" action="close" placement="start" @click="close" />
      <Action v-if="isAdding" text="Save" placement="end" @click="save" />
      <Action v-else action="add" placement="end" @click="isAdding = true" />
    </Toolbar>
    <Scroll>
      <Column><Text>Expenses</Text></Column>
    </Scroll>
  </Screen>
</Navigation>
```

`Icon` takes a semantic name, width and height. Available names are `add`, `close`, `check-circle`, `circle`, `bookmark`, `edit` and `star`. SwiftUI maps these to SF Symbols and Compose draws the corresponding vector. A toolbar action can also display text on platforms without a corresponding graphic.

## Opening a detail screen

Bind `Navigation` to a list. The first child is the starting screen. Appending a value pushes a screen, which [slides in](/guide/transitions#screens). Back removes the last entry and reveals the previous screen with its local state and scroll position. For a single kind of detail, the path can be a list of string or numeric IDs.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
const path = ref<number[]>([])
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Expenses" />
      <Button @click="path.push(2)">Open Groceries</Button>
    </Screen>
    <Screen v-for="id in path" :key="id">
      <Toolbar title="Expense details" />
      <Text>Expense {{ id }}</Text>
    </Screen>
  </Navigation>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Button, Navigation, Screen, Text, Toolbar } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Expenses() {
  const [path, setPath] = useState<number[]>([])
  return (
    <Navigation path={path} onChange={setPath}>
      <Screen>
        <Toolbar title="Expenses" />
        <Button onClick={() => setPath((previous) => [...previous, 2])}>Open Groceries</Button>
      </Screen>
      {path.map((id) => (
        <Screen key={id}>
          <Toolbar title="Expense details" />
          <Text>Expense {id}</Text>
        </Screen>
      ))}
    </Navigation>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Expenses extends Component {
  List<int> path = [];

  @override
  View build() => Navigation<int>(
    path: path,
    onChange: (next) => path = next,
    children: [
      Screen(children: [
        Toolbar(title: 'Expenses'),
        Button('Open Groceries', onClick: () => path.add(2)),
      ]),
      for (final id in path)
        Screen(key: id, children: [
          Toolbar(title: 'Expense details'),
          Text('Expense $id'),
        ]),
    ],
  );
}
```

:::

SwiftUI uses `NavigationStack(path:)` and the system Back control on iOS and macOS. Compose supplies a Back button, handles Android system Back, and accepts Escape on desktop. While editing text, Android can use Back to dismiss the keyboard and leave text editing before it pops the screen. The toolbar Back button goes directly to the previous screen.

## With vue-router

An app written with [vue-router](https://router.vuejs.org) keeps its routes. `<RouterView />` is a `Navigation` that starts with the screen of `/`, and each `router.push` opens the screen of the route its path matches:

```ts [router/index.ts]
import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ProfileView from '../views/ProfileView.vue'

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/profile/:id', component: ProfileView, props: true },
    { path: '/about', component: () => import('../views/AboutView.vue') },
  ],
})
```

```vue [views/HomeView.vue]
<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<template>
  <Screen>
    <Toolbar title="Home" />
    <Button text="Open Ana" @click="router.push('/profile/7')" />
  </Screen>
</template>
```

```vue [views/ProfileView.vue]
<script setup lang="ts">
const props = defineProps<{ id: string }>()
</script>

<template>
  <Screen>
    <Toolbar title="Profile" />
    <Text :text="'Profile ' + props.id" />
  </Screen>
</template>
```

The routes are those of `createRouter` in `router.ts` or `router/index.ts`, beside the component that shows `<RouterView />`, which is its root. Each component of a route has `Screen` as its root, and a route with `props: true` gives it the params of its path as props of text. A lazy route, `() => import('./AboutView.vue')`, is shown as any other.

| vue-router             | Is                                                                |
| ---------------------- | ----------------------------------------------------------------- |
| `router.push(path)`    | Opens the screen of the path, over the others                     |
| `router.replace(path)` | Puts the screen of the path in the place of the one on top        |
| `router.back()`        | Takes the screen on top away, as the back button and the swipe do |

`push` and `replace` also take a place: `{ path: '/about' }`, or `{ name: 'profile', params: { id } }`, which writes the params into the path of the route with that `name`. `<RouterLink to="/about">About</RouterLink>` is a button that opens its place, and `replace` makes it take the place of the screen on top. `to` is a path or a place, as in `:to="{ name: 'profile', params: { id: person.id } }"`, and its text is written between its tags.

A screen reads the params of its path as props when its route has `props: true`, or through `useRoute()`:

```vue [views/ProfileView.vue]
<script setup lang="ts">
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <Screen>
    <Text :text="'Profile ' + route.params.id" />
  </Screen>
</template>
```

Each `route.params.id` that the script or the template reads is a prop of text that the router gives the screen. The path is a store of its own, `RouterStore`. A path that no route matches opens the screen of `/`. The query, the hash and the other fields of `useRoute()`, nested routes, redirects and guards are not supported yet. Install `vue-router` in the project, so that its types are there.

## With React Router

An app written with [React Router](https://reactrouter.com) keeps its routes too. `<RouterProvider router={router} />` shows the routes of `createBrowserRouter` in `router.tsx` or `router/index.tsx`, beside the component that shows it, which is its root:

```tsx [router.tsx]
import { createBrowserRouter } from 'react-router'
import Home from './screens/Home'
import Profile from './screens/Profile'

export const router = createBrowserRouter([
  { path: '/', element: <Home /> },
  { path: '/profile/:id', Component: Profile },
])
```

```tsx [screens/Profile.tsx]
import { useNavigate, useParams } from 'react-router'
import { Button, Screen, Text, Toolbar } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Profile() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <Screen>
      <Toolbar title="Profile" />
      <Text>{'Profile ' + id}</Text>
      <Button onClick={() => navigate(-1)}>Go back</Button>
    </Screen>
  )
}
```

`navigate(path)` opens the screen of a path, `navigate(path, { replace: true })` puts it in the place of the one on top, and `navigate(-1)` goes back. A screen takes the params of its path apart with `useParams`, which become props of text that the route gives it. `react-router-dom` is read as `react-router`. `useLocation`, nested routes, loaders, actions and `Link` are not supported yet.

## With React Navigation

A native stack of [React Navigation](https://reactnavigation.org) is a `Navigation` too. Its first screen, or the one `initialRouteName` names, is the one it starts with, and each screen takes the params that its type of params declares:

```ts [types.ts]
export type RootStackParamList = { Home: undefined; Profile: { id: string } }
```

```tsx [App.tsx]
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import Home from './screens/Home'
import Profile from './screens/Profile'
import type { RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home">
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Profile" component={Profile} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
```

```tsx [screens/Home.tsx]
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Button, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { RootStackParamList } from '../types'

export default function Home({ navigation }: NativeStackScreenProps<RootStackParamList, 'Home'>) {
  return (
    <Screen>
      <Button onClick={() => navigation.navigate('Profile', { id: '7' })}>Open Ana</Button>
    </Screen>
  )
}
```

A screen gets `navigation` and `route` as props, or through `useNavigation()` and `useRoute()`. `navigate` and `push` open a screen over the others, `replace` puts it in the place of the one on top, `goBack` and `pop` take the one on top away, and `popToTop` goes back to the first. Each `route.params.id` that a screen reads is a prop that the stack gives it. A param is text for now, and `navigation` takes the params in place, typed by its type of params, as in `useNavigation<NativeStackNavigationProp<RootStackParamList>>()`. The views of a screen are those of Mavis Compiler, with `Screen` as their root and a `Toolbar` for its title. The `options` of a screen, tabs and drawers, nested navigators, and the other hooks are not supported yet.

## Choosing between screen components

Use a route model when different entries should open different screens. In Expenses, each entry holds a screen name and a typed `Expense`. Selecting a row appends a detail entry. Choosing **Edit amount** on the detail screen appends an editor entry for that expense.

`ExpenseRoute` is an ordinary model. In TypeScript its `screen` field accepts `'detail' | 'edit'`. The Dart class uses a `String` for the same choice. The `expense` field in all three versions has type `Expense`.

| Frontend | Declare the path                                       | Push a route                                |
| -------- | ------------------------------------------------------ | ------------------------------------------- |
| Vue      | `const path = ref<ExpenseRoute[]>([])`                 | `path.value.push(route)`                    |
| React    | `const [path, setPath] = useState<ExpenseRoute[]>([])` | `setPath(previous => [...previous, route])` |
| Dart     | `List<ExpenseRoute> path = [];`                        | `path.add(route);`                          |

The destination declaration goes immediately after the starting screen inside `Navigation`. Each branch can render an inline `Screen` or import a component that has `Screen` as its root. Its props and events are checked just like those of any other component. The starting screen can also be an imported screen component.

::: code-group

```vue [Vue]
<template v-for="route in path">
  <ExpenseDetail
    v-if="route.screen === 'detail'"
    :expense-id="route.expense.id"
    :expenses="expenses"
    @edit="(expense) => showExpense('edit', expense)"
    @pay="pay"
  />
  <ExpenseEditor
    v-else
    :original-amount="route.expense.amount"
    @save="(value) => saveAmount(route.expense, value)"
    @cancel="goBack"
  />
</template>
```

```tsx [React]
{
  path.map((route) =>
    route.screen === 'detail' ? (
      <ExpenseDetail
        expenseId={route.expense.id}
        expenses={expenses}
        onEdit={(expense) => showExpense('edit', expense)}
        onPay={(expense) => setPaid(expense.id, true)}
      />
    ) : (
      <ExpenseEditor
        originalAmount={route.expense.amount}
        onSave={(value) => saveAmount(route, value)}
        onCancel={() => dismiss(route)}
      />
    ),
  )
}
```

```dart [Dart]
for (final route in path)
  if (route.screen == 'detail')
    ExpenseDetail(
      expenseId: route.expense.id,
      expenses: expenses,
      onEdit: (expense) => showExpense('edit', expense),
      onPay: (expense) => expense.isPaid = true,
    )
  else
    ExpenseEditor(
      originalAmount: route.expense.amount,
      onSave: (value) => saveAmount(route.expense, value),
      onCancel: goBack,
    ),
```

:::

Every path entry must produce exactly one screen. Finish a conditional declaration with a fallback. For a model path, the stack uses the route object's identity, so changing an expense field keeps its screen on the stack. Append a fresh route when opening another screen.

The editor owns its draft. Save sends the amount to the parent and removes the editor entry. Cancel and native Back discard the draft. Back from the detail screen returns to the filtered list with the current totals. [Complete Vue, React and Dart examples](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses)

A destination with its own accessible Back control can set `back-button-hidden` in Vue, `backButtonHidden` in React or `backButtonHidden: true` in Dart. Relay uses it on its thread while retaining the navigation path and Android system Back.
