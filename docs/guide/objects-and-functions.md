---
title: 'Objects and functions'
description: 'An interface becomes an observable class, and a function keeps its parameters and its result.'
---

# Objects and functions

An `interface`, or a `type` written as an object, becomes a class nested in the view. A function keeps its parameters and its result:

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

It is a class and not a struct because a JavaScript object is shared by whatever holds it: `toggle` changes the todo that the list holds, not a copy. It is `@Observable` so that a view that read `todo.done` is drawn again when it changes, which is what a `ref` gives an object in Vue. Each row that a `v-for` shows for an array of objects is a view of its own, so a change to one object draws only its row again. `ref({ name: '' })` with no type written gets a class named after the ref.

TypeScript takes an object for any type that asks for no more than it has. A class is only taken as itself, so an object of one interface where another is expected is refused. So are optional fields, methods, and an interface that extends another.

## Interfaces that components share

An interface that several components use goes in a `.ts` file that they import, and becomes a Swift file of its own in `Models/`, next to the components in `Views/`:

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

The row holds the same message as the list that gave it, so the switch changes the message that the list counts. Only the interfaces that a component uses are read from the file: whatever else it holds is left alone, and importing a value from it is refused for now. An interface declared in a component stays that component's own, and an object of it cannot be a prop.

## Interfaces that extend others

An interface can extend interfaces and object types of the app. The model it makes holds the fields of each, and an object of it is written with all of them:

```ts
export interface Entity {
  id: string
}

export interface Task extends Entity {
  title: string
  done: boolean
}
```

TypeScript takes a `Task` where an `Entity` is expected. Swift and Kotlin hold each kind of object as a type of its own, so that is refused: the two are different models.

## Generic types

An interface or an object type with type parameters, declared in a `.ts` file, makes a model for each set of types it is given. `Page<Task>` is `PageOfTask`, `Page<string>` is `PageOfString`, and `Result<number>` is `ResultOfNumber`:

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

A generic type declared in a component, and a generic function, are refused for now.

## Spreading an object

An object of a model can be written from another, with the fields that change after it, as in `{ ...task, done: !task.done }`. What is spread is read as it is: a state, a prop, a variable or a field of one.

## Functions that components share

A function declared in a `.ts` file can be imported and called from any component, in the script or in the template:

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

Each component that calls such a function gets it as one of its own: a private method in Swift and a function of the composable's scope in Kotlin. The functions it calls in turn come with it, `lineTotal` here. The function reads nothing of a component, so every copy is the same. Its numbers become integers where every caller gives it integers, as a component's own functions do.

A function of a `.ts` file takes the same statements and values as a component's function. It can be [async](/guide/async-and-errors), but not generic yet. A component cannot declare a function with the same name as one it imports, and two `.ts` files cannot export functions with the same name that one app calls. When a function is refused, the error points to its own file, and every call to it is refused as well.

State that several components read lives in a store, a `.ts` file with refs in Vue or a context in React: see [values shared between screens](/guide/stores). A function that holds state of its own for each component that calls it, a Vue composable that calls `ref` or a React hook that calls `useState`, is written out in each component that calls it: see [composables and hooks](/guide/composables-and-hooks).
