<p align="center">
  <img src="docs/public/logo.webp" alt="Mavis Compiler" width="260">
</p>

<h1 align="center">Mavis Compiler</h1>

<p align="center">
  An experimental UI compiler that turns Vue, NativeScript-Vue, React, React Native and Dart components into native SwiftUI and Jetpack Compose code.
</p>

<p align="center">
  <a href="https://mavis-compiler.rafaelaugusto.dev"><b>Documentation</b></a> ·
  <a href="https://mavis-compiler.rafaelaugusto.dev/guide/quick-start">Quick start</a> ·
  <a href="https://mavis-compiler.rafaelaugusto.dev/guide/native-components">Native components</a> ·
  <a href="https://mavis-compiler.rafaelaugusto.dev/guide/example">The example app</a> ·
  <a href="https://mavis-compiler.rafaelaugusto.dev/guide/status">Status and limits</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-experimental-e8604c" alt="Status: experimental">
  <a href="https://www.npmjs.com/package/@getcortexlabs/mavis-compiler"><img src="https://img.shields.io/npm/v/@getcortexlabs/mavis-compiler?color=cb3837" alt="npm version"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-f2b84b" alt="MIT license"></a>
</p>

Write a screen in Vue, React or Dart, or point the compiler at the `app.ts` entry of a NativeScript-Vue project or, in the next release, at the `index.js` of a React Native app. Mavis Compiler checks the source and its imports and generates code you can build with Xcode or Gradle. The app uses the platform's UI toolkit without a JavaScript or Dart runtime. If the compiler encounters an unsupported construct, it stops and reports the file, line and column.

## Example

```vue
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)
</script>

<template>
  <Column>
    <Text>Count: {{ count }}</Text>
    <Button @click="count++">Increment</Button>
  </Column>
</template>
```

For SwiftUI this becomes a `View` with an `@State private var count: Int`, a `VStack` with `Text(verbatim:)` and a `Button`. For Compose it becomes a composable with a state holder that keeps `count` in `mutableStateOf`. `count` is an `Int` because it only ever holds integers. The [Expenses example](https://mavis-compiler.rafaelaugusto.dev/guide/example) shows a whole app in Vue, React and Dart next to the Swift and Kotlin written from it.

## Quick start

The commands below require Mavis Compiler `0.9.0` or later under `@getcortexlabs`. The older `0.1.0-rc.*` releases belong to Mavis UI. If your app uses the personal scope, follow the [migration steps](https://mavis-compiler.rafaelaugusto.dev/guide/quick-start#npm-scope).

With Node.js 22 or later and pnpm:

```sh
pnpm create @getcortexlabs/mavis-compiler my-app --framework vue --platforms mobile,android --yes
cd my-app
pnpm install
pnpm ios
```

`pnpm ios` generates `ios/MyApp.swiftpm`, builds it and opens it on an iPhone simulator. `pnpm android` installs and opens the app on a connected device or emulator, and `pnpm dev` does it again on every save. `pnpm build` generates every selected project. To add a native screen to an existing project, run the compiler directly:

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --out ios
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --target compose --out android
```

For an existing [NativeScript-Vue app](https://mavis-compiler.rafaelaugusto.dev/guide/nativescript), install the app's dependencies and run these commands from its root. Adjust the entry path and app name to match your project.

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target swiftui --out ios
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target compose --out android
```

To test stacked modal forms, route guards, concurrent preloads and diagnostic recordings, use `@getcortexlabs/mavis-compiler@0.10.0-rc.1` in the commands above. The [release candidate guide](https://mavis-compiler.rafaelaugusto.dev/guide/status#rc) covers the `next` channel. The stable version remains `0.9.0`.

[Quick start](https://mavis-compiler.rafaelaugusto.dev/guide/quick-start) · [React](https://mavis-compiler.rafaelaugusto.dev/guide/react) · [Dart](https://mavis-compiler.rafaelaugusto.dev/guide/dart) · [NativeScript](https://mavis-compiler.rafaelaugusto.dev/guide/nativescript)

## At a glance

- **Sources:** Vue SFCs with `<script setup lang="ts">`, React TSX with hooks, Dart component classes, and the templates of NativeScript-Vue apps.
- **Targets:** SwiftUI for iOS and macOS, Jetpack Compose for Android and Compose Desktop. `--app` writes a project that Xcode or Gradle opens, in [each platform's own layout](https://mavis-compiler.rafaelaugusto.dev/guide/project-layout).
- **State:** refs and `useState`, computed values, watchers and effects, typed models shared between components, props and events, Vue stores and React contexts, and composables and hooks with state of their own.
- **Language:** the array, string and number methods listed in [Status and limits](https://mavis-compiler.rafaelaugusto.dev/guide/status), with JavaScript's answers at the edges. A number that only holds integers is an `Int`.
- **Views:** layouts and scoped CSS, screens with toolbars and typed navigation paths, tabs, search, lazy keyed lists, inputs, forms, pickers, alerts, sheets, images and Liquid Glass.
- **Data:** typed JSON over HTTP with headers and `async`/`await`, answers kept for when the network fails, values stored across launches and secrets in the Keychain and the Android Keystore.
- **The platform:** [native code](https://mavis-compiler.rafaelaugusto.dev/guide/native-code) in Swift and Kotlin, permissions, [links that open the app](https://mavis-compiler.rafaelaugusto.dev/guide/links), [push notifications](https://mavis-compiler.rafaelaugusto.dev/guide/push) and [transitions](https://mavis-compiler.rafaelaugusto.dev/guide/transitions).
- **Shipping:** `--run` opens the app on a simulator or a device, [UI flows](https://mavis-compiler.rafaelaugusto.dev/guide/flows) play scenarios on both, and `--release` [builds for TestFlight and Google Play](https://mavis-compiler.rafaelaugusto.dev/guide/release).
- **Checks:** TypeScript and the Dart analyzer check the source. What Mavis Compiler does not translate is refused, not approximated.

## Learn more

- Every element and its native counterpart: [Native components](https://mavis-compiler.rafaelaugusto.dev/guide/native-components)
- Examples: [Expenses](https://mavis-compiler.rafaelaugusto.dev/guide/example), [Reading list](https://mavis-compiler.rafaelaugusto.dev/guide/reading-list), [Library](https://mavis-compiler.rafaelaugusto.dev/guide/library), [Messenger](https://mavis-compiler.rafaelaugusto.dev/guide/messenger), [Relay](https://mavis-compiler.rafaelaugusto.dev/guide/relay)
- What compiles and what is refused: [Status and limits](https://mavis-compiler.rafaelaugusto.dev/guide/status), [Refusals](https://mavis-compiler.rafaelaugusto.dev/guide/refusals)
- How the platforms differ: [Platform behaviour](https://mavis-compiler.rafaelaugusto.dev/guide/differences)
- How it is built: [How it works](https://mavis-compiler.rafaelaugusto.dev/guide/how-it-works), [Architecture](https://mavis-compiler.rafaelaugusto.dev/architecture), [Development](https://mavis-compiler.rafaelaugusto.dev/guide/development)

## License

[MIT](./LICENSE)
