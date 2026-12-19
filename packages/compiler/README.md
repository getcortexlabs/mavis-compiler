# @getcortexlabs/mavis-compiler

Compile Vue SFCs, React TSX or Dart classes with Mavis Compiler components to SwiftUI or Compose. The entry point accepts `compile({ root, files, target, platform, app })`. The CLI infers the frontend from the entry extension and follows component and type imports. Each of the commands below also accepts `src/App.tsx` or `lib/app.dart`.

```sh
mavis-compiler build src/App.vue --app Notes --out ios
mavis-compiler build src/App.vue --app Notes --platform desktop --out macos
mavis-compiler build src/App.vue --app Notes --target compose --out android
mavis-compiler build src/App.vue --app Notes --target compose --platform desktop --out desktop
```

Omit `--app` to emit sources for an existing native project. A build writes only the files whose contents changed and removes the files its last run generated that it no longer does. A build with errors writes nothing. Add `--watch` to build again each time a source file changes. The [quick start](https://mavis-compiler.rafaelaugusto.dev/guide/quick-start) covers the project creator and running the compiler with `pnpm dlx`, and [project layout](https://mavis-compiler.rafaelaugusto.dev/guide/project-layout) shows where each file is written.

In a Vue project, reference `@getcortexlabs/mavis-compiler/vue` so the editor completes and checks Mavis Compiler elements. See [editor support](https://mavis-compiler.rafaelaugusto.dev/guide/editor).
