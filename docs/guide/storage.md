---
title: 'Storage'
description: 'The stored(key, initial) API, supported values, ownership, restore and write behaviour, and storage locations on the four native targets.'
---

# Storage

Use `stored(key, initial)` to keep a state value when someone closes and reopens the app. A theme preference needs only one string. The same API can persist a typed record or a small collection.

## Declaration

::: code-group

```ts [Vue]
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

const theme = ref(stored('theme', 'system'))
function useDarkTheme() {
  theme.value = 'dark'
}
```

```tsx [React]
import { useState } from 'react'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

// Inside the root component
const [theme, setTheme] = useState(stored('theme', 'system'))
function useDarkTheme() {
  setTheme('dark')
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

// Inside the root component
String theme = stored('theme', 'system');
void useDarkTheme() {
  theme = 'dark';
}
```

:::

| Argument  | Contract                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| `key`     | A nonempty string literal, unique in the compiled app. Keep it stable across releases.                             |
| `initial` | A normal state initializer of the declared type. It supplies the first value and the fallback on a failed restore. |

The compiler recognizes `stored` in the initializer of root component state, and of a [store or a context](#in-a-store) in Vue and React. Each key has one owner. Pass values to child screens through props and send edits back through events. The child can be in a tab, a sheet or a navigation destination.

## In a store

A ref of a [Vue store](/guide/stores) or a `useState` of a React provider can be stored too, and every screen that reads it sees the value it had when the app last ran:

```ts [library.ts]
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import type { Article } from './article'

export const articles = ref<Article[]>(stored('articles', []))
export const session = ref(stored('session', '', { secure: true }))
```

```swift
var articles: [Article] = MavisStorage.read("articles", default: [])

private init() {
    MavisStorage.track("articles") { [unowned self] in self.articles }
}
```

```kotlin
var articles: List<Article> by mutableStateOf(mvAppStore().read("articles", MvCodecs.list(Article.__mvCodec)) { listOf<Article>() })
init {
    mvAppStore().persist("articles", MvCodecs.list(Article.__mvCodec)) { articles }
}
```

A store lives as long as the app, so it saves each change for as long as the app runs. On Android `MainActivity` tells the stores where the app keeps its files. An app that embeds the generated sources sets `MvFiles.directory = filesDir` before a store is read.

## Values and writes

Strings, booleans, numbers, typed records and lists of supported values can be stored. Record fields can themselves contain records or lists. The schema must form a finite tree. Updating a nested field, replacing a list, or assigning a new scalar changes the saved value.

When the root state is created, the native backend reads the entry and decodes it with its current schema. A missing, unreadable or incompatible entry uses `initial`. When the value changes, Mavis Compiler encodes it as JSON once for that change, not on every redraw, and writes it off the main thread: on a background queue on Apple targets and on a thread of its own on Compose. Writes are made in order. When several changes arrive before a write starts, only the latest is written. A read finds a value that is still waiting to be written. Each write replaces the key’s file atomically. An Apple app waits for its pending writes as it terminates, and Compose saves an unsaved value when the composable that owns it leaves. Each key is independent. Store fields together in one record when they need to change as a unit.

## Reset and schema changes

Assign the initial value through the same ref, setter or Dart field to reset a preference. The public API exposes state initialization and ordinary state edits. A stored value that still decodes takes precedence over a changed default, as an app updated from a store keeps what its people saved. While `--watch --run` runs, a value whose default the source changes starts again from the new one, so that the change shows: see [reloads that keep state](/guide/previews). Renaming a key starts a separate entry. Changing a required field’s name or type can make old records fall back to the default. Use a new key for a deliberately independent schema.

## Storage locations

| Target                  | Location                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| iOS and macOS (SwiftUI) | The user’s Application Support directory, under the app identifier and `Mavis`.                                                                        |
| Android                 | The app’s private `filesDir/mavis` directory.                                                                                                          |
| Compose Desktop         | Application Support on macOS, local app data on Windows, or `XDG_DATA_HOME` (default `~/.local/share`) on Linux, under the app identifier and `Mavis`. |

The filename comes from a hash of the key. The JSON contains the stored value in readable form. This storage suits preferences, drafts and small app collections. Keep tokens and other credentials in a [secure stored state](#secrets).

## Secrets

`{ secure: true }` keeps a value where the platform keeps secrets, with the same reads and writes as any other stored state:

```ts
const token = ref(stored('token', '', { secure: true }))
```

| Target          | Where a secure value is kept                                                                                                                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS and macOS   | The Keychain, as a generic password of the service `<app identifier>.mavis`, readable after the first unlock and never moved to another device. The Keychain keeps it after the app is removed, so an empty marker file tells a value of this install from an old one. |
| Android         | A file sealed with AES/GCM by a 256-bit key of the Android Keystore, which never leaves the device. A file restored from a backup on another device cannot be opened, and the state starts from `initial`.                                                             |
| Compose Desktop | A file that only its user can read, as Compose reaches no keychain there.                                                                                                                                                                                              |

The options are written as they are, `{ secure: true }`, so that the source shows what is kept where. Assign the initial value, as `token.value = ''`, to sign out.

Pass a stable `--id` to `mavis-compiler build --app` to keep the namespace across project renames. Generated projects include their native storage dependencies. For standalone generated sources, Swift uses the host bundle identifier (or process name), Android uses the host app’s private directory, and JVM desktop accepts `-Dmavis.app.id=com.example.library`. Compose requires `kotlinx-serialization-json`. Desktop tests can select an isolated base directory with `-Dmavis.storage.dir=/path/to/test-data`.

[See the reading-list example persist books and a filter in Vue, React and Dart.](/guide/reading-list)
