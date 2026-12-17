# Compiling a NativeScript app

> Stacked modal forms, the new guards, concurrent index preparation and v2 recordings require the [0.10.0-rc.1 release candidate](/guide/status#rc). The stable version is 0.9.0.

Mavis Compiler compiles an app written with [NativeScript-Vue](https://nativescript-vue.org) into SwiftUI for iOS and macOS and Compose for Android and desktop, without rewriting it. The generated app uses the platform UI directly and has no JavaScript runtime.

A project whose `package.json` depends on `nativescript-vue` is read as one. Its templates hold the elements of NativeScript, and what it imports from `nativescript-vue` is what Vue gives, as `ref`, `computed` and `watch`:

```ts [src/app.ts]
import { createApp } from 'nativescript-vue'
import App from './App.vue'

createApp(App).start()
```

```vue [src/App.vue]
<script setup lang="ts">
import { ref } from 'nativescript-vue'

const title = ref('')
const tasks = ref(['Buy milk'])

function add() {
  tasks.value.push(title.value)
  title.value = ''
}
</script>

<template>
  <Frame>
    <Page>
      <ActionBar title="Tasks" />
      <GridLayout rows="auto, *" padding="16">
        <GridLayout columns="*, auto">
          <TextField v-model="title" hint="What to do" returnKeyType="done" @returnPress="add" />
          <Button col="1" text="Add" :isEnabled="title.length > 0" @tap="add" />
        </GridLayout>
        <ListView row="1" :items="tasks">
          <template #default="{ item }">
            <Label :text="item" />
          </template>
        </ListView>
      </GridLayout>
    </Page>
  </Frame>
</template>
```

```sh
npx @rafaelaugusto/mavis-compiler build src/app.ts --target swiftui --app Tasks --out build
```

## Starting the app

`app.ts` is built as NativeScript starts it: from the component that `createApp` is given, imported from a `.vue` file. The `app.css` next to it, in the folder that `appPath` of `nativescript.config.ts` names, or `app` when it names none, styles every view of the app before the `<style>` of each component.

## Elements

| NativeScript                                                         | What it becomes                                                                                                                                                                  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Frame`                                                              | A [`Navigation`](/guide/screens) that starts with its first `Page`                                                                                                               |
| `Page`, `actionBarHidden`                                            | A `Screen`, and `toolbarHidden`                                                                                                                                                  |
| `ActionBar`, `ActionItem`                                            | Its toolbar with a title, and its actions; `ios.position` puts one at the start or at the end, and `ios.systemIcon` or `android.systemIcon` gives it a standard action, as `add` |
| `StackLayout`, `orientation`                                         | A `Stack` along its axis                                                                                                                                                         |
| `GridLayout`, `rows`, `columns`, `row`, `col`                        | A [grid](/guide/layout-and-style) with fixed or proportional columns and automatic, fixed or proportional rows                                                                   |
| `TabView`, `TabViewItem`                                             | Tabs with a zero-based numeric selection                                                                                                                                         |
| `ScrollView`, `ContentView`                                          | A `Scroll` and a `Box`                                                                                                                                                           |
| `ListView`, `:items`, `@itemTap`                                     | A [`List`](/guide/list-actions) with a row for each item                                                                                                                         |
| `Label`, `FormattedString`, `Span`                                   | A `Text`; the `Span`s of a `FormattedString` are written one after the other                                                                                                     |
| `Button`, `@tap`                                                     | A `Button`. Any other element with `@tap` is pressed as a whole                                                                                                                  |
| `TextField`, `hint`, `keyboardType`, `returnKeyType`, `@returnPress` | An `Input` with its placeholder, keyboard, return key and submit                                                                                                                 |
| `TextView`                                                           | A `TextArea`                                                                                                                                                                     |
| `Switch`, `Slider` (`minValue`, `maxValue`)                          | A `Toggle` and a `Slider`, through `v-model`                                                                                                                                     |
| `Image`, `stretch`                                                   | An `Image`; `aspectFit` and `aspectFill` fit it inside or fill its room                                                                                                          |
| `ActivityIndicator`, `busy`                                          | A `Progress` that turns while it is busy                                                                                                                                         |
| `WebView`                                                            | A `WebView`                                                                                                                                                                      |

`isEnabled` disables an element while it is false. The attributes of style, as `margin`, `padding`, `horizontalAlignment`, `fontSize`, `color` and `textWrap`, the rules of `app.css` and the classes of the `<style>` of the component, including rules for an element, as `Label { font-size: 15 }`, and for an element inside another, as `.card Image`, are read as in [layout and style](/guide/layout-and-style). A message about an element names it as it was written, as `maxLines is not supported on Label yet`.

Set `maxLength="500"` on a `TextField` or `TextView` to limit edits to 500 UTF-16 code units. Use a positive integer literal. An emoji that needs two units fits only when both are available. In conditions such as `v-if="draft.length"`, zero, `NaN`, empty text and missing values count as false. Use `name || "Guest"` for a fallback that also covers empty text.

## Tabs

Put a `TabView` at the root or directly inside a `Page`. Give each `TabViewItem` a title and one child, such as a layout, a `Page` or a `Frame`. The first tab has index zero. Set `selectedIndex="1"` to open the second tab. With `v-model:selectedIndex`, tapping a tab updates the number and assigning a number selects the corresponding tab.

```vue
<script setup lang="ts">
import { ref } from 'nativescript-vue'

const tab = ref(0)
</script>

<template>
  <TabView v-model:selectedIndex="tab">
    <TabViewItem title="Explore">
      <StackLayout>
        <Button class="primary" text="Show saved" @tap="tab = 1" />
      </StackLayout>
    </TabViewItem>
    <TabViewItem title="Saved">
      <Label text="Saved places" />
    </TabViewItem>
  </TabView>
</template>
```

```css [app.css]
TabView {
  tab-background-color: #fff;
  tab-text-color: #717171;
  selected-tab-text-color: #ff385c;
  tab-text-font-size: 12;
}
.primary {
  background: linear-gradient(to right, #e61e4d, #d70466);
  color: white;
}
```

## Navigation with vue-router-ns {#vue-router-ns}

Each `RouterView` has its own history. Open Kyoto in Explore, switch to Saved and open Lisbon. Returning to Explore shows Kyoto again. Tap Explore once more to go back to its first page with `backToRootOnReselect`.

```vue
<template>
  <RouterTabs>
    <RouterTab name="explore" title="Explore">
      <RouterView name="explore" initial="/" backToRootOnReselect />
    </RouterTab>
    <RouterTab name="saved" title="Saved" :badge="2">
      <RouterView name="saved" initial="/saved" backToRootOnReselect />
    </RouterTab>
  </RouterTabs>
</template>
```

Import `createRouter` from `vue-router-ns` in `router.ts` or `router/index.ts` beside the root component. Register it with `createApp(App).use(router).start()`. Declare a static array of routes with imported components or `() => import('./Place.vue')`. A child with `path: ':id'` under `/saved` matches `/saved/Lisbon`. Read `route.params.id`, `route.path` or `route.fullPath` from `useRoute()`, or use `props: true` and a string prop.

- Use `useRouter()` or import the router. Call `router.push({ name: 'place', params: { id: 'Kyoto' } })`, `replace`, `back` or `backToRoot`. A `RouterLink` can wrap one element, as in `<RouterLink to="/saved/Lisbon"><Button text="Visit Lisbon" /></RouterLink>`.
- Actions target the selected tab. A literal `frame` selects a named view. In the example, `router.push('/saved/Porto/map', { frame: 'saved', withParents: true, clearHistory: true })` replaces the Saved history with the list, Porto and its map. Back now shows Porto.
- Use a string ref for `v-model:selected` or omit it to start on the first tab. Use `icon` for an SF Symbol, `androidIcon="sys://ic_menu_search"` for an Android drawable, and `badge` for a number or text. On Android, `:rail="600"` moves the bar to the side at 600 dp. Set `meta: { tabBarVisibility: 'hidden' }` on a route to hide the bar there and on its children. A child can override it with `'visible'`.

### A sign-in sheet before a protected page

In `examples/routes/nativescript`, choose **My trip**. Cancel to stay where you were, or choose **Continue as demo guest** to open the trip. The demo uses a shared boolean ref in `session.ts`. A single top-level `beforeEach` can redirect based on a boolean metadata field and the imported ref or computed value.

```ts
import { createRouter } from 'vue-router-ns'
import { signedIn } from './session'

export const router = createRouter({
  diagnostics: { maxEvents: 50, recording: { maxRecords: 100, maxBytes: 128 * 1024 } },
  routes: [
    { path: '/', component: () => import('./Explore.vue') },
    { path: '/login', modal: true, component: () => import('./SignIn.vue') },
    {
      path: '/trips/:id',
      meta: { requiresSession: true },
      children: [{ path: 'plan', component: () => import('./TripPage.vue') }],
    },
  ],
})

router.beforeEach((to) => {
  if (to.meta.requiresSession && !signedIn.value)
    return { path: '/login', query: { next: to.fullPath } }
})
```

The initial page must be public and outside a modal. Children inherit the protection. When the ref becomes false, each tab keeps its history up to the first protected page. A redirect preserves the original query and fragment in `next`. On the login page, read `const next = route.query.next` before calling `router.back()`. After sign-in, call `router.push(next)` if `typeof next === 'string'`. Scalar query reads return no value for a missing, repeated or bare key. Return `false` to keep the current page. The guard may be a local named function, an inline function or an arrow assigned to a constant. The permission check may come first and may use `signedIn.value === false`.

To protect one route without `meta`, declare `beforeEnter` on the record. Guards must agree on the permission and the response to denial. This example blocks entry. The function can be `async` if the decision is immediate. The compiler rejects `await`, multiple policies and extra side effects.

```ts
const router = createRouter({
  routes: [
    { path: '/', component: Home },
    {
      path: '/trip',
      component: Trip,
      beforeEnter: () => {
        if (!signedIn.value) return false
      },
    },
  ],
})
```

After a committed stack change, `afterEach` can write `path` or `fullPath` to writable string refs imported from a state module. This example keeps the current path and the previous URL. A rejected navigation leaves both values alone.

```ts
router.afterEach((to, from) => {
  last.value = to.path
  prior.value = from.fullPath
})
```

Use `modal: true` on a leaf route for a separate native presentation. The example also shows `ios: { detents: ['large'], grabber: true }` and `android: { sheet: { state: 'expanded', skipCollapsed: true } }` inside `modal`. Dismissing a modal keeps the presenting stack.

### Navigation checkpoints

A component can use `watch(tab, () => router.diagnostics?.checkpoint(), { flush: 'post' })` after a tab change. With recording enabled, **Trip notes → Capture navigation** reads `router.diagnostics?.recording()?.records.length`. The other supported readings are `retainedBytes` and `droppedRecords`. The native buffers keep route patterns, frame names and selection flags. Resolved parameters, query values and page data stay out. A record too large for the byte limit becomes a gap. The oldest records leave first when either limit is reached.

### Links, saved pages and replies

The [Routes example](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/routes/nativescript/src) registers one custom scheme in `router.ts`. Open `mavisroutes://saved/Lisbon/map` to select Saved and build the parent chain. Back shows Lisbon. Opening `mavisroutes://trips/Rio/plan` while signed out shows the login sheet. The compiler accepts a fixed frame or a list of first path segments with a fallback frame. Unknown routes and malformed links leave the current page in place.

The `restore` adapter in `history.ts` saves a version 2 snapshot through `ApplicationSettings`. It uses one key and checks the version, timestamp and string paths. Each frame restores its own stack. Expired snapshots, modal sheets and pages that require a missing session stay closed. The tab selection still comes from the app. Avoid putting secrets in route URLs or saved drafts.

In `Place.vue`, enter a travel note and restart the app. The note belongs to that entry in that tab. Popping the page discards its note. The supported `usePageState` form saves one string ref per key and restores it after a string check, optionally with a literal `.slice(0, limit)`. A selection can also check membership with `destinations.some((row) => row.id === value.selection)` against a static catalog. Page data is limited to 8 KiB. Object drafts, migrations and arbitrary restore callbacks are unsupported.

Scroll to **Explore London**, switch tabs and return. The same position survives a restart. The example uses the adapter in `scroll.ts`. The compiler matches its structure and binds all three events from one instance to one vertical `ScrollView`. Each stack entry saves its own position in density-independent units. Restoration waits for the content to be tall enough. Popping the page discards its position.

```vue
<script setup lang="ts">
import { useTravelScroll } from './scroll'
const position = useTravelScroll()
</script>

<template>
  <ScrollView
    scrollBarIndicatorVisible="false"
    @loaded="position.measure"
    @layoutChanged="position.measure"
    @scroll="position.moved"
  >
    <StackLayout>…</StackLayout>
  </ScrollView>
</template>
```

```ts
const confirmed = await router.pushForResult<boolean>('/notes')
```

The destination can call `router.back({ result: true })`. A dismissal without a reply gives the caller no value. Results can be a boolean, string or number. A form can also pass optional scalar props to a leaf modal and receive a scalar or a flat object with those same fields. The local ref or computed value may have a different name from the prop. Omitted inputs reset to their literal defaults or `undefined` on every call. Check the response with `typeof` or `!== undefined` so that cancelling is distinct from returning `false`, zero or an empty string. The generated app keeps inputs and replies in memory, separate from URLs and saved navigation. Each `pushForResult` keeps the inputs for that depth and tab. You can open the same form on top of itself and dismiss just the inner instance.

Use consistent literal presentation options for a given route. iOS supports `detents: ['large']` and `detents: ['medium', 'large']` with an optional grabber. Android supports `sheet: { state: 'expanded', skipCollapsed: true }`.

### Interactive pages

- A catalog can supply a page action through `usePageActions` and a shared injection key. The supported pattern derives the title from membership in a list of IDs and dispatches a toggle. Every path to a consumer needs a provider. A long press on a linked card opens its preview and actions. Moving past the gesture threshold cancels preparation.
- A local catalog loader resolves synchronously, so a `Deferred` boundary shows its content immediately. A gallery can save its index with `usePageState`. An editor can save a typed draft and ask for confirmation before popping a live, modified page.
- `Utils.copyToClipboard` copies the diagnostics snapshot from the last refresh. The vue-router-ns viewer reads the v2 recording with navigation events, logical stacks, checkpoints, tab selection and gaps. Each stack change produces an instantaneous event. The recording omits JavaScript execution spans and inspection of the system navigation stack.
- The layout can use `Screen.mainScreen.widthDIPs` for measured dimensions, individual corner radii, bold spans and a selected accessibility state. The page scroll adapter can change the status bar from light to dark icons when the header scrolls away. The threshold is capped at the last scrollable position on shorter pages.
- For a typed record with a string `title` and an `image` field, a NativeScript image bound to that field can use the title as its accessible name. Use `accessibilityLabel` to give it a more specific description.

### Shared images

Use a single tagged image inside a zoom link and repeat its tag on the destination image. A menu and a preload handler are optional.

```vue
<RouterLink to="/saved/Kyoto" zoom>
  <GridLayout height="180">
    <Image src="~/assets/kyoto.jpg" sharedTransitionTag="kyoto" accessibilityLabel="Kyoto" />
  </GridLayout>
</RouterLink>
```

On iOS 18 and later, SwiftUI zooms the page from the source image. Earlier iOS versions and Reduce Motion use standard navigation. Compose matches the two images by destination, depth and tag in the current stack. The native animation does not run JavaScript transition callbacks.

Use `<Page @navigatedTo="arrive" @navigatedFrom="leave">` to run synchronous local functions without arguments as the page appears and disappears. These events follow the native view lifecycle. An animation may still be running when the view appears.

### Local route data

The example declares `meta: { loaders: placeData }`. The loader imports a static catalog and finds the first row whose string key equals the path parameter. Destructure `data` and `status` from `useRouteData(placeData)`. The native lookup finishes synchronously with status `success`, including when the row is missing and the data is null.

The binary includes every screen and catalog row. `router.preload(to)` and `router.preloadData(to, placeData)` prepare indices in the background. Calls with the same key share outstanding work. Each cache accepts up to `maxEntries` pending jobs and runs up to `concurrency` at once, capped at 32. The `ttl` in milliseconds starts when lookup finishes. Clearing the cache discards late results. If an index is unavailable, navigation performs the local lookup immediately. Speculative data lookup requires a public route, a stable scope and an explicit path prefix check, as in `place-data.ts`. Network loaders, reloads and arbitrary execution policies remain unsupported.

Build the example from the repository root after `npm run build`.

```sh
npm ci --ignore-scripts --prefix examples/routes/nativescript
node packages/compiler/bin/mavis-compiler.js build examples/routes/nativescript/src/app.ts --target compose --platform desktop --app Routes --out out
```

### Back history and suspended destinations

A custom header can show its back button when `(router.history.value?.entries.length ?? 0) > 1`. In a single row of `GridLayout`, place one `v-if` button in each outer column of `columns="44, *, 44"`. The title keeps its position when the buttons disappear.

Use `useBackHistoryMenu({ title, cancelTitle, label })` with a handler that calls `menu.show(event.object as View)`. A tap can open the menu. To offer it on a long press, pair `@longPress="showHistory"` with `@tap="!menu.active.value && router.back()"`. The menu lists earlier entries of the selected tab, newest first. Labels support literal path or suffix checks followed by a fallback string or a catalog lookup by route parameter.

The compiler also recognizes a specific shared navigation helper that chooses between two frames by path prefix. It opens a destination with parents, or suspends it while awaiting a boolean sign-in result. Resuming requires the same session identity, a positive authorization check, the original selected frame and an unexpired request. The reason for signing in stays in memory. The helper must serialize deliveries, cancel the pending request in `finally` and handle failures locally. This adapter supports the helper's notification and error alert branches. General intent middleware and arbitrary `Dialogs` calls remain unsupported.

### Filtering a local catalog

For a string key, `new Map(rows.map(row => [row.id, row]))` keeps the last row per ID. The following lookup preserves the requested order, including repeated IDs, and skips missing rows.

```ts
const byId = new Map(rows.map((row) => [row.id, row]))
return ids.flatMap((id) => {
  const row = byId.get(id)
  return row ? [row] : []
})
```

To keep only the first occurrence of each string, use `[...new Set(ids)]`. A local search helper can normalize text with `value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()`. These are specific expressions the compiler can translate. Arbitrary regular expressions and mutable JavaScript collections are outside this subset.

For `<Image :src="row.image" />`, a static catalog whose image field contains only local `~/` paths supplies the list of images to bundle. Repeated paths share one file.

## App fonts and images {#app-assets}

Place `.ttf` or `.otf` files in the `fonts` directory under `appPath`. With `appPath: 'src'`, use `src/fonts/TravelIcons-Regular.otf` with `font-family: 'Travel Icons', 'TravelIcons-Regular'`. The compiler tries the names in order, matching the family, full name, PostScript name or filename. It picks the closest weight to the static `font-weight` within a family, bundles each used file once and reports an error if none of the names match.

In `<Image src="~/assets/cover.jpg" alt="Cover" />`, `~/` refers to the same app directory even in nested components. A `Label` with an `id` gets a SwiftUI accessibility identifier and a Compose `testTag`. Its spoken label stays independent.

## Lists

The template of a `ListView` is given `{ item, index }` for each of its `items`, and what answers `@itemTap` is given the same in `$event`:

```vue
<ListView :items="expenses" @itemTap="$navigateTo(Detail, { props: { expense: $event.item } })">
  <template #default="{ item }">
    <Label :text="item.title" />
  </template>
</ListView>
```

A `List` keeps each row while the items change, so the items are strings or numbers, or objects with an `id` field of either. A function given to `@itemTap` by its name takes nothing: call it with what it needs, as `@itemTap="open($event.item)"`.

## Going from page to page

`$navigateTo` opens the page of a component over the others in the `Frame`, given its props, and `$navigateBack` takes the page on top away. Both are written in a template, or imported from `nativescript-vue` in a script:

```vue [src/Detail.vue]
<script setup lang="ts">
import { $navigateBack, $navigateTo } from 'nativescript-vue'
import Editor from './Editor.vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()

function edit() {
  $navigateTo(Editor, { props: { expense: props.expense } })
}
</script>

<template>
  <Page>
    <ActionBar :title="expense.title">
      <ActionItem text="Edit" ios.position="right" @tap="edit" />
    </ActionBar>
    <Button text="Done" @tap="$navigateBack()" />
  </Page>
</template>
```

The props are checked against those the component declares, and one it needs and is not given is refused. The `Frame` is the root of the app, and holds the page it starts with. Going back with the button of the bar, or with a swipe, takes the page away as `$navigateBack` does.

## ApplicationSettings

What `ApplicationSettings` of `@nativescript/core` keeps is [kept on the device](/guide/storage), under its key, and read again when the app opens:

```ts
import { ApplicationSettings } from '@nativescript/core'

const name = ref(ApplicationSettings.getString('name', ''))

function save() {
  ApplicationSettings.setString('name', name.value)
}
```

`getString`, `getNumber` and `getBoolean`, with or without a default, `setString`, `setNumber` and `setBoolean`, `hasKey` and `remove` are read, as the functions imported from `@nativescript/core/application-settings` are. Use a string literal or a `const` initialized with one for the key. Keep its type consistent across the app. A view that reads a key is drawn again when it is set.

A store can check a saved value against a list of allowed choices before initializing a ref. The constants in this example are inputs to the initial value. To save a change, call `ApplicationSettings.setString` in the action that changes the ref.

```ts
const key = 'recent.tab'
const tabs = ['home', 'saved', 'settings']
const restored = ApplicationSettings.getString(key, 'home')
export const current = ref(tabs.includes(restored) ? restored : 'home')
```

### Restoring and saving a ref in a TypeScript module

The store runs its initializer once. A module-level `watch` can write a ref to `ApplicationSettings` when you replace its value. For example, assigning `saved.value = [...saved.value, id]` saves the new list. Opening another page that imports the store shares the same list and writer.

```ts [src/saved.ts]
import { ref, watch } from 'nativescript-vue'
import { ApplicationSettings } from '@nativescript/core'

function loadSaved(): string[] {
  try {
    const value: unknown = JSON.parse(ApplicationSettings.getString('saved', '[]'))
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
  } catch {
    return []
  }
}

export const saved = ref(loadSaved())
watch(saved, (ids) => ApplicationSettings.setString('saved', JSON.stringify(ids)))
```

Read `JSON.parse` into a local `const` in a `try` with a `catch`. Check a field with `typeof`, `Number.isFinite` or `Number.isInteger` before using it. For a string list, guard the array and filter by type first. A typed `Object.fromEntries(Object.entries(value).filter(...)) as Record<string, T>` decodes entries individually and drops values that fail decoding or the predicate. An optional `.slice(-n)` after the filter keeps the last `n` accepted entries.

The watcher takes a ref declared in that module and one setter call. Pass the callback parameter directly to `setBoolean`, `setNumber` or `setString`, or wrap it in `JSON.stringify` for `setString`. The generated setter updates the settings value on assignment. You can specify `{ flush: 'sync' }`. Deep watchers, arbitrary callback bodies, general casts and unchecked JSON reads are unsupported.

To update a bounded record, remove the old key, append the pair and keep the last entries. The comparison and the new pair must use the same identifier. Use positive integer literals for the limits. This example keeps up to 12 conversations with up to 30 messages each.

```ts
const messages = ref<Record<string, string[]>>({})

function send(id: string, text: string) {
  messages.value = Object.fromEntries(
    [
      ...Object.entries(messages.value).filter(([key]) => key !== id),
      [id, [...(messages.value[id] ?? []), text].slice(-30)],
    ].slice(-12),
  )
}
```

## What is not supported yet

`$showModal`, the options of `$navigateTo` other than `props`, as `transition`, `clearHistory` and `frame`, the other modules of `@nativescript/core`, including standalone `Dialogs` calls, `Http` and uses of `Utils` and `Screen` beyond the cases above, `ApplicationSettings.clear`, `WrapLayout`, `FlexboxLayout`, `DockLayout`, `AbsoluteLayout`, `SegmentedBar`, `ListPicker`, `SearchBar`, the `DatePicker` and `TimePicker` of NativeScript, a `Progress` with a value, `Span` styles beyond the supported font weight, `visibility`, rules with `>`, `+` or `~`, calls to the APIs of iOS and Android, and plugins are refused. An alert is shown with an [`<Alert>`](/guide/native-components) in the `Page`. A view or a function that needs the APIs of a platform can be written in [Swift and Kotlin](/guide/native-code).
