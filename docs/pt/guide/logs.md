---
title: 'Logs e crashes'
description: 'console.log escreve no log unificado no iOS e no Logcat no Android, e --run mostra o que o app registra e onde ele quebrou no seu código-fonte.'
---

# Logs e crashes

`console.log` e seus níveis escrevem no log da plataforma: o log unificado no iOS e no Mac, que o Xcode e o Console mostram, e o Logcat no Android. Um app Compose Desktop escreve na saída padrão, e seus avisos e erros na saída de erro padrão. Cada linha é guardada com o nome do componente em que foi escrita. No Dart, `print` escreve como `console.log`.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'

interface Item {
  id: number
  title: string
}

const items = ref<Item[]>([{ id: 1, title: 'Tea' }])

function add() {
  items.value.push({ id: 2, title: 'Cake' })
  console.log('items', items.value.length, items.value)
}
</script>
```

```tsx [React]
import { useState } from 'react'

export default function Shop() {
  const [items, setItems] = useState([{ id: 1, title: 'Tea' }])
  function add() {
    setItems([...items, { id: 2, title: 'Cake' }])
    console.log('items', items.length, items)
  }
  // …
}
```

```dart [Dart]
class Shop extends Component {
  List<Item> items = [Item(id: 1, title: 'Tea')];

  void add() {
    items.add(Item(id: 2, title: 'Cake'));
    print('items ${items.length}');
  }
  // …
}
```

:::

Cada valor é escrito como o console do JavaScript o escreve, com um espaço entre os valores: o texto como ele é, e um objeto, um array ou um record com seu texto entre aspas. Uma data é escrita em ISO 8601, e um valor que falta é escrito como `null`:

```text
[Shop] items 2 [{ id: 1, title: 'Tea' }, { id: 2, title: 'Cake' }]
```

| Chamada                        | iOS e Mac                          | Android |
| ------------------------------ | ---------------------------------- | ------- |
| `console.debug`                | debug                              | `Log.d` |
| `console.log` e `console.info` | notice e info                      | `Log.i` |
| `console.warn`                 | error, com o texto após `warning:` | `Log.w` |
| `console.error`                | error                              | `Log.e` |

O log da Apple não tem um nível para avisos, então um aviso é um erro cujo texto começa com `warning:`. No Android, cada linha fica sob a tag `Mavis`, depois do nome do seu componente entre colchetes: `adb logcat -s Mavis` mostra só elas, e `tag:Mavis` no Android Studio também. Outros métodos de `console`, como `console.table`, são recusados, assim como uma lista de valores com spread.

## No terminal {#in-the-terminal}

`build --watch --run` mostra o que o app registra no terminal em que ele roda, desde o momento em que abre até o Ctrl+C. Cada build que abre o app de novo mostra o log do novo.

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/App.vue --app Shop --out ios --watch --run
```

Quando o app quebra, o terminal diz por quê, e cada ponto de um arquivo gerado é seguido do código-fonte a partir do qual ele foi escrito:

```text
[Shop] items 2 [{ id: 1, title: 'Tea' }, { id: 2, title: 'Cake' }]
crash: Shop.swift:40 in src/Shop.vue: Fatal error: Unexpectedly found nil while unwrapping an Optional value
```

No Android, o crash mostra apenas os frames do código do próprio app:

```text
crash: java.lang.NullPointerException
	at com.example.shop.ui.ShopState.add(Shop.kt:47 in src/Shop.vue)
```

Um erro que uma função `async` lança e que ninguém captura não para o app: ele é registrado como erro, com sua mensagem no iOS e seu stack trace no Android.
