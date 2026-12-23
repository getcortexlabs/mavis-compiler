# What Mavis Compiler is

Mavis Compiler turns screens written in Vue, NativeScript-Vue, React or Dart into native apps. It generates SwiftUI for iPhone, iPad and Mac and Jetpack Compose for Android and desktop. The compiler checks your code and writes a project you can build with Xcode or Gradle. The app runs the platform’s own UI without a JavaScript engine or Dart runtime.

```vue
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)
</script>

<template>
  <Column>
    <Text>Count: {{ count }}</Text>
    <Button @click="count++">Add one</Button>
  </Column>
</template>
```

```swift
struct Counter: View {
    @State private var count: Int = 0

    var body: some View {
        VStack(spacing: 0) {
            Text(verbatim: "Count: \(count)")
            Button {
                count += 1
            } label: {
                Text(verbatim: "Add one")
            }
        }
    }
}
```

`Column`, `Text` and `Button` are elements that Mavis Compiler knows, and each becomes the platform's own view. The [native components](/guide/native-components) page lists them all. When the compiler meets something it cannot translate faithfully, it stops the build at that line and says why, instead of guessing: see [refusals](/guide/refusals).

## Where to start

1. [Quick start](/guide/quick-start): create an app and run it on a simulator or a device.
2. [Views and state](/guide/views): how a component becomes a native screen.
3. Compare the Vue, NativeScript-Vue, React and Dart versions of [Expenses](/guide/example).
4. [Compile a NativeScript-Vue app](/guide/nativescript) starting from `app.ts`, or a [React Native app](/guide/react-native) from `index.js`.

Most examples in this guide are written in Vue. [Writing in React](/guide/react) and [Writing in Dart](/guide/dart) show how the same things are written there.

## How this guide is organized

| Section             | What it covers                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------- |
| Getting started     | Creating a project, the editor, and writing in React or Dart                             |
| Screens and views   | Components, layout, style, themes, transitions and images                                |
| Navigation          | Screens, toolbars, tabs, search and links that open the app                              |
| Controls and lists  | Every native element: inputs, forms, pickers, menus, and lists you swipe and reorder     |
| State and logic     | Computed values, watchers, shared stores, composables and hooks, timers, async functions |
| The language        | The TypeScript and Dart the compiler reads: arrays, objects, strings, numbers and dates  |
| Data and network    | HTTP, WebSockets, storage and translations                                               |
| Device and services | Device APIs, photos, notifications, sign in, purchases, crash reports and native code    |
| Run and ship        | Running on devices, previews, logs, UI flows and releasing to the stores                 |
| Examples            | Complete apps to read and run                                                            |
| Reference           | What compiles today, refusals, platform differences and how the compiler works inside    |

[Status and limits](/guide/status) sums up, in one table, what each frontend and target supports today.
