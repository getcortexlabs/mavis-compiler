# Writing components in React

A `.tsx` entry selects the React frontend. It checks JSX and hooks with TypeScript and generates SwiftUI for iOS and macOS or Compose for Android and desktop. Import the native elements from `@getcortexlabs/mavis-compiler-react/ui` and hooks from `react`. A file declares one synchronous function component or several, each shown by the name it is imported with. A file that is shown directly, as the entry is, is known by its default export, by the only component it exports or by the one named as the file.

<<< ../../fixtures/counter/react/Counter.tsx [Counter.tsx]

## Start a React app

```sh
pnpm create @getcortexlabs/mavis-compiler my-app --framework react --platforms mobile,android --yes
cd my-app
pnpm install
pnpm ios
```

Edit `src/App.tsx`. Choose a simulator and press **Run** in Xcode, or run `pnpm android` with an Android emulator or device connected. The same entry works on all four destinations. [Quick start](/guide/quick-start) · [Expenses in Vue, React and Dart](/guide/example)

## State and events

| In a Vue component              | In a React component                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `ref(initial)`                  | `const [value, setValue] = useState(initial)`                                                 |
| `computed(() => expression)`    | A derived `const` or `useMemo(() => expression, [dependencies])`                              |
| `defineProps` and `defineEmits` | Typed props and required `onEvent` callback props returning `void`                            |
| `@click="save"`                 | `onClick={save}`                                                                              |
| `v-model`                       | `<Input value={name} onChange={setName} />` or `<Toggle checked={done} onChange={setDone} />` |
| `v-if` and `v-else`             | A boolean `&&` expression or a ternary with JSX branches                                      |
| `v-for` and `:key`              | `items.map(item => <Row key={item.id}>…</Row>)` or `range(count).map(…)`                      |
| `watch` and `watchEffect`       | `useEffect(() => { … }, [dependencies])` with explicit dependencies                           |
| `<style scoped>`                | Import a relative CSS file into the component and use `className`                             |

A direct state read inside a handler belongs to the render that created the handler. For example, starting at zero, two calls to `setCount(count + 1)` leave the count at one. Two calls to `setCount(n => n + 1)` leave it at two. The same rule applies to handlers passed to children. Replace arrays with spreads, `map` or `filter`. Replace a model with `{ ...previous, field: value }`. Shared model types belong in an imported `.ts` file.

An effect runs on mount and again when one of its listed dependencies changes. An empty list runs the effect on mount. A memo caches the result using its explicit dependency list. Use `useRef` for a previous value or mount flag in a handler or effect. List a scalar field when an effect observes that field. An array in state, a prop or a memo can itself be a dependency. Replacing it with a fresh array triggers the effect even when the contents match. A child receiving that array observes the same change.

## Component boundaries

Use typed function components, one root view, unconditional top-level hooks and constant initial state. JSX supports fragments inside layouts and keyed `Fragment` elements for groups of rows. Styles use the same properties, selectors and units as the [layout guide](/guide/layout-and-style). `onChange` receives the new string or boolean directly.

The compiler reports the file and source position for unsupported constructs. Current limits include optional props, custom hooks, context, effect cleanup, render props and DOM elements. The views of React Native are read in [a React Native app](/guide/react-native). For a newly derived array used as a hook dependency, memoize its calculation or list the scalar values the hook observes. Each build takes its components from one authoring frontend.

The [navigation example](/guide/screens#opening-a-detail-screen) shows how to bind a path, pass a typed ID to a detail screen and return with Back.

[HTTP and typed JSON](/guide/http) · [Forms, keyboard actions and validation](/guide/forms)
