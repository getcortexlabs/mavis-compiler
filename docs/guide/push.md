---
title: 'Push notifications'
description: 'requestPushToken asks to show notifications and gives the token a server sends them to, through APNs on iOS and Firebase Cloud Messaging on Android; a notification with a link opens it.'
---

# Push notifications

`requestPushToken` asks the person to allow notifications, and gives the token that a server sends push notifications to: on iOS the device token of APNs, and on Android the registration token of Firebase Cloud Messaging. It gives `null` when the person does not allow them, when the device cannot be registered, and on a desktop.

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

Send the token to your server, as [HTTP](/guide/http) sends anything, and ask for it again each time the app starts: either service may change it. An APNs token is hexadecimal digits, 64 of them on a phone. An FCM token has letters, digits, `-`, `_` and a `:`, which tells the server where to send it.

On Android the token comes from a Firebase project, which `mavis.json` names by the `google-services.json` that the Firebase console gives for the app:

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "links": { "scheme": "shop" },
  "push": { "firebase": "google-services.json" }
}
```

## Opening a notification

A notification whose data has a `link` opens it as a [link that opens the app](/guide/links), through `onLink`, whether the app was open, in the background or closed. The app shows a notification that comes while it is open, as it does one that comes while it is not.

APNs, to the token of an iPhone:

```json
{
  "aps": { "alert": { "title": "Sale", "body": "Half off item 42" } },
  "link": "shop://item/42"
}
```

FCM v1, to the token of an Android device:

```json
{
  "message": {
    "token": "…",
    "notification": { "title": "Sale", "body": "Half off item 42" },
    "data": { "link": "shop://item/42" }
  }
}
```

## iOS

The app registers with APNs, which needs the `aps-environment` entitlement, so an app that asks for a token is an [Xcode project](/guide/release#ios). The entitlement says `development`, and Xcode makes it `production` when it exports the app for the App Store. The team of `ios.team` signs it, and the App ID of the app needs Push Notifications, which Xcode turns on when it signs automatically. The server sends through APNs with a key of the same team.

The app's delegate is told the token, shows a notification that comes while the app is open, and hands the link of an opened notification to the root view, which may not be there yet when the notification launches the app. An iOS simulator on a Mac with Apple silicon is given a token too, and `xcrun simctl push` delivers a notification to it:

```sh
xcrun simctl push booted com.example.shop notification.json
```

## Android

The app takes `firebase-messaging` 25.0.2, the newest that asks for no Google Play services newer than the emulators' images have. Mavis Compiler writes the values of `google-services.json` that Firebase reads when the app starts, so the Google services plugin of Gradle is not needed. From Android 13 the app asks for `POST_NOTIFICATIONS` first.

FCM shows a notification that comes while the app is in the background, on the app's channel, Notifications. One that comes while the app is open is shown by the app's own messaging service. Opening either opens the main activity with the link of its data.

## What is refused

An Android app that asks for a token, without `push.firebase` in `mavis.json` or with a `google-services.json` that has no Android app of the app's identifier. A desktop app is given no token.
