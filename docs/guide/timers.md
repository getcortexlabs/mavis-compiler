# Timers and lifecycle

`setTimeout`, `setInterval`, `clearTimeout` and `clearInterval` work as they do in a browser, and an async function waits with `await new Promise((resolve) => setTimeout(resolve, ms))`. Dart writes the same with `Timer`, `Timer.periodic`, `cancel()` and `Future.delayed`. A search that waits for typing to stop, a message that hides by itself, a clock and a poll are all timers.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const seconds = ref(0)
const query = ref('')
const pending = ref(0)
const clock = ref(0)

onMounted(() => {
  clock.value = setInterval(() => seconds.value++, 1000)
})

onUnmounted(() => clearInterval(clock.value))

function typed() {
  clearTimeout(pending.value)
  pending.value = setTimeout(search, 300)
}

function search() {
  query.value = 'searching'
}

async function later() {
  await new Promise((resolve) => setTimeout(resolve, 500))
  seconds.value = 0
}
</script>
```

```tsx [React]
import { useEffect, useRef, useState } from 'react'

export default function Clock() {
  const [seconds, setSeconds] = useState(0)
  const pending = useRef(0)

  useEffect(() => {
    const clock = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(clock)
  }, [])

  function typed() {
    clearTimeout(pending.current)
    pending.current = setTimeout(search, 300)
  }
  // …
}
```

```dart [Dart]
class Clock extends Component {
  int seconds = 0;
  Timer? pending;

  void typed() {
    pending?.cancel();
    pending = Timer(Duration(milliseconds: 300), search);
  }

  Future<void> later() async {
    await Future.delayed(Duration(milliseconds: 500));
    seconds = 0;
  }
  // …
}
```

:::

## What becomes of a timer

| Written                                   | SwiftUI                                | Compose                                 |
| ----------------------------------------- | -------------------------------------- | --------------------------------------- |
| `setTimeout(work, ms)`, `Timer(…)`        | A `Task` that sleeps, then runs `work` | A coroutine that `delay`s, then runs it |
| `setInterval(work, ms)`, `Timer.periodic` | The same, again and again              | The same, again and again               |
| `clearTimeout(id)`, `timer?.cancel()`     | Cancels the task                       | Cancels the job                         |
| `await new Promise(…setTimeout…)`         | `Task.sleep`                           | `delay`                                 |

What a timer runs runs on the main thread, where it can change state, call functions and await them. A timer gives back a number, which a state, a ref or a variable keeps to stop it with. A failure in what it runs is written to the log, and the timer goes on.

A timer belongs to the component that starts it, and stops when the component leaves the screen: SwiftUI lets go of the view's state, and Compose ends the scope of the composable. So an interval does not go on in a screen that was closed, and a cleanup that only stops timers has nothing left to do. `onUnmounted`, `onBeforeUnmount` and the cleanup of an effect that runs once (`[]`) are accepted when they only stop timers; any other cleanup is refused.

## onMounted

`onMounted` runs once the component is on the screen, as an effect of React with `[]` does. It can be async, and it then goes on by itself while the component is shown. Dart runs the same from a watcher with `immediate: true`.
