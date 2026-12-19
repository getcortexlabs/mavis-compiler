---
title: 'Logs and crashes'
description: 'console.log writes to the unified log on iOS and to Logcat on Android, and --run shows what the app logs and where it crashed in your source.'
---

# Logs and crashes

`console.log` and its levels write to the log of the platform: the unified log on iOS and on a Mac, which Xcode and Console show, and Logcat on Android. A Compose Desktop app writes to its standard output, and its warnings and errors to its standard error. Each line is kept under the name of the component it is written in. In Dart, `print` writes as `console.log` does.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'

interface Item {
  id: number
  title: string
}

const items = ref<Item[]>([{ id: 1, title: 'Tea' }])

function add() {
  items.value.push({ id: 2, title: 'Cake' })
  console.log('items', items.value.length, items.value)
}
</script>
```

```tsx [React]
import { useState } from 'react'

export default function Shop() {
  const [items, setItems] = useState([{ id: 1, title: 'Tea' }])
  function add() {
    setItems([...items, { id: 2, title: 'Cake' }])
    console.log('items', items.length, items)
  }
  // …
}
```

```dart [Dart]
class Shop extends Component {
  List<Item> items = [Item(id: 1, title: 'Tea')];

  void add() {
    items.add(Item(id: 2, title: 'Cake'));
    print('items ${items.length}');
  }
  // …
}
```

:::

Each value is written as JavaScript's console writes it, with a space between values: text as it is, and an object, an array or a record with its text in quotes. A date is written in ISO 8601, and a value that is missing is written as `null`:

```text
[Shop] items 2 [{ id: 1, title: 'Tea' }, { id: 2, title: 'Cake' }]
```

| Call                             | iOS and Mac                      | Android |
| -------------------------------- | -------------------------------- | ------- |
| `console.debug`                  | debug                            | `Log.d` |
| `console.log` and `console.info` | notice and info                  | `Log.i` |
| `console.warn`                   | error, its text after `warning:` | `Log.w` |
| `console.error`                  | error                            | `Log.e` |

Apple's log has no level for warnings, so a warning is an error whose text starts with `warning:`. On Android each line is under the tag `Mavis`, after the name of its component in brackets: `adb logcat -s Mavis` shows only them, and so does `tag:Mavis` in Android Studio. Other methods of `console`, such as `console.table`, are refused, and so is a spread list of values.

## In the terminal

`build --watch --run` shows what the app logs in the terminal it runs in, from the moment it opens, until Ctrl+C. Each build that opens the app again shows the log of the new one.

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/App.vue --app Shop --out ios --watch --run
```

When the app crashes, the terminal says why, and each place in a generated file is followed by the source it was written from:

```text
[Shop] items 2 [{ id: 1, title: 'Tea' }, { id: 2, title: 'Cake' }]
crash: Shop.swift:40 in src/Shop.vue: Fatal error: Unexpectedly found nil while unwrapping an Optional value
```

On Android, the crash shows only the frames of the app's own code:

```text
crash: java.lang.NullPointerException
	at com.example.shop.ui.ShopState.add(Shop.kt:47 in src/Shop.vue)
```

An error that an `async` function throws and nothing catches does not stop the app: it is logged as an error, with its message on iOS and its stack trace on Android.
