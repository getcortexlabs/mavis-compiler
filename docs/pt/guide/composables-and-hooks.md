---
title: 'Composables e hooks'
description: 'Um composable do Vue ou um hook do React dá a cada componente que o chama um estado próprio: cada chamada é escrita por extenso no componente, com os nomes que ele desestrutura.'
---

# Composables e hooks

Um composable do Vue ou um hook do React é uma função de um arquivo `.ts` cujo nome começa com `use`. No React, ele também pode ser declarado no arquivo `.tsx` que o chama e escrito como constante, como `const useCounter = () => { … }`. Ele guarda um estado próprio para cada componente que o chama, então cada chamada é escrita por extenso no lugar em que é feita. O que ele declara passa a ser do próprio componente, com os nomes que o componente desestrutura, e o que ele guarda só para si recebe um nome derivado do composable:

```ts [useCounter.ts]
import { computed, ref, watch } from 'vue'

export function useCounter(start: number, step = 1) {
  const count = ref(start)
  const changes = ref(0)
  const double = computed(() => count.value * 2)

  function increment() {
    count.value += step
  }

  watch(count, () => {
    changes.value++
  })

  return { count, double, increment }
}
```

```vue [App.vue]
<script setup lang="ts">
import { useCounter } from './useCounter'

const { count, double, increment } = useCounter(10)
const { count: laps, increment: lap } = useCounter(0, 5)
</script>

<template>
  <Text :text="'Count ' + count + ', double ' + double + ', laps ' + laps" />
  <Button text="Add" @click="increment" />
  <Button text="Lap" @click="lap" />
</template>
```

```swift
@State private var count: Int = 10
@State private var counterChanges: Int = 0
@State private var laps: Int = 0
@State private var counterChanges2: Int = 0

private var double: Int {
    count * 2
}

private func increment() {
    count += 1
}

private func lap() {
    laps += 5
}
```

Cada chamada recebe os valores que lhe são dados: `start` e `step` viram `10` e `1` na primeira, e `0` e `5` na segunda. O watcher de cada chamada observa a sua própria contagem. Um composable pode chamar outro composable, e tudo o que ele não devolve ganha um nome próprio em cada chamada.

## Um hook do React {#a-react-hook}

Um hook declara `useState`, `useMemo`, `useRef`, `useEffect` e funções, e devolve um objeto ou um array:

```ts [useToggle.ts]
import { useState } from 'react'

export function useToggle(initial: boolean) {
  const [on, setOn] = useState(initial)

  function toggle() {
    setOn(!on)
  }

  return [on, toggle] as const
}
```

```tsx
const [on, toggle] = useToggle(true)
const { count: laps, increment: lap } = useCounter(0, 5)
```

## O que é recusado {#what-is-refused}

O que um composable ou um hook devolve é desestruturado pelo nome, ou pela posição no caso de um array: `const counter = useCounter()` lido como `counter.count` é recusado. Um composable declara refs, valores computados, funções e watchers, e sua última instrução devolve os nomes que ele entrega, como em `return { count, increment }`. Cada parâmetro recebe um valor em cada chamada, ou tem um valor padrão.
