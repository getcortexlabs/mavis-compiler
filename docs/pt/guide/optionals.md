---
title: 'Valores que podem faltar'
description: 'null e undefined viram optionals do Swift e tipos anuláveis do Kotlin, checados onde o TypeScript os checa.'
---

# Valores que podem faltar

Um tipo que aceita `null` ou `undefined` vira um optional no Swift e um tipo anulável no Kotlin. Isso vale para estados, props, campos, parâmetros, resultados e variáveis locais:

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

## Garantindo que um valor existe {#making-sure-a-value-is-there}

O TypeScript estreita um valor depois que o código o checa, por exemplo com `if (selected)`, `if (item.note !== undefined)` ou `v-if="selected"`. Depois da checagem, o compilador lê o valor como presente: `!` no Swift e `!!` no Kotlin. A checagem antes da leitura garante que ele está lá.

| Escrito                           | Swift               | Kotlin                    |
| --------------------------------- | ------------------- | ------------------------- |
| `value ?? fallback`               | `value ?? fallback` | `value ?: fallback`       |
| `item?.name`                      | `item?.name`        | `item?.name`              |
| `value !== null`, `value != null` | `value != nil`      | `value != null`           |
| `if (item)` em um objeto          | `item != nil`       | `item != null`            |
| `if (flag)` em um booleano        | `flag == true`      | `flag == true`            |
| `array.find(…)`                   | `array.first { … }` | `array.firstOrNull { … }` |

Uma prop ou um campo escrito com `?` e omitido guarda `nil` ou `null`. Uma função cujo resultado pode faltar devolve `nil` ou `null` quando chega ao fim.

Para um texto opcional, `name || "Visitante"` cobre tanto um valor ausente quanto um texto vazio. Use `name ?? "Visitante"` para manter o texto vazio. Teste `count != null` quando zero for um valor válido.

## O que é recusado {#what-is-refused}

- `===` e `!==` são recusados para um valor que pode ser `null` e `undefined`, porque eles distinguem os dois. Use `== null` ou `!= null`, que aceitam os dois.
- Um valor que pode faltar não é mostrado como texto. Dê a ele um valor padrão com `??`.
- `?.length`, uma prop de callback com `?` e números que podem faltar como inteiros ainda não têm suporte. Os números que podem faltar continuam `Double`.
