---
title: 'Records'
description: 'Record<string, T> como um dicionário que mantém as chaves em ordem: ler uma chave, adicionar e apagar uma, percorrer as chaves e mostrá-las em uma lista.'
---

# Records

Um `Record<string, T>`, ou um tipo escrito como `{ [key: string]: T }`, é um objeto usado como dicionário. As chaves dele são strings, mantidas na ordem em que cada uma recebeu um valor pela primeira vez, como o JavaScript as mantém:

```ts
const counts = ref<Record<string, number>>({ tea: 2 })

function add(kind: string) {
  counts.value[kind] = (counts.value[kind] ?? 0) + 1
}

function forget(kind: string) {
  delete counts.value[kind]
}

function total(): number {
  let sum = 0
  for (const [, amount] of Object.entries(counts.value)) sum += amount
  return sum
}
```

```swift
@State private var counts: MvMap<Double> = MvMap<Double>([("tea", 2.0)])

private func add(_ kind: String) {
    counts[kind] = (counts[kind] ?? 0.0) + 1.0
}

private func forget(_ kind: String) {
    counts[kind] = nil
}
```

```kotlin
var counts: Map<String, Double> by mutableStateOf(mapOf<String, Double>("tea" to 2.0))

fun add(kind: String) {
    this.counts = this.counts + (kind to ((this.counts[kind] ?: 0.0) + 1.0))
}
```

O `Dictionary` do Swift não tem ordem, então um arquivo que usa um record traz o `MvMap`, um dicionário que mantém a ordem das chaves. O `mapOf` e o `+` do Kotlin já a mantêm. O valor de um record não pode faltar por si só, então `Record<string, T | null>` é recusado.

## Lendo uma chave {#reading-a-key}

Um record pode não ter a chave, e o JavaScript devolve `undefined` nesse caso. O TypeScript tipa `counts[kind]` como número mesmo assim, a menos que `noUncheckedIndexedAccess` esteja ligado, então o compilador trata a leitura como um valor que pode faltar. Diga o que usar no lugar com `??`, ou verifique antes:

```ts
const tea = counts.value['tea'] ?? 0
const has = 'tea' in counts.value
const amount = 'tea' in counts.value ? counts.value['tea']! : 0
```

`counts.value[kind] += 1` e `counts.value[kind]++` são recusados: em uma chave ausente, o JavaScript produz `NaN`. Escreva `counts.value[kind] = (counts.value[kind] ?? 0) + 1`.

## Escrevendo uma chave {#writing-one}

`{}`, `{ tea: 2 }`, `{ [name]: 1 }` e `{ ...counts, tea: 0 }` criam um record onde um é esperado. Um record espalhado entrega as chaves dele na ordem dele, e uma chave escrita de novo mantém o lugar e recebe o novo valor, como no JavaScript. É assim que um estado do React muda uma chave:

```tsx
const [votes, setVotes] = useState<Record<string, number>>({})

function vote(name: string) {
  setVotes({ ...votes, [name]: (votes[name] ?? 0) + 1 })
}
```

## Percorrendo as chaves {#going-over-the-keys}

`for…in` percorre as chaves, `Object.keys` e `Object.values` as devolvem como arrays, e `Object.entries` devolve cada chave com o valor dela em um `for…of`:

```ts
for (const kind in counts.value) lines += kind + '\n'
for (const [kind, amount] of Object.entries(counts.value)) sum += amount
const kinds = computed(() => Object.keys(counts.value).join(', '))
```

Um laço sobre `Object.entries` lê o valor de cada chave conforme avança, então não pode alterar o record que percorre: reúna as mudanças e faça-as depois do laço.

## Mostrando um record {#showing-a-record}

No Vue, `v-for` percorre um record com o valor primeiro e depois a chave dele. No React, `Object.entries(record).map` faz o mesmo:

```vue
<Text v-for="(amount, kind) in counts" :key="kind" :text="kind + ': ' + amount" />
```

```tsx
{
  Object.entries(votes).map(([name, count]) => <Text key={name}>{name + ': ' + count}</Text>)
}
```

## De JSON e do armazenamento {#from-json-and-storage}

Um record em um modelo é lido de um JSON e guardado como um objeto JSON. O JSON não dá ordem às chaves de um objeto no Swift, então um record lido ali tem as chaves ordenadas. No Compose, elas mantêm a ordem do JSON.

Um record é um valor próprio no Swift e no Kotlin e compartilhado no JavaScript, como [um array é](/pt/guide/variables-and-arrays#an-array-is-shared). Quando um componente muda um record no lugar, ele também não pode guardar um que outra coisa já tenha: escreva um novo, como em `{ ...record }`.
