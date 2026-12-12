---
title: 'WebSockets'
description: 'Um WebSocket que uma tela mantém aberto enquanto é exibida, com as mensagens dele como eventos.'
---

# WebSockets

`<Socket>` mantém um WebSocket aberto enquanto a tela dele é exibida e o fecha quando a tela sai. Quando a conexão cai, ele abre de novo: um segundo depois no início, e até meio minuto depois conforme continua falhando. Ele fica dentro de uma `Screen`, como uma [`Request`](/pt/guide/http).

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'

const messages = ref<string[]>([])
const draft = ref('')
const outgoing = ref('')
const sends = ref(0)
const online = ref(false)
const problem = ref('')
const headers = computed((): Record<string, string> => ({ Authorization: 'Bearer token' }))

function send() {
  outgoing.value = draft.value
  sends.value++
  draft.value = ''
}
</script>

<template>
  <Screen>
    <Socket
      url="wss://chat.example.com/room"
      :headers="headers"
      :send="outgoing"
      :trigger="sends"
      @open="online = true"
      @message="(text) => messages.push(text)"
      @close="online = false"
      @error="(message) => (problem = message)"
    />
    <Column>
      <Text :text="online ? 'Online' : 'Connecting'" />
      <Text v-for="message in messages" :key="message" :text="message" />
      <Input v-model="draft" placeholder="Message" />
      <Button text="Send" @click="send" />
    </Column>
  </Screen>
</template>
```

| Atributo ou evento | O que é                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `url`              | Uma URL `ws://` ou `wss://`. Quando ela muda, o socket abre na nova                                         |
| `headers`          | Um record de textos enviado quando ele abre, como um token `Authorization`                                  |
| `send`, `trigger`  | Envia o texto de `send` toda vez que `trigger` muda, como faz uma requisição de escrita                     |
| `@open`            | O socket está aberto                                                                                        |
| `@message`         | Chegou uma mensagem, com o texto dela                                                                       |
| `@close`           | Um socket aberto fechou; ele abre de novo sozinho                                                           |
| `@error`           | Algo deu errado, com o que foi: uma conexão que falhou, ou uma mensagem enviada enquanto ele estava fechado |

Uma mensagem é texto: uma que chega como bytes é lida como UTF-8. No React, os eventos são `onOpen`, `onMessage`, `onClose` e `onError`; no Dart, os mesmos nomes no `Socket`.

| Alvo            | O que o mantém aberto                                                  |
| --------------- | ---------------------------------------------------------------------- |
| SwiftUI         | `URLSessionWebSocketTask`, em um view modifier                         |
| Jetpack Compose | O `WebSocket` do OkHttp, em um composable, com ping a cada 30 segundos |

Um build de debug do Android alcança um servidor `ws://` no computador como alcança um [servidor HTTP](/pt/guide/photos#a-server-on-your-computer).
