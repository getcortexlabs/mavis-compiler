# @getcortexlabs/create-mavis-compiler

The creator's platform picker accepts any combination of the four destinations. On the command line, pass a comma-separated list to `--platforms`. The default is iOS.

| Destination                   | `--platforms` value | Run script     |
| ----------------------------- | ------------------- | -------------- |
| iOS (SwiftUI)                 | `mobile`            | `pnpm ios`     |
| Android (Jetpack Compose)     | `android`           | `pnpm android` |
| macOS (SwiftUI)               | `desktop`           | `pnpm mac`     |
| Desktop JVM (Compose Desktop) | `compose-desktop`   | `pnpm desktop` |

With Node.js 22+ and pnpm, choose Vue, React or Dart independently of the destinations.

```sh
# Vue for iOS and Android
pnpm create @getcortexlabs/mavis-compiler phone-app --platforms mobile,android --yes --no-install

# React for all four destinations
pnpm create @getcortexlabs/mavis-compiler my-app --framework react --platforms mobile,android,desktop,compose-desktop --yes --no-install

# Dart for all four destinations
pnpm create @getcortexlabs/mavis-compiler notes --framework dart --platforms mobile,android,desktop,compose-desktop --yes --no-install
```

In the starter, `pnpm build` generates a native project for each selected destination. Each run script launches its own platform. A direct `mavis-compiler build` invocation generates one target and platform combination.

The starter contains `App`, `TaskRow`, a typed model and a run script for each selected platform. Vue is the default and uses `.vue` files. React uses `.tsx` files. Dart uses `lib/app.dart` and requires the Dart SDK. Run `dart pub get` after installing the npm packages. The generated manifest references the creator’s release series. The checked-in Expenses example runs directly with the local compiler.

The creator defaults to pnpm. Choose another manager with `--package-manager npm`, `--package-manager yarn` or `--package-manager bun`. Pass `--yes` for defaults and `--dry-run` to inspect the file list. The [quick start](https://mavis-compiler.getcortexlabs.com/guide/quick-start) explains the run scripts.
