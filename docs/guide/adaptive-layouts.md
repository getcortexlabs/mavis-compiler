---
title: 'Adaptive layouts'
description: 'windowWidth gives the width of the window, so a view shows a list beside its detail on an iPad, a tablet or a desktop, and stacks them on a phone.'
---

# Adaptive layouts

`windowWidth()` gives the width of the window the app shows, in points on iOS and macOS and in dp on Android. A view or a computed value that reads it shows again as it changes: an iPad turns, shares its screen with another app, or a desktop window is resized.

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'
import { windowWidth } from '@getcortexlabs/mavis-compiler/native'

const chosen = ref('Welcome')
const wide = computed(() => windowWidth() >= 700)
</script>

<template>
  <Row v-if="wide">
    <MailList class="list" @choose="chosen = $event" />
    <MailDetail :subject="chosen" />
  </Row>
  <MailList v-else @choose="chosen = $event" />
</template>
```

It is a built-in, so React and Dart read it too, and it gives its result at once, with no `await`. Only an app that reads it measures its window.

| Width       | Is                                                                 |
| ----------- | ------------------------------------------------------------------ |
| Under 600   | A phone held upright, or an iPad shared with a wider app           |
| 600 to 840  | A phone turned, a small tablet, an iPad upright beside another app |
| 840 or more | An iPad or a tablet turned, a desktop window                       |

These are the window size classes of Android, which an iPad fits too: its narrowest window shared with another app is under 600, and an 11-inch iPad upright is 820.

## How each target measures

| Target                      | What measures                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------- |
| iOS and macOS               | `onGeometryChange` at the root of the app, kept in an `@Observable` that views read |
| Android and Compose desktop | `BoxWithConstraints` at the root of the app, kept in a `mutableDoubleStateOf`       |

The width is that of the views of the app, inside the safe area of the screen.
