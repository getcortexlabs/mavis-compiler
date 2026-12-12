---
title: 'Views e estado'
description: 'No que um componente se transforma: uma View, com o estado, as funções e o template dele.'
---

# Views e estado

Um componente vira uma `View`. O estado, as funções e o template dele mantêm os nomes que receberam.

::: code-group

```vue [Counter.vue]
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)

function increment() {
  count.value++
}
</script>

<template>
  <Stack>
    <Text :text="`Count: ${count}`" />
    <Button text="Increment" @click="increment" />
  </Stack>
</template>
```

```swift [Counter.swift]
import SwiftUI

struct Counter: View {
    @State private var count: Int = 0

    var body: some View {
        VStack(spacing: 0) {
            Text(verbatim: "Count: \(count)")
            Button {
                increment()
            } label: {
                Text(verbatim: "Increment")
            }
        }
    }

    private func increment() {
        count += 1
    }
}
```

:::

## O que vira o quê {#what-becomes-what}

| Vue                                                      | SwiftUI                                                   |
| -------------------------------------------------------- | --------------------------------------------------------- |
| `const count = ref(0)`                                   | `@State private var count: Int = 0`                       |
| `const title = ref('Scoreboard')`                        | `@State private var title: String = "Scoreboard"`         |
| `function increment() { count.value++ }`                 | `private func increment() { count += 1 }`                 |
| `const reset = () => { home.value = 0 }`                 | `private func reset() { home = 0 }`                       |
| `<Stack>`                                                | `VStack(spacing: 0) { … }`                                |
| `<Stack axis="horizontal">`                              | `HStack(spacing: 0) { … }`                                |
| `<Text :text="title" />`                                 | `Text(verbatim: title)`                                   |
| ``<Text :text="`Count: ${count}`" />``                   | `Text(verbatim: "Count: \(count)")`                       |
| `<Text :text="'Total: ' + (home + away)" />`             | `Text(verbatim: "Total: \(home + away)")`                 |
| `<Button text="Reset" @click="reset" />`                 | `Button { reset() } label: { Text(verbatim: "Reset") }`   |
| `@click="home++"`                                        | `home += 1`                                               |
| `const names = ref<string[]>([])`                        | `@State private var names: [String] = []`                 |
| `names.value.push(name)`                                 | `names.append(name)`                                      |
| `names.value.length`                                     | `names.count`                                             |
| `const isFull = computed(() => left.value === 0)`        | `private var isFull: Bool { left == 0 }`                  |
| `watch(score, (value, previous) => { … })`               | `.onChange(of: score) { previous, value in … }`           |
| `if (count.value > 9) { … } else { … }`                  | `if count > 9 { … } else { … }`                           |
| `ready && !busy ? 'Go' : 'Wait'`                         | `ready && !busy ? "Go" : "Wait"`                          |
| `<Text v-if="isFull" … />`, `v-else-if`, `v-else`        | `if isFull { … } else if … { … } else { … }`              |
| `<Text v-for="name in names" :key="name" … />`           | `ForEach(names, id: \.self) { name in … }`                |
| `<Text v-for="todo in todos" :key="todo.id" … />`        | `ForEach(todos, id: \.id) { todo in … }`                  |
| `<Text v-for="row in rows" … />`, `rows` um número       | `ForEach(1..<rows + 1, id: \.self) { row in … }`          |
| `<Text v-show="saved" … />`                              | `if saved { … }`                                          |
| `interface Todo { id: number; title: string }`           | `@Observable final class Todo { … }`                      |
| `todos.value.push({ id: 1, title: 'Milk' })`             | `todos.append(Todo(id: 1, title: "Milk"))`                |
| `function toggle(todo: Todo) { … }`                      | `private func toggle(_ todo: Todo) { … }`                 |
| `function label(count: number): string { … }`            | `private func label(_ count: Int) -> String { … }`        |
| `const title = draft.value`                              | `let title = draft`                                       |
| `let sum = 0`, que recebe outro valor depois             | `var sum = 0`                                             |
| `todos.value.filter((todo) => !todo.done)`               | `todos.filter { todo in !todo.done }`                     |
| `items.value.map((item, index) => …)`                    | `items.enumerated().map { index, item in … }`             |
| `todos.value.some((todo) => todo.done)`                  | `todos.contains { todo in todo.done }`                    |
| `items.value.every((item) => item.left === 0)`           | `items.allSatisfy { item in item.left == 0 }`             |
| `items.value.reduce((sum, item) => sum + item.price, 0)` | `items.reduce(0) { sum, item in sum + item.price }`       |
| `coupons.value.includes(code)`                           | `coupons.contains(code)`                                  |
| `todos.value.indexOf(todo)`                              | `todos.firstIndex { $0 === todo } ?? -1`                  |
| `[...items.value, item]`                                 | `items + [item]`                                          |
| `todos.value.splice(index, 1)`                           | `todos.remove(from: index, count: 1)`                     |
| `defineProps<{ title: string }>()`                       | `let title: String`                                       |
| `defineEmits<{ change: [value: number] }>()`             | `var onChange: (Int) -> Void = { _ in }`                  |
| `emit('change', props.value + 1)`                        | `onChange(value + 1)`                                     |
| `<Row :title="name" @change="total = $event" />`         | `Row(title: name, onChange: { value in total = value })`  |
| `<Input v-model="draft" placeholder="Name" />`           | `TextField(text: $draft) { Text(verbatim: "Name") }`      |
| `<Toggle v-model="form.newsletter" />`                   | `Toggle(isOn: $form.newsletter) {}.labelsHidden()`        |
| `<Navigation><Screen>…</Screen></Navigation>`            | `NavigationStack { … }`                                   |
| `<Toolbar title="Journal" />`                            | `.navigationTitle(Text(verbatim: "Journal"))`             |
| `<Action action="close" @click="close" />`               | `ToolbarItem(placement: .topBarLeading) { Button { … } }` |
| `<Scroll>`                                               | `ScrollView { … }`                                        |
| `<Icon name="star" />`                                   | `Image(systemName: "star.fill")`                          |
| `<Glass>`                                                | `.glass()`, Liquid Glass a partir do iOS 26               |
| `watchEffect(() => { total.value = a.value })`           | `.onChange(of: a, initial: true) { total = a }`           |
| `watch([a, b], () => { … })`                             | `.onChange(of: [a, b] as [AnyHashable]) { … }`            |

As dimensões e o posicionamento são resolvidos a partir do layout do Mavis Compiler. Veja [Layout e estilo](/pt/guide/layout-and-style). [`fixtures/`](https://github.com/rafaelaugustos/mavis-compiler/tree/main/fixtures) guarda componentes completos com o Swift que cada um produz.
