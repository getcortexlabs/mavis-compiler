---
title: 'Components'
description: 'Props become constants of the view, events become closures, and an import becomes a view inside another.'
---

# Components

A component shows another one by importing its file. What it gives it are props, and what it hears back are events:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  position: number
  title: string
  done: boolean
}>()
const emit = defineEmits<{
  toggle: [done: boolean]
  rename: [title: string]
  remove: []
}>()

const isEditing = ref(false)
const draft = ref('')

function save() {
  isEditing.value = false
  if (draft.value !== props.title) emit('rename', draft.value)
}
</script>
```

```swift
struct ChecklistItem: View {
    let position: Int
    let title: String
    let done: Bool
    var onToggle: (Bool) -> Void = { _ in }
    var onRename: (String) -> Void = { _ in }
    var onRemove: () -> Void = {}

    @State private var isEditing: Bool = false
    @State private var draft: String = ""

    private func save() {
        isEditing = false
        if draft != title {
            onRename(draft)
        }
    }
}
```

## Props and events

A prop is a constant of the view. An event is a closure that does nothing until one is given, as an event that nobody listens to. The component that imports `ChecklistItem.vue` gives both:

```vue
<ChecklistItem
  v-for="(item, index) in items"
  :key="item.id"
  :position="index + 1"
  :title="item.title"
  :done="item.done"
  @toggle="item.done = $event"
  @rename="(title) => rename(item, title)"
  @remove="remove(item)"
/>
```

```swift
ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
    ChecklistItem(
        position: index + 1,
        title: item.title,
        done: item.done,
        onToggle: { done in
            item.done = done
        },
        onRename: { title in
            rename(item, title)
        },
        onRemove: {
            remove(item)
        }
    )
}
```

A handler is statements, a function written in place, or the name of a function of the script. In statements, `$event` is the first value of the event, under the name the component gave it, or `event` where a `v-for` already uses that name. TypeScript checks what is given against what the component declares: a prop of the wrong type, or a handler that takes a string for a number, is an error at its line.

## Imports

`build` follows imports, so `Checklist.vue` alone brings `ChecklistItem.vue` with it. Compile the components of an app together: `position` is an `Int` because every `:position` that is given is one, and what `toggle` hands over is typed by every `emit`.

Components and the files of their types may sit in any folder. An import is relative, as in `./ChecklistItem.vue`, or goes through an alias of the `tsconfig.json` nearest to the entry, as in `@/components/ChecklistItem.vue` with `"paths": { "@/*": ["./src/*"] }`. That file's `extends` is followed, and the `baseUrl` it sets is used. When it only lists `references`, as the templates of Vite and `create-vue` write it, the aliases come from the first project it references that declares some, such as `tsconfig.app.json`. An alias that Vite declares only in `vite.config.ts` must be declared in `tsconfig.json` as well, as Vite's templates already do for editors.

The generated files are grouped by what they are, not by the folders of the source, and a view is a type named after its component. Two components may still share a file name. Each is then named after the nearest folder that tells them apart, and every other component keeps its name:

| Source                                      | Swift and Kotlin type |
| ------------------------------------------- | --------------------- |
| `src/features/tasks/components/TaskRow.vue` | `TasksTaskRow`        |
| `src/features/notes/components/TaskRow.vue` | `NotesTaskRow`        |
| `src/components/Header.vue`                 | `Header`              |

When no single folder tells them apart, as with `a/x/Row.vue`, `a/y/Row.vue` and `b/x/Row.vue`, the whole path of folders is used: `AXRow`, `AYRow` and `BXRow`. The names depend only on the files that a build reaches, so they stay the same from one build to the next while those files stay where they are. A name that would still collide with another component is refused. In Dart, two classes with the same name are told apart the same way, by the folders of their files, and one of them is imported with a prefix, as in `import 'notes/task_row.dart' as notes;`.

## Defaults

A prop with a default may be left out. Vue writes the default in two ways, and both compile:

```vue
<script setup lang="ts">
const { step = 1, label = 'Count' } = defineProps<{ step?: number; label?: string }>()
</script>
```

```vue
<script setup lang="ts">
const props = withDefaults(defineProps<{ rate?: number; marks?: string[] }>(), {
  rate: 1,
  marks: () => ['*', '*'],
})
</script>
```

```swift
var step: Int = 1
var label: String = "Count"
var rate: Double = 1.0
var marks: [String] = ["*", "*"]
```

```kotlin
step: Long = 1L,
label: String = "Count",
rate: Double = 1.0,
marks: List<String> = listOf<String>("*", "*"),
```

A destructured prop is read by its name, in the script and in the template. A default is a literal or an array of literals. Vue asks for an array default in `withDefaults` as a function that returns it. The default counts when a number is typed: `rate` is a `Double` because one component gives it `1.5`, and `step` stays an `Int` because `1` and every `:step` given are whole.

A default that reads anything, an object default and a renamed destructured prop are refused. An optional prop without a default [may be missing](/guide/optionals).

## v-model on a component

`defineModel` declares a prop that the component assigns. The parent gives it a place with `v-model`, or with `v-model:name` for a named model:

```vue
<!-- Counter.vue -->
<script setup lang="ts">
const count = defineModel<number>({ required: true })
const { step = 1 } = defineProps<{ step?: number }>()

