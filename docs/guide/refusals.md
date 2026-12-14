---
title: 'Refusals'
description: 'What cannot be translated is named, with its file, line and column, and nothing is written.'
---

# Refusals

When Mavis Compiler meets code it does not translate yet, the build stops there:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const visits = ref(0)

function visit() {
  visits.value = Math.min(visits.value + 1, 99)
}
</script>

<template>
  <Stack>
    <Text :text="`Visits: ${visits}`" textShadow="0 1 2 black" />
    <Button text="Visit" @click="visit" />
  </Stack>
</template>
```

```
src/Profile.vue:7:18: error: Math.min is not supported yet [unsupported-expression]
src/Profile.vue:13:39: error: textShadow is not supported on Text yet [unknown-attribute]
```

One build reports every refusal of a component, and no file is written for it. An attribute Mavis Compiler does not know is refused like any other code. It is never dropped, because a view that silently loses its text shadow is a different view.
