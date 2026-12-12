---
title: 'Valores computados, watchers e efeitos'
description: 'computed vira uma propriedade computada, com cache quando vale a pena, e watch e watchEffect viram onChange.'
---

# Valores computados, watchers e efeitos

Um `computed` vira uma propriedade computada da view, e um `watch` vira um `onChange` na raiz dela:

```ts
const score = ref(0)
const best = ref(0)
const trend = ref('Steady')

const isWinning = computed(() => score.value >= 3)

watch(score, (value, previous) => {
  trend.value = value > previous ? 'Up' : 'Down'
  if (value > best.value) best.value = value
})
```

```swift
@State private var score: Int = 0
@State private var best: Int = 0
@State private var trend: String = "Steady"

private var isWinning: Bool {
    score >= 3
}

var body: some View {
    VStack(spacing: 0) {
        …
    }
    .onChange(of: score) { previous, value in
        trend = value > previous ? "Up" : "Down"
        if value > best {
            best = value
        }
    }
}
```

## Valores computados com cache {#cached-computed-values}

Um valor computado que faz mais do que comparar, somar ou ler um campo, como percorrer um array, chamar uma função ou converter um número, guarda seu último valor, como um `computed` do Vue faz. O SwiftUI o guarda em uma caixa `MvComputed` e só o calcula de novo quando muda um estado, uma prop ou um valor computado que ele lê, ou um campo de um objeto que ele leu. Um array conta como alterado quando é substituído ou editado, não quando outra view é desenhada:

```swift
@State private var totalCache = MvComputed<Double>()
private var total: Double {
    totalCache.value(of: [MvSame(expenses)], observing: true) { expenses.reduce(0.0) { sum, expense in sum + expense.amount } }
}
```

Um valor computado que só compara, soma ou lê um campo, como `isWinning` acima, continua sendo uma propriedade computada simples: calculá-lo de novo custa menos do que checar se ele mudou. O Compose mantém todo `computed` em um `derivedStateOf`, que recalcula quando muda um estado que ele leu.

## Watchers {#watchers}

`watch` recebe um ref, um valor computado ou um getter, e `{ immediate: true }` vira `initial: true`. `onChange` entrega ao seu closure o valor anterior primeiro, então os dois nomes trocam de lugar. Um array é observado com `{ deep: true }`, que é a única maneira de o Vue enxergar um `push`.

Um watcher imediato, ou um efeito, que lê apenas o estado do próprio componente roda antes do primeiro frame, então o primeiro frame já mostra o que ele define. O Compose o roda no `init` do state holder. Lá, o que dispara um evento, envia uma requisição, altera o que lê ou lê um valor que só se conhece enquanto o componente é desenhado espera o primeiro frame.

## Várias fontes {#several-sources}

Várias fontes viram um único `onChange`, de modo que o callback roda uma vez, não importa quantas delas mudaram juntas. Um `watchEffect` é um `onChange` de tudo o que a sua função lê, executado uma vez no início:

```ts
watchEffect(() => {
  greeting.value = form.value.newsletter ? `${form.value.name}, subscribed` : form.value.name
})

watch([() => form.value.name, () => address.value.city], ([name, city]) => {
  saved.value = false
  address.value.notes.push(`${name} in ${city}`)
})
```

```swift
.onChange(of: [form.name, address.city] as [AnyHashable]) {
    let name = form.name
    let city = address.city
    saved = false
    address.notes.append("\(name) in \(city)")
}
.onChange(of: [form.newsletter, form.name] as [AnyHashable], initial: true) {
    greeting = form.newsletter ? "\(form.name), subscribed" : form.name
}
```

## Efeitos {#effects}

O Vue descobre o que um efeito lê enquanto ele roda, e o SwiftUI precisa saber de antemão, então o efeito recebe tudo o que poderia ler. Isso faz com que ele rode pelo menos tantas vezes quanto no Vue, e rodar de novo não muda nada, a menos que o efeito altere o que lê. Um que altera é recusado:

```ts
watchEffect(() => {
  count.value++
})
```

```
src/Counter.vue:6:1: error: An effect that changes what it reads is not supported yet, and this one changes count [unsupported-effect]
```