function decrement() {
  if (count.value - step >= 0) count.value -= step
}
</script>

<!-- Booking.vue -->
<Counter v-model="nights" :step="7" />
<NameField v-model:name="stay.guest" />
```

```swift
struct Counter: View {
    @Binding var modelValue: Int
    var step: Int = 1

    private func decrement() {
        if modelValue - step >= 0 {
            modelValue -= step
        }
    }
}

Counter(modelValue: $nights, step: 7)
NameField(name: $stay.guest)
```

```kotlin
@Composable
fun Counter(
    modelValue: Long,
    onModelValueChange: (Long) -> Unit,
    step: Long = 1L,
)
```

The place is a ref, a field of a ref or of a reactive object, or a model of the parent. Assigning the model assigns it, and a `watch` or a `computed` in the child sees the value the parent holds. In Compose, the parent gives the value and a function that assigns its place. A number has the same type on both sides: a child that halves its model makes the parent's ref a `Double`.

Vue hands the new value to the child only once the parent holds it, so a read right after an assignment still sees the old one. Such a read is refused: keep the new value in a variable. Giving `:modelValue` and `@update:modelValue` by hand, a model with a `default`, modifiers, and `push` or `splice` on a model are refused.

## reactive

`reactive` holds an object that the script reads and writes through its fields, with no `.value`:

```vue
<script setup lang="ts">
import { reactive } from 'vue'

const stay = reactive({ guest: 'Ana', guests: 2, breakfast: true })

function reset() {
  stay.guests = 1
}
</script>
```

```swift
@State private var stay: Stay = Stay(guest: "Ana", guests: 2, breakfast: true)
```

It compiles as a `ref` of the same object does. `reactive` of an array or of any other value, a `reactive` declared with `let`, and watching the whole object are refused.

## Slots

A component shows what it is given with `<slot />`. A named slot is `<slot name="footer" />`. What is between the tags of a slot is its fallback, which shows when nothing is given for it:

```vue
<template>
  <Column class="panel" spacing="8">
    <Text class="title" :text="title" />
    <slot />
    <Row spacing="8">
      <slot name="footer">
        <Text text="Nothing to do" />
      </slot>
    </Row>
  </Column>
</template>
```

The component that shows it puts views between its tags, and the views for a named slot in a `<template #footer>`. These views belong to that component: they read its state and call its functions.

```vue
<Panel title="Tasks">
  <Row v-for="task in tasks" :key="task.id" spacing="8">
    <Toggle v-model="task.done" />
    <Text :text="task.title" />
  </Row>
  <template #footer>
    <Button text="Clear done" @click="clear()" />
  </template>
</Panel>
```

