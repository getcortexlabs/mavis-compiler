---
title: 'Links que abrem o app'
description: 'onLink entrega ao app cada link do esquema próprio dele ou dos domínios dele que o abre, no iOS e no Android.'
---

# Links que abrem o app

O `mavis.json` nomeia os links que abrem o app: um `scheme` próprio, como em `shop://item/42`, e `domains` cujos links https ele abre, como em `https://shop.example.com/item/42`.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "links": { "scheme": "shop", "domains": ["shop.example.com"] }
}
```

`onLink` entrega ao componente em que o app abre cada link que o abre, como a URL inteira: a que iniciou o app e cada uma que chega enquanto ele roda.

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

No Dart, `onLink` é registrado em `observe`, como os watchers.

Uma [notificação push](/pt/guide/push) cujos dados tenham um `link` o abre da mesma forma.

`onLink` recebe uma função da URL, escrita no próprio lugar ou declarada no componente. Ela é chamada uma vez, no componente em que o app abre, que dura tanto quanto o app.

## iOS {#ios}

O esquema vai no Info.plist do app como `CFBundleURLTypes`, e a view raiz recebe cada link com `.onOpenURL`:

```swift
.onOpenURL { __mvURL in
    let url = __mvURL.absoluteString
    if url.hasPrefix("shop://item/") {
        path.append(…)
    }
}
```

Os domínios são um entitlement, `com.apple.developer.associated-domains` com `applinks:shop.example.com`, então um app com domínios é um [projeto Xcode](/pt/guide/release#ios) que o time de `ios.team` assina. O iOS abre o app para um link de um domínio assim que o domínio serve `/.well-known/apple-app-site-association` nomeando o app.

## Android {#android}

A activity principal recebe `android.intent.action.VIEW` para o esquema e, para os links https dos domínios, com `android:autoVerify="true"`. Ela é `singleTask`, para que um link que chega enquanto o app roda seja entregue à activity que está aberta. O Android abre o app para um link de um domínio assim que o domínio serve `/.well-known/assetlinks.json` com o certificado com que o app é assinado.

A activity entrega cada link ao composable raiz, que os recebe um a um:

```kotlin
val __mvOnLink by rememberUpdatedState(mvLink@{ url: String ->
    …
})
LaunchedEffect(Unit) { for (__mvLink in MvLinks.opened) __mvOnLink(__mvLink) }
```

## O que é recusado {#what-is-refused}

`onLink` sem `links` no `mavis.json`, em outro componente que não o que o app abre, ou duas vezes. A função dele recebe a URL como string e não é async. Um app de desktop não tem links que o abram.
