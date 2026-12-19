---
title: 'Sign in'
description: 'authenticate opens the page of an OAuth provider and gives the link it sends back; signInWithApple and signInWithGoogle give the token a server checks.'
---

# Sign in

Three built-ins of `@getcortexlabs/mavis-compiler/native` sign a person in. Each gives a text that the app sends to its server, which checks it, or `null` when the person closes what opened or nothing could sign them in.

| Built-in                                     | Gives                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `authenticate(url, callbackScheme)`          | The link the provider's page sends back to the scheme, with its `code` |
| `signInWithApple()`                          | The identity token of Sign in with Apple, a JWT                        |
| `signInWithGoogle(iosClientId, webClientId)` | The ID token of Google, a JWT                                          |

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { authenticate, signInWithApple } from '@getcortexlabs/mavis-compiler/native'

const status = ref('Signed out')

async function withGitHub() {
  const back = await authenticate(
    'https://github.com/login/oauth/authorize?client_id=Iv1.example&redirect_uri=myapp://signed-in',
    'myapp',
  )
  status.value = back === null ? 'Cancelled' : 'Signed in'
}

async function withApple() {
  const token = await signInWithApple()
  status.value = token === null ? 'Cancelled' : 'Signed in with Apple'
}
</script>

<template>
  <Column>
    <Text :text="status" />
    <Button text="Sign in with GitHub" @click="withGitHub" />
    <Button text="Sign in with Apple" @click="withApple" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { signInWithGoogle } from '@getcortexlabs/mavis-compiler/native'

export default function SignIn() {
  const [status, setStatus] = useState('Signed out')

  async function withGoogle() {
    const token = await signInWithGoogle(
      '1234-ios.apps.googleusercontent.com',
      '1234-web.apps.googleusercontent.com',
    )
    setStatus(token === null ? 'Cancelled' : 'Signed in with Google')
  }

  return (
    <Column>
      <Text text={status} />
      <Button text="Sign in with Google" onClick={withGoogle} />
    </Column>
  )
}
```

```dart [Dart]
Future<void> withGitHub() async {
  final back = await authenticate('https://github.com/login/oauth/authorize?client_id=Iv1.example', 'myapp');
  status = back == null ? 'Cancelled' : 'Signed in';
}
```

:::

## A provider's page

`authenticate` opens the page in a browser session of the app and waits until the page goes to a link of `callbackScheme`, as `myapp://signed-in?code=…`. That link is what it gives, and the app or its server trades the code for a token. The scheme is written as a literal in lowercase: Android opens the app on it.

| Target          | What opens the page                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| iOS and macOS   | `ASWebAuthenticationSession`, after iOS asks whether the app may use the provider's site                       |
| Android         | A Custom Tab of the browser. The scheme opens the app again, and returning without it, with Back, gives `null` |
| Compose desktop | Nothing: it gives `null`                                                                                       |

## Apple

`signInWithApple` shows Apple's sheet. A build for iOS gives the app the Sign in with Apple capability, which makes it an Xcode project: it runs on a device signed by the `ios.team` of `mavis.json`, whose App ID has that capability. A simulator signs in with the Apple Account of its Settings. Android and the desktop with Compose give `null`, as Apple has no sign in for them; a server can offer Apple's web sign in through `authenticate`.

## Google

`signInWithGoogle` takes the two OAuth clients of a Google Cloud project: the iOS client, which iOS and macOS sign in with through Google's page, with PKCE, and the web client, which Android's Credential Manager gives the token for, with the accounts of the device. The token's audience is the iOS client on Apple's systems and the web client on Android, so the server accepts both. The desktop with Compose gives `null`.
