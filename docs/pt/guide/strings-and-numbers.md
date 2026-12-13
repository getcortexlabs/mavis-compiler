---
title: 'Strings e números'
description: 'trim, includes, split, Number(), toFixed, Math.round e Math.max dão no Swift o que dão no JavaScript.'
---

# Strings e números

Os métodos de que um formulário e uma busca dependem mantêm o que fazem no JavaScript:

```ts
const bill = ref('')
const percent = ref(15)

const amount = computed(() => Number(bill.value))
const isValid = computed(() => bill.value.trim() !== '' && !isNaN(amount.value))
const tip = computed(() => (amount.value * percent.value) / 100)
```

```vue
<Text :text="`Tip ${tip.toFixed(2)} at ${percent}%, on ${amount}`" />
```

```swift
private var amount: Double {
    Double(parsing: bill)
}

private var isValid: Bool {
    bill.trimmed != "" && !amount.isNaN
}

private var tip: Double {
    amount * Double(percent) / 100.0
}

Text(verbatim: "Tip \(tip.fixed(2)) at \(percent)%, on \(amount.text)")
```

No Swift gerado, `amount` e `isValid` também guardam seu último valor, já que fazem parse e trim. `tip` é aritmética simples e é calculado a cada leitura. [Valores computados em cache](/pt/guide/reactivity#cached-computed-values)

## Onde o Swift responde diferente {#where-swift-answers-differently}

As funções próprias do Swift respondem diferente nos casos extremos, então um arquivo que precisa de uma delas termina com ela, em uma extension privada a esse arquivo:

| JavaScript            | Swift                   | Onde o Swift sozinho seria diferente                                         |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `` `${amount}` ``     | `amount.text`           | `86.0` para `86`, `1e-07` para `1e-7`, um expoente a partir de 1e16          |
| `amount.toFixed(2)`   | `amount.fixed(2)`       | `0.12` para `(0.125).toFixed(2)`, que é `0.13`: a metade vai para o par      |
| `Number(text)`        | `Double(parsing: text)` | nenhum número para `''` e para `' 12 '`, que são 0 e 12, e um para `'nan'`   |
| `Math.round(amount)`  | `amount.roundedHalfUp`  | `-3` para `Math.round(-2.5)`, que é `-2`                                     |
| `text.trim()`         | `text.trimmed`          | uma marca de ordem de bytes mantida e um caractere de próxima linha removido |
| `text.includes(part)` | `text.includes(part)`   | `false` quando `part` é vazio                                                |
| `text.split(', ')`    | `text.mvSplit(", ")`    | pedaços vazios descartados e um acento tratado como parte da letra anterior  |
| `Math.max(a, b)`      | `mvMax(a, b)`           | `-0.0` para `max(0.0, -0.0)` e `1.0` para `max(1, .nan)`, que é `NaN`        |
| `Math.min(a, b)`      | `mvMin(a, b)`           | `0.0` para `min(0.0, -0.0)`, que é `-0`, e `1.0` para `min(1, .nan)`         |

`toUpperCase` e `toLowerCase` são `uppercased(with: nil)` e `lowercased(with: nil)`, em nenhum idioma em particular, como no JavaScript. `startsWith` e `endsWith` são `hasPrefix` e `hasSuffix`, `Math.floor`, `Math.ceil` e `Math.trunc` são `rounded(.down)`, `rounded(.up)` e `rounded(.towardZero)`, e `Math.abs` é `abs`. Um teste compila os helpers e compara cada um com o que o Node devolve sobre uma tabela de valores, incluindo os casos de arredondamento.

Um número que só guarda inteiros continua sendo um `Int`, e é escrito como texto e arredondado sem nada a mais. `Math.max` e `Math.min` de inteiros são `Swift.max` e `Swift.min`, e também um `Int`. O `maxOf` e o `minOf` do Kotlin já dão o que o JavaScript dá. `Math.max` e `Math.min` aceitam dois números ou mais, escritos um a um. Um spread e um número único são recusados por enquanto.

## Dividindo e fatiando {#splitting-and-slicing}

`split` recebe um separador escrito ali mesmo como string. Ele procura o separador entre as unidades de código UTF-16, como o JavaScript faz, e mantém os pedaços vazios: `'a,,b'.split(',')` é `['a', '', 'b']`, e `''.split(',')` é `['']`. `split('')` corta uma string em unidades de código, o que pode deixar metade de um caractere, então é recusado. Um limite também é, por enquanto.

`slice(start, end)` em uma string conta unidades de código UTF-16, como `.length` faz. Ele pode cortar ao meio um caractere como `😀`. O Compose mantém essa metade, como o JavaScript faz. Uma string do Swift não consegue guardá-la, então o SwiftUI recusa `slice` em uma string. O texto de `toISOString()` e de `toFixed()` só tem ASCII, então o SwiftUI o fatia onde ele é escrito, como em `date.toISOString().slice(0, 10)`, que é o [dia de uma data](/pt/guide/dates#working-with-the-day). Qualquer outro texto é recusado, mesmo quando é o mesmo texto guardado em uma variável. O `substring` do Dart segue a mesma regra, no texto de `toIso8601String()` e de `fixed()`:

```
src/Initials.vue:6:3: error: slice on a string can cut a character that takes two UTF-16 code units in half, which a Swift string cannot hold: slice the text of toISOString() or toFixed() where it is written, as date.toISOString().slice(0, 10) [unsupported-slice]
```

## Substituindo e preenchendo {#replacing-and-padding}

`replace` e `replaceAll` recebem uma string para procurar, não uma expressão regular, e a procuram entre as unidades de código UTF-16. Na substituição, `$$`, `$&`, `` $` `` e `$'` significam o que significam no JavaScript. `padStart` e `padEnd` recebem o comprimento a alcançar e um preenchimento, que é um espaço quando nenhum é dado.

```ts
const code = String(7).padStart(3, '0') // '007'
const greeting = 'Hi NAME'.replace('NAME', name.value)
```

## Lendo números {#reading-numbers}

`parseFloat` lê o número no início de uma string, depois dos espaços em branco, então `parseFloat('42.5kg')` é `42.5`. `parseInt(text)` lê ali o número inteiro, em base 16 depois de `0x`. `parseInt(text, 10)` lê apenas a base 10. Outras bases são recusadas por enquanto. Os dois dão `NaN` quando a string não começa com um número, como o JavaScript faz.

## Formatando números {#formatting-numbers}

`toLocaleString(language, options)` e `new Intl.NumberFormat(language, options).format(value)` usam o formatador próprio da plataforma. Isso é o `formatted` do Foundation no Swift e o `java.text.NumberFormat` no Kotlin. Os dois arredondam a metade para longe do zero, como o JavaScript faz.

```ts
const price = total.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) // 'R$ 1.234,50'
const share = new Intl.NumberFormat('en-US', { style: 'percent' }).format(0.25) // '25%'
```

Escreva o idioma como uma tag, como `pt-BR`. Omita-o, ou passe `undefined`, para usar o idioma do dispositivo. As opções são:

- `style`: `decimal`, `currency` ou `percent`.
- `currency`: um código como `BRL`.
- `minimumFractionDigits` e `maximumFractionDigits`. Para uma moeda, passe os dois ou nenhum.

O texto vem dos dados de locale de cada plataforma, que podem diferir em pequenos detalhes. Por exemplo, a Apple escreve o iene como `¥` e o Android como `￥`.

## Texto como escrito {#text-as-written}

Um literal de string passado ao `Text` do SwiftUI é uma chave de localização e é lido como Markdown, e um número interpolado nele é formatado para o locale: `Text("\(2026)")` mostra `2,026`. Nada disso está no código-fonte, então o Mavis Compiler emite `Text(verbatim:)`, que mostra a string como ela é.
