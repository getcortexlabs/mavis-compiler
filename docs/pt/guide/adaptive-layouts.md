---
title: 'Layouts adaptativos'
description: 'windowWidth informa a largura da janela, para que uma view mostre a lista ao lado do detalhe em um iPad, um tablet ou um desktop, e empilhe os dois em um celular.'
---

# Layouts adaptativos

`windowWidth()` informa a largura da janela que o app mostra, em pontos no iOS e no macOS e em dp no Android. Uma view ou um valor computado que a lê é exibido de novo quando ela muda: um iPad é girado, divide a tela com outro app, ou a janela de um desktop é redimensionada.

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

Ela é uma função embutida, então React e Dart também a leem, e ela devolve o resultado na hora, sem `await`. Só um app que a lê mede a própria janela.

| Largura      | É                                                                         |
| ------------ | ------------------------------------------------------------------------- |
| Menos de 600 | Um celular em pé, ou um iPad dividindo a tela com um app mais largo       |
| De 600 a 840 | Um celular deitado, um tablet pequeno, um iPad em pé ao lado de outro app |
| 840 ou mais  | Um iPad ou um tablet deitado, uma janela de desktop                       |

Essas são as classes de tamanho de janela do Android, que um iPad também segue: a janela mais estreita dele, dividida com outro app, tem menos de 600, e um iPad de 11 polegadas em pé tem 820.

## Como cada alvo mede {#how-each-target-measures}

| Alvo                      | O que mede                                                                        |
| ------------------------- | --------------------------------------------------------------------------------- |
| iOS e macOS               | `onGeometryChange` na raiz do app, guardado em um `@Observable` que as views leem |
| Android e Compose desktop | `BoxWithConstraints` na raiz do app, guardado em um `mutableDoubleStateOf`        |

A largura é a das views do app, dentro da área segura da tela.
