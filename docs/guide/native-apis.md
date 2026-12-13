# Device APIs

Links, sharing, the clipboard, haptics, biometrics, the place of the device, toasts and announcements are functions of `@rafaelaugusto/mavis-compiler/native`, which Dart has in `package:mavis_compiler/mavis_compiler.dart`. Each is written for every target: no native code, and no permission to declare by hand.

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
} from '@rafaelaugusto/mavis-compiler/native'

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

| Function                        | What it does                                                                                 | iOS and macOS                            | Android                           | Desktop (Compose)       |
| ------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------- | ----------------------- |
| `openUrl(url)`                  | Opens a link in the app that handles it. Resolves whether it opened                          | `UIApplication.open`, `NSWorkspace.open` | An `ACTION_VIEW` intent           | The browser             |
| `share(text)`                   | Offers a text to share                                                                       | The share sheet                          | The share chooser                 | Copies it               |
| `copyToClipboard(text)`         | Puts a text on the clipboard                                                                 | `UIPasteboard`, `NSPasteboard`           | `ClipboardManager`                | The system clipboard    |
| `readClipboard()`               | Resolves the text on the clipboard, or null                                                  | The same                                 | The same                          | The same                |
| `haptic(kind)`                  | A tap that is felt: `light`, `medium`, `heavy`, `success`, `warning`, `error` or `selection` | The feedback generators                  | `performHapticFeedback`           | Nothing                 |
| `confirmWithBiometrics(reason)` | Asks the person to show it is them. Resolves whether they did                                | Face ID, Touch ID or the passcode        | `BiometricPrompt`, from Android 9 | Resolves `false`        |
| `currentLocation(reason)`       | Resolves `[latitude, longitude]` once the person allows it, or null                          | Core Location, while the app is in use   | The location services             | Resolves `null`         |
| `showToast(message)`            | Shows a short message over the app, which goes away by itself                                | A capsule at the bottom of the window    | A `Toast`                         | A capsule in the window |
| `announce(message)`             | Has VoiceOver or TalkBack read a message out, when one is on                                 | `AccessibilityNotification.Announcement` | `announceForAccessibility`        | Nothing                 |

`currentLocation` and `confirmWithBiometrics` are awaited in an async function, and their reason is a literal: it is what iOS shows when it asks, and the build writes it in the app with the permission that Android asks for.

## Toasts

`showToast` shows one message at a time: a new one takes the place of the last. On Android it is the toast of the platform; iOS, macOS and a desktop show it at the bottom of the window for two and a half seconds.