In SwiftUI, each slot is a type the view is generic over, built by a `@ViewBuilder` closure as in SwiftUI's own containers. A slot with a fallback is optional. Where a slot is left out, an extension gives an initializer without it:

```swift
struct Panel<Content: View, Footer: View>: View {
    let title: String
    let content: Content
    let footer: Footer?

    init(title: String, @ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer) {
        self.title = title
        self.content = content()
        self.footer = footer()
    }
}

extension Panel where Footer == EmptyView {
    init(title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
        self.footer = nil
    }
}
```

```swift
Panel(title: "Tasks") {
    ForEach(tasks, id: \.id) { task in
        HStack(spacing: 8) {
            Toggle(isOn: Bindable(task).done) {}
                .labelsHidden()
            Text(verbatim: task.title)
                .lineLimit(1)
        }
    }
} footer: {
    Button {
        clear()
    } label: {
        Text(verbatim: "Clear done")
    }
}
```

In Compose, each slot is a composable lambda. The default one comes last, so that it can trail the call. A slot with a fallback is `null` until it is given:

```kotlin
@Composable
fun Panel(
    title: String,
    __mvModifier: Modifier = Modifier,
    footer: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
)
```

What a slot is given is laid out in the room that the slot has, as if it were written there. In a `Row`, a `Text` is as wide as its words. In Compose, the lambda runs in the `ColumnScope`, `RowScope` or `BoxScope` of the layout around the slot when what it is given aligns itself there.

A slot can be under a `v-if` or a `v-for`, and a component can show it more than once in the same kind of place. Each place has its own copy of what is given, as in Vue. A component can also give a slot of its own on to a component that it shows.

### Scoped slots

A slot can hand values to what it is given, as `<slot name="row" :task="task" :position="index" />` does. What the component that shows it gives that slot takes them by name, in `<template #row="{ task, position }">`, or in `v-slot="{ label }"` on the tag for the default slot. A value can be renamed, as in `{ task: item }`. They are read as a `v-for` reads its item:

```vue
<!-- TaskList.vue -->
<template>
  <Column>
    <template v-for="(task, index) in tasks" :key="task.id">
      <slot name="row" :task="task" :position="index">
        <Text :text="task.title" />
      </slot>
    </template>
  </Column>
</template>

<!-- App.vue -->
<TaskList :tasks="tasks">
  <template #row="{ task, position }">
    <Row>
      <Text>{{ position + 1 }}. {{ task.title }}</Text>
      <Button @click="toggle(task.id)">Done</Button>
    </Row>
  </template>
</TaskList>
```

The slot is then a function of what it hands. SwiftUI keeps the closure, `let row: ((Task, Int) -> Row)?`, and calls it where the slot is: `row(task, index)`. Compose takes `row: (@Composable (Task, Long) -> Unit)? = null`. Every `<slot>` of one name hands the same values, of the same types.

These are refused:

- A slot that is given what a slot hands taken whole, as `#row="props"`, or with a default or the rest, as `{ item = fallback }` and `{ ...rest }`. `$slots`, `useSlots()` and `defineSlots()` are refused too.
- A slot named by an expression, and a `<template #name>` under `v-if` or `v-for`.
- A slot that is not among the children of a `Column`, a `Row`, a `Stack`, a `Box`, a `Grid` without rows or columns, or a `Pressable`. That includes a slot at the root of its component, and a slot in a component whose root is a `Screen`, a `Navigation` or `Tabs`.
- A slot shown in two kinds of places, such as in a `Column` and in a `Row`: what it is given is laid out once.
- What can show nothing, such as a `v-for` or a `v-if` without `v-else`, given to a slot with a fallback. Vue would show the fallback then.
- What shows the component it is given to again.
- A layout that is only as large as what it holds, when some of what its slot is given fills it and some does not.

## What a prop can be

Props and events are declared with their types. An object is a prop, or the value of an event, when its interface is in [a file that both components import](/guide/objects-and-functions). A `watchEffect` that raises an event is refused: it would raise it again whenever anything it could read changes, which is more often than Vue does. A `watch` raises it exactly when its source changes.
