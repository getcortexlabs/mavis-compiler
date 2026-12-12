---
title: 'Recusas'
description: 'O que não pode ser traduzido é nomeado, com arquivo, linha e coluna, e nada é escrito.'
---

# Recusas

Quando o Mavis Compiler encontra código que ainda não traduz, o build para ali:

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
    <Text :text="`Visits: ${visits}`" letterSpacing="2" />
    <Button text="Visit" @click="visit" />
  </Stack>
</template>
```

```
src/Profile.vue:7:18: error: Math.min is not supported yet [unsupported-expression]
src/Profile.vue:13:39: error: letterSpacing is not supported on Text yet [unknown-attribute]
```

Um build relata todas as recusas de um componente, e nenhum arquivo é escrito para ele. Um atributo que o Mavis Compiler não conhece é recusado como qualquer outro código. Ele nunca é descartado, porque uma view que perde o espaçamento entre letras em silêncio é uma view diferente.
