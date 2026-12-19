# @getcortexlabs/mavis-compiler-compose

The Compose backend reads a Mavis Compiler IR module and emits Kotlin for each component and shared model. Each component is a composable with a state holder in the `ui` package, models are in `model`, and the controls, data access and helpers the app uses are in `designsystem`, `data` and `util`. Application output includes the Gradle Wrapper, an Android `MainActivity` or a desktop JVM window, and the matching build configuration. [Project layout](https://mavis-compiler.rafaelaugusto.dev/guide/project-layout)

Use `mavis-compiler build src/App.vue --target compose --app Notes --out android` for Android. Add `--platform desktop` for Compose Desktop. Both use JDK 17. Android targets SDK 36 and supports devices from API 23. See the [Compose guide](https://mavis-compiler.rafaelaugusto.dev/guide/compose).
