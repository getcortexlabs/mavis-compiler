# APIs do dispositivo

Links, compartilhamento, área de transferência, haptics, biometria, a localização do dispositivo, toasts e anúncios são funções de `@getcortexlabs/mavis-compiler/native`, que o Dart tem em `package:mavis_compiler/mavis_compiler.dart`. Cada uma é escrita para todos os destinos: sem código nativo e sem permissão para declarar à mão.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import {
  confirmWithBiometrics,
  copyToClipboard,
  currentLocation,
  haptic,
  openUrl,
  share,
  showToast,
} from '@getcortexlabs/mavis-compiler/native'

const where = ref('')

async function locate() {
  const place = await currentLocation('Finds the stores near you')
  if (place) where.value = `${place[0] ?? 0}, ${place[1] ?? 0}`
}

async function unlock() {
  const passed = await confirmWithBiometrics('Shows your balance')
  haptic(passed ? 'success' : 'error')
}

function copy() {
  copyToClipboard(where.value)
  showToast('Copied')
}
</script>

<template>
  <Button @click="locate">Find me</Button>
  <Button @click="share(where)">Share</Button>
  <Button @click="openUrl('https://example.com')">Open the site</Button>
</template>
```

```dart [Dart]
Future<void> locate() async {
  final place = await currentLocation('Finds the stores near you');
  if (place != null) where = '${numberText(place[0])}, ${numberText(place[1])}';
}

Future<void> unlock() async {
  final passed = await confirmWithBiometrics('Shows your balance');
  haptic(passed ? 'success' : 'error');
}

void copy() {
  copyToClipboard(where);
  showToast('Copied');
}
```

:::

| Função                          | O que faz                                                                                       | iOS e macOS                               | Android                                  | Desktop (Compose)                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------- | ---------------------------------- |
| `openUrl(url)`                  | Abre um link no app que o trata. Resolve se ele abriu                                           | `UIApplication.open`, `NSWorkspace.open`  | Um intent `ACTION_VIEW`                  | O navegador                        |
| `share(text)`                   | Oferece um texto para compartilhar                                                              | A folha de compartilhamento               | O seletor de compartilhamento            | Copia o texto                      |
| `copyToClipboard(text)`         | Coloca um texto na área de transferência                                                        | `UIPasteboard`, `NSPasteboard`            | `ClipboardManager`                       | A área de transferência do sistema |
| `readClipboard()`               | Resolve o texto da área de transferência, ou null                                               | O mesmo                                   | O mesmo                                  | O mesmo                            |
| `haptic(kind)`                  | Um toque que se sente: `light`, `medium`, `heavy`, `success`, `warning`, `error` ou `selection` | Os geradores de feedback                  | `performHapticFeedback`                  | Nada                               |
| `confirmWithBiometrics(reason)` | Pede que a pessoa mostre que é ela. Resolve se ela mostrou                                      | Face ID, Touch ID ou o código de acesso   | `BiometricPrompt`, a partir do Android 9 | Resolve `false`                    |
| `currentLocation(reason)`       | Resolve `[latitude, longitude]` depois que a pessoa permite, ou null                            | Core Location, enquanto o app está em uso | Os serviços de localização               | Resolve `null`                     |
| `showToast(message)`            | Mostra uma mensagem curta sobre o app, que some sozinha                                         | Uma cápsula na parte de baixo da janela   | Um `Toast`                               | Uma cápsula na janela              |
| `announce(message)`             | Faz o VoiceOver ou o TalkBack ler uma mensagem, quando um deles está ligado                     | `AccessibilityNotification.Announcement`  | `announceForAccessibility`               | Nada                               |

`currentLocation` e `confirmWithBiometrics` recebem `await` em uma função assíncrona, e o motivo delas é um literal: é o que o iOS mostra quando pergunta, e o build o escreve no app junto com a permissão que o Android pede.

## Toasts {#toasts}

`showToast` mostra uma mensagem por vez: uma nova toma o lugar da última. No Android é o toast da plataforma; o iOS, o macOS e o desktop o mostram na parte de baixo da janela por dois segundos e meio.
