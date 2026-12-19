---
title: 'Notificações locais'
description: 'scheduleNotification mostra uma notificação mais tarde, mesmo com o app fechado, e abre o link dela no app quando é tocada; cancelNotification desfaz uma agendada.'
---

# Notificações locais

`scheduleNotification` mostra uma notificação daqui a alguns segundos, mesmo que o app já esteja fechado até lá. Na primeira vez, ela pede à pessoa que permita notificações, e devolve se a notificação foi agendada. Uma agendada com o mesmo id substitui a anterior. `cancelNotification` desfaz uma que ainda não foi mostrada.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { onLink } from '@getcortexlabs/mavis-compiler/links'
import { cancelNotification, scheduleNotification } from '@getcortexlabs/mavis-compiler/native'

const status = ref('')

onLink((url) => {
  status.value = `Opened ${url}`
})

async function remind() {
  const scheduled = await scheduleNotification(
    'tea',
    'Tea is ready',
    'Your tea has steeped',
    180,
    'tea://cup/green',
  )
  status.value = scheduled ? 'In three minutes' : 'Notifications are off'
}

function forget() {
  cancelNotification('tea')
}
</script>

<template>
  <Column>
    <Text :text="status" />
    <Button text="Remind me" @click="remind" />
    <Button text="Forget it" @click="forget" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { cancelNotification, scheduleNotification } from '@getcortexlabs/mavis-compiler/native'

export default function Tea() {
  const [status, setStatus] = useState('')

  async function remind() {
    const scheduled = await scheduleNotification('tea', 'Tea is ready', 'Steeped', 180)
    setStatus(scheduled ? 'In three minutes' : 'Notifications are off')
  }

  return (
    <Column>
      <Text text={status} />
      <Button text="Remind me" onClick={remind} />
      <Button text="Forget it" onClick={() => cancelNotification('tea')} />
    </Column>
  )
}
```

```dart [Dart]
Future<void> remind() async {
  final scheduled = await scheduleNotification('tea', 'Tea is ready', 'Steeped', 180);
  status = scheduled ? 'In three minutes' : 'Notifications are off';
}
```

:::

| Argumento | O que é                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`      | Dá nome à notificação, para substituí-la ou cancelá-la                                                                |
| `title`   | O título dela                                                                                                         |
| `body`    | O texto dela                                                                                                          |
| `seconds` | Em quantos segundos, a partir de agora, ela aparece                                                                   |
| `link`    | Opcional: o link que [`onLink`](/pt/guide/links) recebe quando a notificação é tocada, como o de uma notificação push |

Tocar em uma notificação abre o app, esteja ele aberto, em segundo plano ou fechado. A [atualização em segundo plano](/pt/guide/background) agenda uma a partir de um trabalho que o sistema executa com o app fechado. Uma notificação que chega com o app aberto aparece como um banner no iOS e na central de notificações no Android.

| Alvo            | O que a agenda                                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS e macOS     | `UNUserNotificationCenter`, com um gatilho por intervalo de tempo                                                                                                                                 |
| Android         | WorkManager, que a mantém após a reinicialização do dispositivo. Um dispositivo em repouso pode mostrá-la com alguns minutos de atraso; o Android 13 e posteriores pedem permissão para notificar |
| Compose desktop | Nada: `scheduleNotification` devolve `false`                                                                                                                                                      |
