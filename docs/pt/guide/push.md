---
title: 'Notificações push'
description: 'requestPushToken pede para mostrar notificações e devolve o token para o qual um servidor as envia, pelo APNs no iOS e pelo Firebase Cloud Messaging no Android; uma notificação com um link o abre.'
---

# Notificações push

`requestPushToken` pede à pessoa que permita notificações e devolve o token para o qual um servidor envia notificações push: no iOS, o device token do APNs, e no Android, o registration token do Firebase Cloud Messaging. Ela devolve `null` quando a pessoa não permite, quando o dispositivo não pode ser registrado e em um desktop.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { requestPushToken } from '@getcortexlabs/mavis-compiler/native'

const token = ref('')

async function turnOn() {
  token.value = (await requestPushToken()) ?? ''
}
</script>

<template>
  <Column>
    <Button text="Turn on notifications" @click="turnOn()" />
    <Text :text="token" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { requestPushToken } from '@getcortexlabs/mavis-compiler/native'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Notifications() {
  const [token, setToken] = useState('')

  async function turnOn() {
    setToken((await requestPushToken()) ?? '')
  }

  return (
    <Column>
      <Button text="Turn on notifications" onClick={turnOn} />
      <Text>{token}</Text>
    </Column>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Inbox extends Component {
  String token = '';

  Future<void> turnOn() async {
    token = await requestPushToken() ?? '';
  }

  @override
  View build() => Column(
    children: [
      Button('Turn on notifications', onClick: turnOn),
      Text(token),
    ],
  );
}
```

:::

Envie o token para o seu servidor, como o [HTTP](/pt/guide/http) envia qualquer coisa, e peça-o de novo toda vez que o app iniciar: qualquer um dos dois serviços pode mudá-lo. Um token do APNs é feito de dígitos hexadecimais, 64 deles em um celular. Um token do FCM tem letras, dígitos, `-`, `_` e um `:`, que diz ao servidor para onde enviá-lo.

No Android, o token vem de um projeto do Firebase, que o `mavis.json` nomeia pelo `google-services.json` que o console do Firebase fornece para o app:

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "links": { "scheme": "shop" },
  "push": { "firebase": "google-services.json" }
}
```

## Abrindo uma notificação {#opening-a-notification}

Uma notificação cujos dados tenham um `link` o abre como um [link que abre o app](/pt/guide/links), por meio de `onLink`, esteja o app aberto, em segundo plano ou fechado. O app mostra uma notificação que chega enquanto está aberto, assim como mostra uma que chega enquanto não está.

APNs, para o token de um iPhone:

```json
{
  "aps": { "alert": { "title": "Sale", "body": "Half off item 42" } },
  "link": "shop://item/42"
}
```

FCM v1, para o token de um dispositivo Android:

```json
{
  "message": {
    "token": "…",
    "notification": { "title": "Sale", "body": "Half off item 42" },
    "data": { "link": "shop://item/42" }
  }
}
```

## iOS {#ios}

O app se registra no APNs, o que exige o entitlement `aps-environment`, então um app que pede um token é um [projeto Xcode](/pt/guide/release#ios). O entitlement diz `development`, e o Xcode o transforma em `production` quando exporta o app para a App Store. O time de `ios.team` o assina, e o App ID do app precisa do Push Notifications, que o Xcode ativa quando assina automaticamente. O servidor envia pelo APNs com uma chave do mesmo time.

O delegate do app é informado do token, mostra uma notificação que chega com o app aberto e entrega o link de uma notificação aberta à view raiz, que pode ainda não existir quando a notificação inicia o app. Um simulador de iOS em um Mac com Apple silicon também recebe um token, e `xcrun simctl push` entrega uma notificação a ele:

```sh
xcrun simctl push booted com.example.shop notification.json
```

## Android {#android}

O app usa o `firebase-messaging` 25.0.2, o mais recente que não pede Google Play services mais novos do que os que as imagens dos emuladores têm. O Mavis Compiler escreve os valores do `google-services.json` que o Firebase lê quando o app inicia, então o plugin Google services do Gradle não é necessário. A partir do Android 13, o app pede `POST_NOTIFICATIONS` primeiro.

O FCM mostra uma notificação que chega com o app em segundo plano, no canal do app, Notifications. Uma que chega com o app aberto é mostrada pelo serviço de mensagens do próprio app. Abrir qualquer uma delas abre a activity principal com o link dos dados dela.

## O que é recusado {#what-is-refused}

Um app Android que pede um token, sem `push.firebase` no `mavis.json` ou com um `google-services.json` que não tem um app Android com o identifier do app. Um app de desktop não recebe token.
