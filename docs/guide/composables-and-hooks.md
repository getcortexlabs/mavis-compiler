---
title: 'Composables and hooks'
description: 'A Vue composable or a React hook gives each component that calls it state of its own: each call is written out in the component, under the names it destructures.'
---

# Composables and hooks

A Vue composable or a React hook is a function of a `.ts` file whose name starts with `use`. In React it may also be declared in the `.tsx` file that calls it, and written as a constant, as `const useCounter = () => { … }`. It holds state of its own for each component that calls it, so each call is written out where it is made. What it declares becomes the component's own, under the names the component destructures, and what it keeps to itself is named after the composable:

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

Each call takes the values it is given: `start` and `step` become `10` and `1` in the first, and `0` and `5` in the second. The watcher of each call watches its own count. A composable can call another composable, and whatever it does not give back gets a name of its own for each call.

## A React hook

A hook declares `useState`, `useMemo`, `useRef`, `useEffect` and functions, and gives back an object or an array:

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

## What is refused

What a composable or a hook gives is destructured by name, or by position for an array: `const counter = useCounter()` read as `counter.count` is refused. A composable declares refs, computed values, functions and watchers, and its last statement returns the names it gives, as in `return { count, increment }`. A parameter is given a value by each call, or has a default.
