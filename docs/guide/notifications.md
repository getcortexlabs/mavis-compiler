---
title: 'Local notifications'
description: 'scheduleNotification shows a notification later, even with the app closed, and opens its link in the app when it is tapped; cancelNotification takes one back.'
---

# Local notifications

`scheduleNotification` shows a notification some seconds from now, even when the app is closed by then. It asks the person to allow notifications the first time, and gives whether the notification was scheduled. One scheduled with the same id replaces the one before it. `cancelNotification` takes back one that has not shown yet.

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

| Argument  | What it is                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| `id`      | Names the notification, to replace or cancel it                                                                |
| `title`   | Its title                                                                                                      |
| `body`    | Its text                                                                                                       |
| `seconds` | How long from now it shows                                                                                     |
| `link`    | Optional: the link [`onLink`](/guide/links) is given when the notification is tapped, as a push notification's |

Tapping a notification opens the app, whether it is open, in the background or closed. [Background refresh](/guide/background) schedules one from work that the system runs with the app closed. A notification that comes while the app is open shows as a banner on iOS, and in the notification shade on Android.

| Target          | What schedules it                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS and macOS   | `UNUserNotificationCenter`, with a time interval trigger                                                                                                    |
| Android         | WorkManager, which keeps it past a restart of the device. A device that sleeps may show it a few minutes late; Android 13 and later ask for leave to notify |
| Compose desktop | None: `scheduleNotification` gives `false`                                                                                                                  |
