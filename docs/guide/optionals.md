---
title: 'Values that may be missing'
description: 'null and undefined become Swift optionals and Kotlin nullable types, checked where TypeScript checks them.'
---

# Values that may be missing

A type that takes `null` or `undefined` becomes an optional in Swift and a nullable type in Kotlin. This applies to states, props, fields, parameters, results and locals:

```ts
interface Item {
  id: string
  name: string
  note?: string
}

const props = defineProps<{ title?: string }>()
const items = ref<Item[]>([])
const selected = ref<Item | null>(null)

const label = computed(() => selected.value?.name ?? 'None')
const heading = computed(() => props.title ?? 'Items')

function choose(id: string) {
  selected.value = items.value.find((item) => item.id === id) ?? null
}

function noteOf(item: Item): string {
  if (item.note !== undefined) return item.note
  return ''
}
```

```swift
var title: String? = nil
@State private var selected: Item? = nil

private var label: String { ((selected?.name) ?? "None") }

private func noteOf(_ item: Item) -> String {
    if (item.note != nil) {
        return item.note!
    }
    return ""
}
```

```kotlin
title: String? = null
var selected: Item? by mutableStateOf(null)
```

## Making sure a value is there

TypeScript narrows a value once the code checks it, for example with `if (selected)`, `if (item.note !== undefined)` or `v-if="selected"`. After the check, the compiler reads the value as present: `!` in Swift and `!!` in Kotlin. The check before the read guarantees it is there.

| Written                           | Swift               | Kotlin                    |
| --------------------------------- | ------------------- | ------------------------- |
| `value ?? fallback`               | `value ?? fallback` | `value ?: fallback`       |
| `item?.name`                      | `item?.name`        | `item?.name`              |
| `value !== null`, `value != null` | `value != nil`      | `value != null`           |
| `if (item)` on an object          | `item != nil`       | `item != null`            |
| `if (flag)` on a boolean          | `flag == true`      | `flag == true`            |
| `array.find(…)`                   | `array.first { … }` | `array.firstOrNull { … }` |

A prop or field written with `?` and left out holds `nil` or `null`. A function whose result may be missing returns `nil` or `null` when its end is reached.

For optional text, `name || "Guest"` covers both missing and empty values. Use `name ?? "Guest"` to preserve the empty string. Check `count != null` when zero is a valid value.

## What is refused

- `===` and `!==` are refused for a value that may be both `null` and `undefined`, because they tell the two apart. Use `== null` or `!= null`, which take both.
- A value that may be missing is not shown as text. Give it a fallback with `??`.
- `?.length`, a callback prop with `?`, and numbers that may be missing as integers are not supported yet. Numbers that may be missing stay `Double`.
