---
title: 'Login'
description: 'authenticate abre a página de um provedor OAuth e devolve o link que ele envia de volta; signInWithApple e signInWithGoogle devolvem o token que um servidor checa.'
---

# Login

Três funções embutidas de `@getcortexlabs/mavis-compiler/native` fazem o login de uma pessoa. Cada uma devolve um texto que o app envia ao seu servidor, que o checa, ou `null` quando a pessoa fecha o que abriu ou nada conseguiu fazer o login dela.

| Função embutida                              | Devolve                                                                    |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| `authenticate(url, callbackScheme)`          | O link que a página do provedor envia de volta ao scheme, com o seu `code` |
| `signInWithApple()`                          | O identity token do Sign in with Apple, um JWT                             |
| `signInWithGoogle(iosClientId, webClientId)` | O ID token do Google, um JWT                                               |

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

## A página de um provedor {#a-provider-s-page}

`authenticate` abre a página em uma sessão de navegador do app e espera até que a página vá para um link de `callbackScheme`, como `myapp://signed-in?code=…`. Esse link é o que ela devolve, e o app ou o seu servidor troca o code por um token. O scheme é escrito como um literal em minúsculas: o Android abre o app por ele.

| Destino         | O que abre a página                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| iOS e macOS     | `ASWebAuthenticationSession`, depois que o iOS pergunta se o app pode usar o site do provedor          |
| Android         | Uma Custom Tab do navegador. O scheme abre o app de novo, e voltar sem ele, com Voltar, devolve `null` |
| Compose desktop | Nada: devolve `null`                                                                                   |

## Apple {#apple}

`signInWithApple` mostra a folha da Apple. Um build para iOS dá ao app a capability Sign in with Apple, o que o torna um projeto Xcode: ele roda em um dispositivo assinado pelo `ios.team` de `mavis.json`, cujo App ID tem essa capability. Um simulador faz o login com a Conta Apple dos seus Ajustes. O Android e o desktop com Compose devolvem `null`, pois a Apple não tem login para eles; um servidor pode oferecer o login web da Apple por meio de `authenticate`.

## Google {#google}

`signInWithGoogle` recebe os dois clientes OAuth de um projeto do Google Cloud: o cliente iOS, com o qual o iOS e o macOS fazem o login pela página do Google, com PKCE, e o cliente web, para o qual o Credential Manager do Android entrega o token, com as contas do dispositivo. A audience do token é o cliente iOS nos sistemas da Apple e o cliente web no Android, então o servidor aceita os dois. O desktop com Compose devolve `null`.
