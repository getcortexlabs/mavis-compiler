# How it works

The Vue frontend reads `<script setup lang="ts">` and template directives. The React frontend reads TSX, hooks and callback props. The Dart frontend resolves classes, callbacks and collection elements with the Dart analyzer. All three type-check the component and its imports, resolve layout and styles, and produce a versioned JSON IR containing state, views, events, dependencies and source locations.

| Authoring source | Status    |
| ---------------- | --------- |
| Vue              | Available |
| React            | Available |
| Dart             | Available |

Both native backends consume the same IR. SwiftUI targets iOS and macOS. Compose targets Android and desktop. Each writes its files in the structure its platform recommends. [Project layout](/guide/project-layout)

## Compiler packages

| Package                 | Responsibility                                                               |
| ----------------------- | ---------------------------------------------------------------------------- |
| `mavis-dart`            | Dart analyzer, typed view constructors and component lowering                |
| `mavis-react`           | React TSX, hooks, callback props and typed JSX elements                      |
| `mavis-frontend`        | Component graph, shared models and layout resolution                         |
| `mavis-vue`             | Vue SFCs, directives, interpolation, refs and component bindings             |
| `mavis-typescript`      | Typed expressions and statements, numeric inference                          |
| `mavis-ui`              | Public components, their attributes, layout rules and scoped style           |
| `mavis-ir`              | Typed data exchanged between frontend and backends                           |
| `mavis-swiftui`         | Swift views, models, helpers and Apple application hosts                     |
| `mavis-compose`         | Kotlin composables, observable models, controls and Gradle application hosts |
| `mavis-compiler`        | Compiler API, CLI, source and target selection                               |
| `create-mavis-compiler` | Project creator and example source                                           |

The compiler packages use the `@getcortexlabs` scope. The shared UI package depends on the IR. Each native backend also depends only on the IR. All three frontends share the UI vocabulary and generate code through the same native backends.
