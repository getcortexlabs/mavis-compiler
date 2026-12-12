---
title: 'Variáveis e arrays'
description: 'const e let, for…of, desestruturação e os métodos em que uma lista se apoia, de filter, map e reduce a find, slice, sort e splice.'
---

# Variáveis e arrays

Um `const` ou um `let` dentro de uma função vira um `let`, ou um `var` quando recebe outro valor depois. Os métodos de array em que uma lista se apoia viram os que o Swift tem:

```ts
const visible = computed(() => todos.value.filter((todo) => !(hideDone.value && todo.done)))

function add() {
  const title = draft.value
  if (title === '') return
  todos.value.push({ id: nextId.value, title, done: false })
  nextId.value++
  draft.value = ''
}

function remove(todo: Todo) {
  const index = todos.value.indexOf(todo)
  if (index !== -1) todos.value.splice(index, 1)
}

function clearDone() {
  todos.value = todos.value.filter((todo) => !todo.done)
}
```

```swift
private var visible: [Todo] {
    todos.filter { todo in !(hideDone && todo.done) }
}

private func add() {
    let title = draft
    if title == "" {
        return
    }
    todos.append(Todo(id: nextId, title: title, done: false))
    nextId += 1
    draft = ""
}

private func remove(_ todo: Todo) {
    let index = todos.firstIndex { $0 === todo } ?? -1
    if index != -1 {
        todos.remove(from: index, count: 1)
    }
}

private func clearDone() {
    todos = todos.filter { todo in !todo.done }
}
```

