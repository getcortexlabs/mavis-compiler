# Expenses

The Vue, React, Dart and NativeScript-Vue versions of Expenses exercise the same native interactions. Filter the list to open expenses, open **Groceries**, and choose **Edit amount**. Change 82.40 to 80.00 and save. Back on the list, the filter is still on and the total to pay is 129.00. Cancel or native Back from the editor discards the draft. [Vue](src/Expenses.vue), [React](react/Expenses.tsx), [Dart](dart/expenses.dart), [NativeScript-Vue](nativescript/src/Expenses.vue)

The [React Native version](react-native/src/Expenses.tsx) is an app of its own, written as React Native apps are, with a `FlatList`, `StyleSheet` and React Navigation. Run `npm ci --ignore-scripts` in `react-native` and build its `index.js`. [add-and-open.json](react-native/flows/add-and-open.json) plays it, and the nightly UI flows play it on an emulator and on a simulator with the other four.

| Build                       | Project                                    |
| --------------------------- | ------------------------------------------ |
| SwiftUI for iOS             | [Expenses.swiftpm](ios/Expenses.swiftpm)   |
| SwiftUI for macOS           | [Swift package](macos/Expenses)            |
| Jetpack Compose for Android | [Android Gradle project](android/Expenses) |
| Compose Desktop             | [Desktop Gradle project](desktop/Expenses) |

![Expenses rendered by the generated Compose desktop app](../../docs/public/expenses-compose.png)

## Rebuild and run

Use Node.js 22 or later. From this checkout, build the compiler and try both targets on a component:

```sh
npm ci
npm run build
node packages/compiler/dist/cli.js build fixtures/counter/vue/Counter.vue --target swiftui --out out/swift
node packages/compiler/dist/cli.js build fixtures/counter/vue/Counter.vue --target compose --out out/kotlin
```

For a runnable app, the compiler follows the root component's imports and generates its host project. For Dart, run `dart pub get` at the repository root first. For NativeScript-Vue, run `npm ci --ignore-scripts` in `nativescript` first: it is a project of its own, started from `nativescript/src/app.ts`. Use `src/Expenses.vue`, `react/Expenses.tsx`, `dart/expenses.dart` or `nativescript/src/app.ts` in any of the four commands.

```sh
cd examples/expenses
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --out ios
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --platform desktop --out macos
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --out android
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --platform desktop --out desktop
```

| Host            | Run from `examples/expenses`                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| iOS 17+         | `open ios/Expenses.swiftpm` and run in Xcode                                                            |
| macOS 14+       | `swift run --package-path macos/Expenses`                                                               |
| Android         | `cd android/Expenses && ./gradlew assembleDebug` to build the APK, or open the folder in Android Studio |
| Compose Desktop | `cd desktop/Expenses && ./gradlew run`                                                                  |

Compose projects need JDK 17 and a first Gradle dependency download. Android builds also need Android SDK 36.
