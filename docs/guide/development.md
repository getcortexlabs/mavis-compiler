---
title: 'Development'
description: 'The scripts, the fixtures, the refusal cases and the example that the test suite keeps honest.'
---

# Development

```sh
dart pub get        # Dart SDK 3.10+ on PATH
npm test            # the suite; on a Mac with Xcode it type-checks the generated Swift for iOS and macOS
npm run typecheck   # sources and tests
npm run build
npm run format
```

Every fixture is one app at each stage of the pipeline:

```
fixtures/counter/
  vue/Counter.vue                Vue source
  react/Counter.tsx              React source
  dart/counter.dart              Dart source
  ir.json                        what the frontend makes of it
  swiftui/Views/Counter.swift    what the backend writes
```

The frontend is tested from the source to `ir.json`, the backend from `ir.json` to Swift, and the compiler from end to end. Refusals have their own cases under `packages/*/test/refusals/`: a source file next to the report it must produce. After an intended change, `npx vitest run -u` rewrites the expected files.

An example is a whole app, kept with what `--app` writes from it:

```
examples/expenses/
  src/                   Vue components and shared models
  react/                 React components and their stylesheets
  dart/                  Dart components, model and stylesheets
  ios/Expenses.swiftpm   the app in SwiftUI, to read and to open in Xcode
  macos/Expenses         SwiftUI for macOS
  android/Expenses       Android Gradle application
  desktop/Expenses       Compose Desktop JVM application
```

The suite regenerates all four projects and compares them. The React and Dart suites compare all 16 layouts with their Vue fixtures. The Compose workflow builds the Android APK from each frontend and exercises the three desktop expense flows with a [Compose UI test](https://www.jetbrains.com/help/kotlin-multiplatform-dev/compose-desktop-ui-testing.html). On a Mac with Xcode it also type-checks the sources of each app together, for iOS and for macOS, and each manifest against the one Xcode reads packages with.

The guide is at [mavis-compiler.rafaelaugusto.dev](https://mavis-compiler.rafaelaugusto.dev). It is a [VitePress](https://vitepress.dev) site in `docs/`, and what moves on it is [Jolt](https://github.com/rafaelaugustos/jolt). Its home page quotes `examples/expenses` from the files themselves, so its build fails when a line it quotes is gone.

```sh
npm run docs:dev     # the site, served while it is written
npm run docs:build   # the site as a host would serve it, in docs/.vitepress/dist
```

Versioning also updates the Dart pubspec and lockfile and requires the Dart SDK on PATH. The packages are released together, at one version, and a project is made with the compiler of the creator that made it. A release starts by moving all of them to the next version, with the pins between them and the lockfile:

```sh
node scripts/release.ts version 0.4.0
```

Once that is on `main`, publishing a GitHub release whose tag is the version, as `v0.4.0`, runs [`.github/workflows/release.yml`](https://github.com/getcortexlabs/mavis-compiler/blob/main/.github/workflows/release.yml). It checks that the tag is on `main` and that every package is at its version, runs the build, the type checks, the formatting and the suite, and publishes each package after the ones it depends on, with provenance. npm takes the workflow itself as the publisher through [trusted publishing](https://docs.npmjs.com/trusted-publishers), once each package names `release.yml` of this repository on npmjs.com; until then, it publishes with the `NPM_TOKEN` secret. A version that is on npm already is skipped, so a release that stopped halfway is finished by running the workflow again from its tag. A version with a dash, as `0.4.0-rc.1`, goes out under `next`.

The packages are public, in the `@getcortexlabs` scope on npm: the compiler is `@getcortexlabs/mavis-compiler`, the parts it is made of are `@getcortexlabs/mavis-compiler-*`, and `@getcortexlabs/create-mavis-compiler` is the starter that `pnpm create @getcortexlabs/mavis-compiler` runs. The token's account has to be able to publish to that scope: npm answers `404 Not Found` to a package of a scope that the account cannot publish to, and to a token it does not know.