Um valor computado como `visible` também guarda seu último resultado até que `todos`, `hideDone` ou o `done` de um todo mude. [Valores computados em cache](/pt/guide/reactivity#cached-computed-values)

`filter`, `map`, `some`, `every` e `findIndex` aceitam uma função escrita no próprio lugar que devolve uma expressão. Ela pode pedir a posição além do elemento. Uma posição que não é encontrada vale -1, como no JavaScript, e um objeto é procurado pelo objeto que ele é.

## Campos de um objeto {#fields-of-an-object}

Uma declaração pode levar os campos de um objeto para variáveis próprias, e um campo pode ser renomeado:

```ts
const { title, pages: count } = book
```

```swift
let title = book.title
let count = book.pages
```

Um objeto dentro dele também pode ser desmontado, como em `const { author: { name } } = book`. O objeto é um estado, uma variável, um parâmetro ou um campo de um deles. Dê um nome a qualquer outro valor antes. Um campo sempre existe, então um valor padrão para um campo ausente é recusado, e `...rest` também.

## Elementos de um array {#elements-of-an-array}

Um array é desmontado por posição. O JavaScript dá `undefined` além do fim, então cada nome recebe um valor para esse caso:

```ts
const [hours = '0', minutes = '0'] = time.value.split(':')
const [first = 'none', , third = 'none'] = names.value
```

```swift
let hoursAndMinutesParts = time.mvSplit(":")
let hours = (hoursAndMinutesParts.mvAt(Double(0)) ?? "0")
let minutes = (hoursAndMinutesParts.mvAt(Double(1)) ?? "0")
```

Uma posição pode ser deixada de fora, como `third` pula a segunda. `...rest` e arrays dentro de arrays são recusados, assim como um nome sem um valor para quando o array for mais curto. `const [profile, orders] = await Promise.all([…])` é a forma de [aguardar várias chamadas ao mesmo tempo](/pt/guide/async-and-errors#waiting-for-several-at-once).

## Percorrendo um array {#going-over-an-array}

`for…of` percorre os elementos de um array. `entries()` dá também a posição:

```ts
function summary(): string {
  let text = ''
  for (const [at, book] of books.value.entries()) {
    const { title, pages: count } = book
    text += `${at + 1}. ${title} (${count}) `
  }
  return text
}
```

```swift
private func summary() -> String {
    var text = ""
    for (at, book) in books.enumerated() {
        let title = book.title
        let count = book.pages
        text += "\(at + 1). \(title) (\(count)) "
    }
    return text
}
```

O JavaScript lê o array enquanto o laço avança, então um laço que acrescenta a ele vê os novos elementos. O Swift e o Kotlin percorrem o array como ele estava quando o laço começou. Os dois só diferem quando o laço altera esse array, então um laço assim é recusado:

```ts
function repeat() {
  for (const name of names.value) names.value.push(name)
}
```

```
src/Guests.vue:12:3: error: This loop could change the array it goes over, and JavaScript would go over the elements as they change: go over a copy, as in for (const item of [...items]) [unsupported-loop]
```

Um laço sobre uma string percorre seus code points, o que ainda não tem suporte, e `for…in` também não. `break` e `continue` são recusados: retorne da função, coloque o resto do laço sob um `if`, ou percorra o que `filter` ou `slice` devolve.

## Laços com contador e leituras por índice {#counted-loops-and-indexed-reads}

O Vue e o React podem montar dados locais usando um contador numérico. O Mavis Compiler checa a condição antes de cada iteração, inclusive as mudanças no limite dentro do corpo. O contador sai de escopo depois do laço.

```ts
function labels(): string[] {
  const names = ['Maya', 'Leo', 'Bea']
  const rows: string[] = []
  for (let i = 0; i < names.length; i++) {
    rows.push(names[i])
  }
  return rows
}
```

Um `names[i]` direto funciona neste laço porque o literal local tem um tamanho fixo e o contador visita as suas posições válidas. Você também pode ler uma posição conhecida de um literal de array local. Para uma posição arbitrária, escreva `names[index] ?? 'Unknown'`. O fallback só é avaliado quando a posição não existe, inclusive para índices negativos e fracionários. O Dart usa sua indexação usual de `List` e a falha por posição fora do limite.

O valor inicial, a condição e a atualização são todos obrigatórios. O passo pode contar para baixo ou mudar por uma quantidade numérica. O [exemplo Relay](/pt/guide/relay) combina um laço com contador com `i % 12` para escolher avatares embutidos localmente para 2.000 conversas.

## While, break e continue {#while-break-and-continue}

`while` e `do…while` têm suporte, assim como `break` e `continue` em qualquer laço. Um `continue` em um laço com contador ainda executa o passo. No Swift, o passo vai em um `defer` no início do corpo. No Kotlin, o passo roda no início de cada execução depois da primeira. Labels são recusados.

```ts
function firstOver(limit: number): number {
  let found = -1
  for (let i = 0; i < prices.value.length; i++) {
    if ((prices.value[i] ?? 0) <= limit) continue
    found = i
    break
  }
  return found
}
```

`join(separator)` escreve strings, números e booleanos como `String` faz, com `,` quando nenhum separador é informado. Um elemento que pode faltar é escrito como nada.

## Somas com reduce {#sums-with-reduce}

`reduce` recebe uma função que dá nome ao que os elementos anteriores somaram e ao elemento, e o valor inicial. O resultado é um número, uma string ou um booleano:

```ts
const total = computed(() => items.value.reduce((sum, item) => sum + item.price * item.quantity, 0))
```

```swift
private var total: Int {
    items.reduce(0) { sum, item in sum + item.price * item.quantity }
}
```

A soma é um `Int` quando começa de um número inteiro e todo passo dá um, e um `Double` nos demais casos, escrito `reduce(0.0)`. Sem um valor inicial, `reduce` lança uma exceção em um array vazio no JavaScript, então ele é exigido.

## Encontrando um elemento {#finding-an-element}

`find` dá o primeiro elemento que a função aceita, e `findLast` o último. Eles dão `undefined` quando nenhum é aceito, então são escritos com o valor a usar nesse caso:

```ts
const next = computed(
  () => books.value.find((book) => !book.read) ?? { title: 'None', pages: 0, read: true },
)
```

```swift
private var next: Book {
    (books.first { book in !book.read } ?? Book(title: "None", pages: 0, read: true))
}
```

O fallback só é calculado quando nada é encontrado. Um `find` sem `??` dá um [valor que pode faltar](/pt/guide/optionals).

## Uma parte de um array {#a-part-of-an-array}

`slice(start, end)` dá um novo array com os elementos de `start` até `end`, como o JavaScript faz. Uma fração é descartada, uma posição abaixo de zero conta a partir do fim, `NaN` é 0, e o que fica fora do array é deixado de fora. Sem `end` ele vai até o fim, e sem nenhum dos dois é uma cópia.

A desestruturação pega o resto de um array como `slice` faz: `const [first = '', ...others] = titles` dá a `others` os elementos depois do primeiro.

## Qualquer quantidade de valores {#any-number-of-values}

Uma função aceita qualquer quantidade de valores no seu último parâmetro, como em `function total(...prices: number[])`. Uma chamada os dá um por um, `total(1, 2, 3)`, ou espalha um array sozinho, `total(...prices)`.

## Ordenação {#sorting}

`toSorted` dá um novo array em ordem, e `sort` coloca o próprio array em ordem. Cada um recebe uma função que compara dois elementos e devolve um número:

```ts
const longest = computed(() => books.value.toSorted((a, b) => b.pages - a.pages).slice(0, 3))

function order() {
  books.value.sort((a, b) => a.pages - b.pages)
}
```

```swift
private var longest: [Book] {
    books.mvSorted { a, b in (b.pages - a.pages) > 0 }.mvSlice(Double(0), Double(3))
}

private func order() {
    books.mvSort { a, b in (a.pages - b.pages) > 0 }
}
```

O primeiro elemento vai depois do segundo quando a função devolve mais do que zero. Elementos que se comparam como iguais mantêm a ordem, pois as ordenações do JavaScript são estáveis. Uma função que devolve `NaN` também mantém a ordem. Os dois backends ordenam com um merge sort próprio, porque o `sort` do Swift não promete manter essa ordem e o do Java pode lançar uma exceção quando a função se contradiz.

Sem uma função, o JavaScript ordena os elementos como texto, pelas suas unidades de código UTF-16. Isso é reproduzido para um array de strings, então `names.toSorted()` coloca `'B'` antes de `'a'` e `'😀'` antes de `'～'`. Para números ele colocaria 10 antes de 9, então é recusado: dê a ele uma função.

`sort` é uma instrução própria. Ele altera o array no lugar, como `push` e `splice` fazem.

## Removendo elementos {#taking-elements-out}

`splice(start, count)` remove elementos como o JavaScript faz: um início abaixo de zero conta a partir do fim, e um início ou uma contagem além do fim remove o que houver. O `remove(at:)` do próprio Swift interrompe o app nesse caso, então um arquivo que usa `splice` termina com uma pequena extensão de `Array`, privada daquele arquivo, de onde vem `remove(from:count:)`.

`pop()` remove o último elemento e `shift()` o primeiro, cada um como uma instrução própria, e nada quando o array está vazio. Para guardar o elemento, leia-o antes com `at`: `items.at(-1)` é o último, `items.at(0)` o primeiro, e uma posição abaixo de zero conta a partir do fim. O que `at` dá pode faltar, então é lido com um fallback, como em `items.at(-1) ?? 'none'`.

## Um array é compartilhado {#an-array-is-shared}

Um array é compartilhado no JavaScript e é um valor próprio no Swift. Os dois só diferem quando um array é alterado no lugar, então um componente que chama `push`, `splice` ou `sort` não pode também guardar um array que outra coisa já contém:

```ts
names.value.push('Bia')
backup.value = names.value
```

```
src/Guests.vue:9:3: error: An array that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in [...array] [unsupported-sharing]
```

O que `filter`, `map`, `slice`, `toSorted`, `split` ou um spread dá é um novo array, então ele pode ser guardado livremente. O mesmo vale para o array de uma variável que o criou e que não é lida de novo depois de guardado.

## Ler não altera {#reading-does-not-change}

Um valor computado, o template e a função entregue a um método de array são apenas lidos, e o SwiftUI os lê com a frequência que achar melhor. Uma função que eles chamam não pode alterar o estado:

```ts
const fresh = computed(() => sizes.value.map((size) => size + bump()))
```

```
src/Sizes.vue:15:7: error: bump changes state, so it cannot be called where a value is only read [unsupported-call]
```
