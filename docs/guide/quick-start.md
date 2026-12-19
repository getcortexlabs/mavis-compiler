# Quick start

Install Node.js 22 or later and pnpm. You write the screens in Vue, NativeScript-Vue, React or Dart. Mavis Compiler reads an entry file and its imports and generates a native project for each destination you choose.

## Start a new Vue app

From the parent directory, start the project creator:

```sh
pnpm create @getcortexlabs/mavis-compiler
```

Choose the project name, Vue, React or Dart, and the destinations in the prompts. The creator prints the commands for your project. With Vue, your first screen is `src/App.vue`.

To create a Vue app named `my-app` for iOS and Android with those choices already filled in:

```sh
pnpm create @getcortexlabs/mavis-compiler my-app --framework vue --platforms mobile,android --yes
cd my-app
pnpm install
pnpm ios
```

The iOS script generates `ios/MyApp.swiftpm`, builds it and opens it on an iPhone simulator. Edit **`src/App.vue`**. Use `pnpm ios` to build and open it again, or `pnpm android` to install and launch the Android version on a connected device or emulator. `pnpm build` generates projects for all the destinations you selected. While you work, keep `pnpm dev` running: it writes the project again each time you save, and only the files that changed, then builds the app and opens it again on the simulator or device. With several destinations, `pnpm dev:ios`, `pnpm dev:android` and the others watch one each.

To use another package manager, pass `--package-manager npm`, `yarn` or `bun`. Without pnpm, start the creator with `npm create @getcortexlabs/mavis-compiler@latest my-app -- --package-manager npm`. The creator also accepts `--framework react` (entry `src/App.tsx`) and `--framework dart` (entry `lib/app.dart`). Dart needs Dart SDK 3.10 or later in the 3.x series and `dart pub get` in the project.

## Move an existing app to the new npm scope {#npm-scope}

Use `@getcortexlabs/mavis-compiler` version `0.9.0` or later. The earlier `0.1.0-rc.*` releases in this scope belong to Mavis UI.

1. Change the scope of the Mavis Compiler packages from `@rafaelaugusto` to `@getcortexlabs` in `package.json`. Use the same version for all of them.
2. Update imports, Vue type references and any commands that name a package. For example, React components come from `@getcortexlabs/mavis-compiler-react/ui`. The CLI command stays `mavis-compiler`.
3. Run your package manager's install command to update the lockfile. For Dart, set the path of `mavis_compiler` in `pubspec.yaml` to `node_modules/@getcortexlabs/mavis-compiler-dart` and run `dart pub get`.

## Build an existing NativeScript-Vue app {#existing-nativescript-app}

If the project's `package.json` lists `nativescript-vue`, install the app's dependencies and run these commands from its root. Use the entry file that calls `createApp(App).start()` and adjust the app name.

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target swiftui --out ios
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target compose --out android
```

Add `--run` to launch the app on a simulator or device. Check the [supported elements and navigation patterns](/guide/nativescript) or try [Expenses](/guide/example#nativescript).

## Add a native screen to an existing Vue project

In your project, create a native screen at `src/Hello.vue`. You can also try this file in an empty directory with a `src` folder.

```vue
<template>
  <Screen>
    <Text>Hello, Mavis Compiler</Text>
  </Screen>
</template>
```

To have your editor complete and check these elements, follow [Editor support](/guide/editor).

From the directory containing `src`, generate an iOS app with the published compiler:

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --out ios --run
```

`--run` builds the app with Xcode and opens it on an iPhone simulator. To work in Xcode instead, leave it out, `open ios/Hello.swiftpm`, choose a simulator and press **Run**. Add `--watch` to build again on every save: the app opens again [as it was](/guide/previews#reloads-that-keep-state), and the terminal shows [what it logs](/guide/logs). To build for Android from the same screen:

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --target compose --out android
```

Open `android/Hello` in Android Studio, select an emulator or device and press **Run**. The compiler runs once per destination. `--app` gives the project a name and `--out` chooses its output directory. Running `pnpm dlx @getcortexlabs/mavis-compiler` (or `npx @getcortexlabs/mavis-compiler`) alone prints command usage.

Your other Vue screens can stay in the same repository. A screen you send to Mavis Compiler uses its native elements and the supported Vue features, including `ref`, `computed`, `v-if` and `@click`. Port HTML layouts and browser-specific behaviour in the screens you want to ship natively. [Native components](/guide/native-components) · [Supported language features](/guide/status)

## Destinations and tools

| Destination | Creator `--platforms` | Compiler flags                        | Starter script |
| ----------- | --------------------- | ------------------------------------- | -------------- |
| iOS         | `mobile`              | Defaults to SwiftUI and mobile        | `pnpm ios`     |
| Android     | `android`             | `--target compose`                    | `pnpm android` |
| macOS       | `desktop`             | `--platform desktop`                  | `pnpm mac`     |
| Desktop JVM | `compose-desktop`     | `--target compose --platform desktop` | `pnpm desktop` |

Apple apps require Xcode on a Mac. Compose projects require JDK 17 and a first Gradle dependency download. Android also requires Android SDK 36. [Generated native projects](/guide/app)
