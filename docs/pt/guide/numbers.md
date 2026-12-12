---
title: 'Números'
description: 'Um número que só guarda inteiros é um Int, e qualquer outro é um Double.'
---

# Números

O JavaScript tem um só tipo de número e o Swift tem vários. O Mavis Compiler guarda um estado como `Int` quando seu valor inicial e todos os valores atribuídos a ele são inteiros, e como `Double` nos demais casos. Onde os dois se encontram, ele converte:

```ts
const count = ref(0)
const ratio = ref(1)

function scale() {
  count.value++
  ratio.value /= 2
  ratio.value = ratio.value * count.value
}
```

```swift
@State private var count: Int = 0
@State private var ratio: Double = 1.0

private func scale() {
    count += 1
    ratio /= 2.0
    ratio = ratio * Double(count)
}
```

O mesmo vale para um valor computado, para os elementos de um array, para o item de um `v-for`, e para um campo, um parâmetro e o resultado de uma função. Um tamanho e uma posição são sempre inteiros:

```ts
const sizes = ref([36, 38])
const prices = ref([9.5])
const largest = ref(0)

const share = computed(() => largest.value / sizes.value.length)

function add() {
  sizes.value.push(largest.value + 2)
  prices.value = sizes.value
}
```

```swift
@State private var sizes: [Int] = [36, 38]
@State private var prices: [Double] = [9.5]
@State private var largest: Int = 0

private var share: Double {
    Double(largest) / Double(sizes.count)
}

private func add() {
    sizes.append(largest + 2)
    prices = sizes.map { Double($0) }
}
```

## Resto da divisão {#remainder}

O Vue e o React preservam a semântica do resto do JavaScript. `-5 % 3` dá `-2`, `5.5 % 2` dá `1.5`, e um divisor zero produz `NaN`. O Dart usa o módulo euclidiano, então `-5 % 3` dá `1`. Os dois backends nativos seguem a linguagem em que o código foi escrito.

Um resto é um inteiro (`Int` no Swift, `Long` no Kotlin) quando seu divisor é um literal inteiro diferente de zero e seu dividendo é um inteiro que não pode ser negativo: um literal não negativo, um tamanho, o contador de um laço que começa em zero ou acima e só conta para cima, uma constante definida a partir de um desses, ou uma soma, produto ou resto deles. Então ele não pode ser `NaN` nem `-0`, e a aritmética de inteiros dá a resposta do JavaScript. Qualquer outro resto é um `Double`, calculado como o JavaScript calcula.

```ts
for (let i = 0; i < 2000; i++) {
  const base = i % 12
  rows.push(names[base] ?? '')
}
```

Aqui `base` é um `Int`. Com `let i = -1`, ou com um divisor guardado em uma variável, ele seria um `Double`.
