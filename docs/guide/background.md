---
title: 'Background refresh'
description: 'onBackgroundRefresh runs an async function when the system wakes the app in the background: a background refresh task on iOS and periodic work of WorkManager on Android.'
---

# Background refresh

`onBackgroundRefresh` gives what the app does when the system wakes it in the background, every so many minutes at the earliest: fetching what is new, keeping it in a store, and telling the person with a [notification](/guide/notifications). The component the app opens on calls it, once.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { onBackgroundRefresh } from '@getcortexlabs/mavis-compiler/background'
import { scheduleNotification } from '@getcortexlabs/mavis-compiler/native'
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
import { onBackgroundRefresh } from '@getcortexlabs/mavis-compiler/background'
import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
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

In Dart, `onBackgroundRefresh` is registered in `observe`, with an async method of the component.

It takes how often, in minutes, and an async function with no parameters, or the name of a function of the component. What it runs has no screen, so it reads and changes [stores](/guide/stores), calls functions of `.ts` files and natives, and leaves the state of components alone. A notification it schedules shows when the person has allowed notifications before, in the app: in the background nothing is asked.

## What it becomes

| Platform | What runs it                                                                                                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | A background app refresh task, `.backgroundTask(.appRefresh(…))` of SwiftUI, scheduled with `BGTaskScheduler` when the app goes to the background. `BGTaskSchedulerPermittedIdentifiers` and the `fetch` background mode are written for it. |
| Android  | Periodic work of WorkManager, a `CoroutineWorker` enqueued when the app opens, which runs even after the app is closed.                                                                                                                      |
| Desktop  | Nothing: a Mac or desktop app runs while it is open.                                                                                                                                                                                         |

The minutes are the earliest the system runs it again, not a promise. iOS decides when, by how much the person uses the app, and does not run it when the person turns Background App Refresh off or closes the app from the app switcher. Android runs it every 15 minutes at the most often, so fewer minutes are refused, and puts it off while the battery saver is on.

## Trying it

On Android, run the work at once with `adb shell cmd jobscheduler run -f -n androidx.work.systemjobscheduler <identifier> <job>`, with the job that `adb shell dumpsys jobscheduler` lists for the app, once its minutes have passed. On iOS, pause the app in Xcode's debugger on a device and run `e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"<identifier>.refresh"]`, then continue.
