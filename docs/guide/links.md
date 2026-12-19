---
title: 'Links that open the app'
description: 'onLink gives the app every link of its own scheme or of its domains that opens it, on iOS and Android.'
---

# Links that open the app

`mavis.json` names the links that open the app: a `scheme` of its own, as in `shop://item/42`, and `domains` whose https links it opens, as in `https://shop.example.com/item/42`.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "links": { "scheme": "shop", "domains": ["shop.example.com"] }
}
```

`onLink` gives the component the app opens on each link that opens it, as its whole URL: the one that started the app, and each one that comes while it runs.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { onLink } from '@getcortexlabs/mavis-compiler/links'

const path = ref<string[]>([])

onLink((url) => {
  if (url.startsWith('shop://item/')) path.value.push(url.split('/').at(-1) ?? '')
})
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Shop" />
    </Screen>
    <Screen v-for="id in path" :key="id">
      <Toolbar title="Item" />
      <Text :text="id" />
    </Screen>
  </Navigation>
</template>
```

```tsx [React]
import { useState } from 'react'
import { onLink } from '@getcortexlabs/mavis-compiler/links'
import { Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Shop() {
  const [opened, setOpened] = useState('')

  function open(url: string) {
    setOpened(url)
  }

  onLink(open)
  return (
    <Column>
      <Text>{opened}</Text>
    </Column>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Shop extends Component {
  String opened = '';

  @override
  void observe() {
    onLink((url) {
      opened = url;
    });
  }

  @override
  View build() => Column(children: [Text(opened)]);
}
```

:::

In Dart, `onLink` is registered in `observe`, as watchers are.

A [push notification](/guide/push) whose data has a `link` opens it the same way.

`onLink` takes a function of the URL, written in place or declared in the component. It is called once, in the component the app opens on, which lasts as long as the app.

## iOS

The scheme goes into the app's Info.plist as `CFBundleURLTypes`, and the root view takes each link with `.onOpenURL`:

```swift
.onOpenURL { __mvURL in
    let url = __mvURL.absoluteString
    if url.hasPrefix("shop://item/") {
        path.append(…)
    }
}
```

Domains are an entitlement, `com.apple.developer.associated-domains` with `applinks:shop.example.com`, so an app with domains is an [Xcode project](/guide/release#ios) that the team of `ios.team` signs. iOS opens the app for a link of a domain once the domain serves `/.well-known/apple-app-site-association` naming the app.

## Android

The main activity takes `android.intent.action.VIEW` for the scheme, and for https links of the domains with `android:autoVerify="true"`. It is `singleTask`, so that a link that comes while the app runs is given to the activity that is open. Android opens the app for a link of a domain once the domain serves `/.well-known/assetlinks.json` with the certificate the app is signed with.

The activity hands each link to the root composable, which takes them one by one:

```kotlin
val __mvOnLink by rememberUpdatedState(mvLink@{ url: String ->
    …
})
LaunchedEffect(Unit) { for (__mvLink in MvLinks.opened) __mvOnLink(__mvLink) }
```

## What is refused

`onLink` without `links` in `mavis.json`, in another component than the one the app opens on, or twice. Its function takes the URL as a string, and is not async. A desktop app has no links that open it.
