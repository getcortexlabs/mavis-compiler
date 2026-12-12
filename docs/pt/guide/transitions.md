---
title: 'Transições'
description: 'Um <Transition> em torno de uma condição anima suas views enquanto entram e saem, e as telas empilhadas deslizam para dentro em todos os targets.'
---

# Transições

Um `<Transition>` em torno de uma condição anima as views dos seus ramos enquanto entram e saem. O `name` define como: `fade`, o padrão, `slide`, entrando pela borda inicial e saindo pela final, ou `scale`. As views ao redor se movem para os novos lugares conforme ele muda.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
const step = ref(0)
</script>

<template>
  <Column>
    <Button text="Details" @click="open = !open" />
    <Transition name="slide">
      <Text v-if="open" text="Delivered on Monday" />
    </Transition>
    <Transition name="scale">
      <Text v-if="step === 0" text="First" />
      <Text v-else-if="step === 1" text="Second" />
      <Text v-else text="Done" />
    </Transition>
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Button, Column, Text, Transition } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Order() {
  const [open, setOpen] = useState(false)
  return (
    <Column>
      <Button onClick={() => setOpen(!open)}>Details</Button>
      <Transition name="fade">
        {open ? <Text>Delivered on Monday</Text> : <Text>On its way</Text>}
      </Transition>
    </Column>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Order extends Component {
  bool open = false;

  @override
  View build() => Column(children: [
    Button('Details', onClick: () => open = !open),
    Transition(name: 'fade', children: [
      if (open) Text('Delivered on Monday') else Text('On its way'),
    ]),
  ]);
}
```

:::

O SwiftUI dá a cada ramo um `.transition` e o anima, junto com o que o contém, conforme a condição muda:

```swift
Group {
    if open {
        Group {
            Text(verbatim: "Delivered on Monday")
        }
        .transition(.slide.combined(with: .opacity))
    }
}
.animation(.default, value: open)
```

O Compose mostra um ramo sozinho com `AnimatedVisibility`, que também aumenta e diminui o espaço que ele ocupa em uma coluna ou em uma linha, e mostra ramos com um `else` com `AnimatedContent`:

```kotlin
AnimatedVisibility(
    visible = __mvState.open,
    enter = slideInHorizontally { -it } + fadeIn() + expandVertically(),
    exit = slideOutHorizontally { it } + fadeOut() + shrinkVertically(),
) {
    BasicText("Delivered on Monday")
}
```

Um ramo que está saindo continua sendo desenhado até terminar de sair. Um ramo que lê um valor que sua condição refinou, como `note` sob `v-if="note !== null"`, é checado de novo no Compose, então ele some com o fade vazio em vez de ler um valor que já não existe.

## Telas {#screens}

Uma tela empilhada em uma [`Navigation`](/pt/guide/screens#opening-a-detail-screen) desliza para dentro pela borda final e desliza para fora quando é removida. O SwiftUI faz isso na sua `NavigationStack`. O Compose mantém a tela que está saindo até que ela termine de deslizar para fora, e a tela de baixo volta pela borda inicial.

## O que é recusado {#what-is-refused}

Um `<Transition>` contém uma condição: um `v-if` com seus `v-else-if` e `v-else`, ou um único `cond && …` ou `cond ? … : …` no JSX. Um `name` diferente de `fade`, `slide` ou `scale` é recusado, já que não há folha de estilo para ele nomear. `<TransitionGroup>`, que anima os elementos de uma lista, ainda não tem suporte.
