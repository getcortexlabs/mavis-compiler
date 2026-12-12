---
title: 'Relatórios de crash com o Sentry'
description: 'Um DSN do Sentry no mavis.json envia crashes e reportError a um projeto do Sentry, a partir de iOS, macOS, Android e desktop.'
---

# Relatórios de crash com o Sentry

Quando o `mavis.json` nomeia um projeto do Sentry, o app envia a ele seus crashes, com a stack e o que o app fez antes, na próxima vez que abre. `reportError` envia um erro do próprio app.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "sentry": { "dsn": "https://key@o1.ingest.sentry.io/2", "environment": "production" }
}
```

O DSN fica nas configurações do projeto no Sentry, em Client Keys. `environment` é opcional e distingue os builds que enviam, como `staging` e `production`.

```vue
<script setup lang="ts">
import { reportError } from '@rafaelaugusto/mavis-compiler/native'

async function pay() {
  try {
    await fetchJson<Receipt>('/pay', { method: 'POST', body: order })
  } catch (error) {
    reportError(`Paying failed: ${String(error)}`)
  }
}
</script>
```

`reportError` é uma função embutida em todos os frontends, também em React e Dart. Um build que a chama sem um `sentry` no `mavis.json` para e avisa.

| Destino         | O que envia                                                                           |
| --------------- | ------------------------------------------------------------------------------------- |
| iOS e macOS     | sentry-cocoa, um pacote Swift de que o app depende, iniciado quando o app inicia      |
| Android         | sentry-android, que inicia a partir do DSN no manifest, antes da primeira tela do app |
| Compose desktop | sentry-java, iniciado em `main`                                                       |

Os builds com `--watch` também enviam: dê a eles um `environment` próprio em um `mavis.json` de desenvolvimento, ou deixe o `sentry` de fora dele. Um build de debug do Android pode enviar para um Sentry no computador, em `http://key@10.0.2.2:9000/1`, como acessa [outros servidores no computador](/pt/guide/photos#a-server-on-your-computer).
