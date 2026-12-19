---
title: 'Objetos e funções'
description: 'Uma interface vira uma classe observável, e uma função mantém seus parâmetros e seu resultado.'
---

# Objetos e funções

Uma `interface`, ou um `type` escrito como objeto, vira uma classe aninhada na view. Uma função mantém seus parâmetros e seu resultado:

```ts
interface Todo {
  id: number
  title: string
  done: boolean
}

const todos = ref<Todo[]>([])
const finished = ref(0)

function toggle(todo: Todo) {
  todo.done = !todo.done
  finished.value += todo.done ? 1 : -1
}

function summary(count: number): string {
  if (count === 0) return 'All done'
  return count === 1 ? '1 task left' : `${count} tasks left`
}
```

```swift
@Observable
final class Todo {
    var id: Int
    var title: String
    var done: Bool

    init(id: Int, title: String, done: Bool) {
        self.id = id
        self.title = title
        self.done = done
    }
}

@State private var todos: [Todo] = []
@State private var finished: Int = 0

private func toggle(_ todo: Todo) {
    todo.done = !todo.done
    finished += todo.done ? 1 : -1
}

private func summary(_ count: Int) -> String {
    if count == 0 {
        return "All done"
    }
    return count == 1 ? "1 task left" : "\(count) tasks left"
}
```

Ela é uma classe e não uma struct porque um objeto JavaScript é compartilhado por tudo o que o guarda: `toggle` altera o todo que a lista guarda, não uma cópia. Ela é `@Observable` para que uma view que leu `todo.done` seja desenhada de novo quando o valor mudar, que é o que um `ref` dá a um objeto no Vue. Cada linha que um `v-for` mostra para um array de objetos é uma view própria, então uma mudança em um objeto desenha de novo apenas a sua linha. `ref({ name: '' })` sem tipo escrito recebe uma classe com o nome do ref.

O TypeScript aceita um objeto para qualquer tipo que não peça mais do que ele tem. Uma classe só é aceita como ela mesma, então um objeto de uma interface onde outra é esperada é recusado. O mesmo vale para campos opcionais, métodos e uma interface que estende outra.

## Interfaces que os componentes compartilham {#interfaces-that-components-share}

Uma interface que vários componentes usam fica em um arquivo `.ts` que eles importam, e vira um arquivo Swift próprio em `Models/`, ao lado dos componentes em `Views/`:

```ts
// models.ts
export interface Message {
  id: number
  subject: string
  isRead: boolean
}
```

```vue
<script setup lang="ts">
import type { Message } from './models'

const props = defineProps<{ message: Message }>()
const emit = defineEmits<{ archive: [message: Message] }>()
</script>

<template>
  <Stack axis="horizontal">
    <Text :text="message.subject" />
    <Toggle v-model="message.isRead" />
    <Button text="Archive" @click="emit('archive', message)" />
  </Stack>
</template>
```

```swift
// Models/Message.swift
@Observable
final class Message {
    var id: Int
    var subject: String
    var isRead: Bool
}

// Views/InboxRow.swift
struct InboxRow: View {
    let message: Message
    var onArchive: (Message) -> Void = { _ in }

    var body: some View {
        HStack(spacing: 0) {
            Text(verbatim: message.subject)
            Toggle(isOn: Bindable(message).isRead) {}
                .labelsHidden()
            Button {
                onArchive(message)
            } label: {
                Text(verbatim: "Archive")
            }
        }
    }
}
```

A linha guarda a mesma mensagem que a lista que a entregou, então o interruptor altera a mensagem que a lista conta. Do arquivo, só são lidas as interfaces que um componente usa: tudo o mais que ele contém é ignorado, e importar um valor dele é recusado por enquanto. Uma interface declarada em um componente continua sendo daquele componente, e um objeto dela não pode ser uma prop.

## Interfaces que estendem outras {#interfaces-that-extend-others}

Uma interface pode estender interfaces e tipos de objeto do app. O modelo que ela gera contém os campos de cada uma, e um objeto dela é escrito com todos eles:

```ts
export interface Entity {
  id: string
}

export interface Task extends Entity {
  title: string
  done: boolean
}
```

O TypeScript aceita um `Task` onde um `Entity` é esperado. O Swift e o Kotlin guardam cada tipo de objeto como um tipo próprio, então isso é recusado: os dois são modelos diferentes.

## Tipos genéricos {#generic-types}

Uma interface ou um tipo de objeto com parâmetros de tipo, declarado em um arquivo `.ts`, gera um modelo para cada conjunto de tipos que recebe. `Page<Task>` é `PageOfTask`, `Page<string>` é `PageOfString`, e `Result<number>` é `ResultOfNumber`:

```ts
export interface Page<T> {
  items: T[]
  next?: string
}
```

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Page, Task } from './models'

const page = ref<Page<Task>>({ items: [] })

async function load() {
  page.value = await fetchJson<Page<Task>>('https://example.com/tasks')
}
</script>
```

Um tipo genérico declarado em um componente, e uma função genérica, são recusados por enquanto.

## Espalhando um objeto {#spreading-an-object}

Um objeto de um modelo pode ser escrito a partir de outro, com os campos que mudam depois dele, como em `{ ...task, done: !task.done }`. O que é espalhado é lido como está: um estado, uma prop, uma variável ou um campo de um deles.

## Funções que os componentes compartilham {#functions-that-components-share}

Uma função declarada em um arquivo `.ts` pode ser importada e chamada de qualquer componente, no script ou no template:

```ts
// money.ts
import type { Line } from './line'

export function price(cents: number): string {
  return 'R$ ' + (cents / 100).toFixed(2)
}

export function subtotal(lines: Line[]): number {
  let sum = 0
  for (const line of lines) sum += lineTotal(line)
  return sum
}

function lineTotal(line: Line): number {
  return line.cents * line.quantity
}
```

```vue
<script setup lang="ts">
import { price, subtotal } from './money'
</script>

<template>
  <Text :text="price(subtotal(lines))" />
</template>
```

Cada componente que chama uma função assim a recebe como sua: um método privado no Swift e uma função do escopo do composable no Kotlin. As funções que ela chama vêm junto, `lineTotal` aqui. A função não lê nada de um componente, então todas as cópias são iguais. Seus números viram inteiros quando todos os chamadores lhe dão inteiros, como acontece com as funções do próprio componente.

Uma função de um arquivo `.ts` aceita as mesmas instruções e valores que a função de um componente. Ela pode ser [assíncrona](/pt/guide/async-and-errors), mas ainda não genérica. Um componente não pode declarar uma função com o mesmo nome de uma que ele importa, e dois arquivos `.ts` não podem exportar funções com o mesmo nome que um app chama. Quando uma função é recusada, o erro aponta para o arquivo dela, e toda chamada a ela também é recusada.

O estado que vários componentes leem fica em uma store, um arquivo `.ts` com refs no Vue ou um contexto no React: veja [valores compartilhados entre telas](/pt/guide/stores). Uma função que guarda um estado próprio para cada componente que a chama, um composable do Vue que chama `ref` ou um hook do React que chama `useState`, é escrita por extenso em cada componente que a chama: veja [composables e hooks](/pt/guide/composables-and-hooks).
