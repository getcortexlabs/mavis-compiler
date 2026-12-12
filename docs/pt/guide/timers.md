# Timers e ciclo de vida

`setTimeout`, `setInterval`, `clearTimeout` e `clearInterval` funcionam como em um navegador, e uma função assíncrona espera com `await new Promise((resolve) => setTimeout(resolve, ms))`. O Dart escreve o mesmo com `Timer`, `Timer.periodic`, `cancel()` e `Future.delayed`. Uma busca que espera a digitação parar, uma mensagem que se esconde sozinha, um relógio e um polling são todos timers.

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

## No que um timer se transforma {#what-becomes-of-a-timer}

| Escrito                                   | SwiftUI                                   | Compose                                      |
| ----------------------------------------- | ----------------------------------------- | -------------------------------------------- |
| `setTimeout(work, ms)`, `Timer(…)`        | Uma `Task` que dorme e depois roda `work` | Uma corrotina que dá `delay` e depois a roda |
| `setInterval(work, ms)`, `Timer.periodic` | O mesmo, repetidamente                    | O mesmo, repetidamente                       |
| `clearTimeout(id)`, `timer?.cancel()`     | Cancela a task                            | Cancela o job                                |
| `await new Promise(…setTimeout…)`         | `Task.sleep`                              | `delay`                                      |

O que um timer executa roda na thread principal, onde pode alterar estado, chamar funções e esperá-las. Um timer devolve um número, que um estado, um ref ou uma variável guarda para poder pará-lo. Uma falha no que ele executa é escrita no log, e o timer continua.

Um timer pertence ao componente que o inicia e para quando o componente sai da tela: o SwiftUI libera o estado da view, e o Compose encerra o escopo do composable. Assim, um intervalo não continua em uma tela que foi fechada, e uma limpeza que só para timers não tem mais nada a fazer. `onUnmounted`, `onBeforeUnmount` e a limpeza de um efeito que roda uma única vez (`[]`) são aceitos quando só param timers; qualquer outra limpeza é recusada.

## onMounted {#onmounted}

`onMounted` roda quando o componente está na tela, como um efeito do React com `[]`. Ele pode ser assíncrono e, nesse caso, segue sozinho enquanto o componente é mostrado. O Dart faz o mesmo a partir de um watcher com `immediate: true`.
