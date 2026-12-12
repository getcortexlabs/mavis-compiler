---
title: 'Transitions'
description: 'A <Transition> around a condition animates its views as they come and go, and pushed screens slide in on every target.'
---

# Transitions

A `<Transition>` around a condition animates the views of its branches as they come and go. Its `name` is how they do: `fade`, the default, `slide`, in from the leading edge and out to the trailing one, or `scale`. The views around it move to their new places as it changes.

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

SwiftUI gives each branch a `.transition` and animates it, and what holds it, as the condition changes:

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

Compose shows a branch alone with `AnimatedVisibility`, which also grows and shrinks the room it takes in a column or a row, and branches with an `else` with `AnimatedContent`:

```kotlin
AnimatedVisibility(
    visible = __mvState.open,
    enter = slideInHorizontally { -it } + fadeIn() + expandVertically(),
    exit = slideOutHorizontally { it } + fadeOut() + shrinkVertically(),
) {
    BasicText("Delivered on Monday")
}
```

A branch that is leaving is drawn until it has left. A branch that reads a value its condition narrowed, as `note` under `v-if="note !== null"`, is checked again in Compose, so it fades out empty rather than read a value that is gone.

## Screens

A screen pushed on a [`Navigation`](/guide/screens#opening-a-detail-screen) slides in from the trailing edge, and slides out when it is removed. SwiftUI does it in its `NavigationStack`. Compose keeps the screen that is leaving until it has slid out, and the screen under it comes back from the leading edge.

## What is refused

A `<Transition>` holds one condition: a `v-if` with its `v-else-if` and `v-else`, or one `cond && …` or `cond ? … : …` in JSX. A `name` other than `fade`, `slide` or `scale` is refused, since there is no stylesheet for it to name. `<TransitionGroup>`, which animates the elements of a list, is not supported yet.
