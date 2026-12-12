---
title: 'Atualização em segundo plano'
description: 'onBackgroundRefresh executa uma função assíncrona quando o sistema acorda o app em segundo plano: uma tarefa de atualização em segundo plano no iOS e o trabalho periódico do WorkManager no Android.'
---

# Atualização em segundo plano

`onBackgroundRefresh` define o que o app faz quando o sistema o acorda em segundo plano, de tantos em tantos minutos no mínimo: buscar o que há de novo, guardar em um store e avisar a pessoa com uma [notificação](/pt/guide/notifications). O componente em que o app abre a chama, uma única vez.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { onBackgroundRefresh } from '@rafaelaugusto/mavis-compiler/background'
import { scheduleNotification } from '@rafaelaugusto/mavis-compiler/native'
import { refresh, unread } from './inbox'

onBackgroundRefresh(30, async () => {
  await refresh()
  if (unread.value > 0) await scheduleNotification('unread', 'Inbox', `${unread.value} new`, 1)
})
</script>

<template>
  <Text :text="`${unread} unread`" />
</template>
```

```tsx [React]
import { onBackgroundRefresh } from '@rafaelaugusto/mavis-compiler/background'
import { Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { useInboxStore } from './inbox'

export default function App() {
  const { unread, refresh } = useInboxStore()
  onBackgroundRefresh(30, () => refresh())
  return <Text>{unread + ' unread'}</Text>
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Inbox extends Component {
  Future<void> remind() async {
    await scheduleNotification('inbox', 'Inbox', 'See what is new', 1);
  }

  @override
  void observe() {
    onBackgroundRefresh(30, remind);
  }

  @override
  View build() => Text('Inbox');
}
```

:::

No Dart, `onBackgroundRefresh` é registrada em `observe`, com um método assíncrono do componente.

Ela recebe a frequência, em minutos, e uma função assíncrona sem parâmetros, ou o nome de uma função do componente. O que ela executa não tem tela. Por isso lê e altera [stores](/pt/guide/stores), chama funções de arquivos `.ts` e funções nativas, e deixa o estado dos componentes em paz. Uma notificação agendada aparece se a pessoa já permitiu notificações antes, dentro do app: em segundo plano nada é perguntado.

## O que ela se torna {#what-it-becomes}

| Plataforma | O que a executa                                                                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS        | Uma tarefa de atualização do app em segundo plano, `.backgroundTask(.appRefresh(…))` do SwiftUI, agendada com `BGTaskScheduler` quando o app vai para segundo plano. `BGTaskSchedulerPermittedIdentifiers` e o modo de segundo plano `fetch` são escritos para ela. |
| Android    | Trabalho periódico do WorkManager, um `CoroutineWorker` enfileirado quando o app abre, que roda até depois de o app ser fechado.                                                                                                                                    |
| Desktop    | Nada: um app de Mac ou de desktop roda enquanto está aberto.                                                                                                                                                                                                        |

Os minutos são o mais cedo que o sistema executa de novo, não uma promessa. O iOS decide quando, conforme o quanto a pessoa usa o app, e não executa se a pessoa desligar a Atualização em Segundo Plano ou fechar o app pelo seletor de apps. O Android executa no máximo a cada 15 minutos, então valores menores são recusados, e adia a execução enquanto a economia de bateria está ligada.

## Testando {#trying-it}

No Android, execute o trabalho na hora com `adb shell cmd jobscheduler run -f -n androidx.work.systemjobscheduler <identifier> <job>`, com o job que `adb shell dumpsys jobscheduler` lista para o app, depois que os minutos passarem. No iOS, pause o app no depurador do Xcode em um dispositivo e execute `e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"<identifier>.refresh"]`, depois continue.
