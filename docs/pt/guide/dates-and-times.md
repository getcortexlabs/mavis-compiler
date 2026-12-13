---
title: 'Datas e horas'
description: 'Date como o JavaScript a tem: criar uma a partir de um texto, de um tempo ou de suas partes, ler e alterar suas partes, comparar e formatar em um locale.'
---

# Datas e horas

Um `Date` guarda o que o JavaScript guarda: os milissegundos desde 1970 em UTC, que não são um número no caso de uma data inválida. Suas partes são lidas no fuso horário do dispositivo com os algoritmos da especificação ECMAScript, então uma data dá o mesmo ano, dia e hora em Swift, em Kotlin e em um navegador:

```ts
const today = ref(new Date())
const due = ref(new Date('2024-01-15'))

const late = computed(() => today.value > due.value)
const days = computed(() => Math.floor((due.value.getTime() - today.value.getTime()) / 86400000))
const label = computed(() =>
  due.value.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }),
)

function nextWeek() {
  const next = new Date(today.value)
  next.setDate(next.getDate() + 7)
  next.setHours(0, 0, 0, 0)
  due.value = next
}
```

```swift
@State private var today: MvDate = MvDate.now()

private func nextWeek() {
    var next = MvDate(time: today.time)
    next = next.with(.day, next.part(.day) + 7.0)
    next = next.with(.hours, 0.0).with(.minutes, 0.0).with(.seconds, 0.0).with(.milliseconds, 0.0)
    due = next
}
```

Um arquivo que usa datas traz `MvDate` em Swift e em Kotlin, que guardam o tempo como o JavaScript faz e calculam cada parte a partir dele.

## Criando uma data {#making-a-date}

| Escrito                                         | Resulta em                                                   |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `new Date()`                                    | Agora                                                        |
| `new Date(time)`                                | Os milissegundos desde 1970 em UTC                           |
| `new Date(date)`                                | Uma cópia de outra data                                      |
| `new Date('2024-01-15T10:30')`                  | Um texto no formato que o JavaScript define                  |
| `new Date(2024, 0, 31, 10, 30)`                 | O ano, o mês a partir de 0, o dia e a hora, no horário local |
| `Date.now()`, `Date.parse(text)`, `Date.UTC(…)` | Um tempo em milissegundos, como o JavaScript o devolve       |

Um dia sozinho, como `'2024-01-15'`, é meia-noite em UTC, e uma hora sem deslocamento fica no horário local, como o JavaScript os lê. Um espaço pode ficar no lugar do `T`. Qualquer outro texto é uma data inválida: os engines de JavaScript leem mais formatos, cada um à sua maneira, então envie datas como textos ISO.

## Lendo e alterando as partes {#reading-and-setting-its-parts}

`getTime`, `getFullYear`, `getMonth`, `getDate`, `getDay`, `getHours`, `getMinutes`, `getSeconds`, `getMilliseconds` e `getTimezoneOffset` leem uma parte, e suas versões `getUTC` a leem em UTC. Os setters, entre eles `setDate(date.getDate() + 1)`, alteram uma parte e passam o que transborda para a seguinte, como o JavaScript faz. Uma hora que os relógios pulam ao adiantar é lida com o deslocamento anterior à mudança, e uma que eles repetem é a primeira.

Um setter é uma instrução própria. Ele altera a data no lugar, então a data é uma variável, um estado ou um campo: crie uma nova antes, como em `new Date(today.value)`. Uma data que outra coisa já guarda não pode ser alterada assim, porque o JavaScript a alteraria para as duas:

```
src/Agenda.vue:12:3: error: A date that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in new Date(date) [unsupported-sharing]
```

## Comparando {#comparing}

`<`, `<=`, `>` e `>=` comparam duas datas pelo tempo, e `later - earlier` dá os milissegundos entre elas. `===` pergunta se as duas são o mesmo objeto `Date`, então é recusado: compare `a.getTime() === b.getTime()`.

## Como texto {#as-text}

`toISOString()` escreve `2024-01-15T10:30:00.000Z`, e `toISOString().slice(0, 10)` é o dia em UTC, como um [DatePicker](/pt/guide/dates#working-with-the-day) o guarda. `toLocaleDateString`, `toLocaleTimeString`, `toLocaleString` e `new Intl.DateTimeFormat(locale, options).format(date)` recebem uma tag de idioma e estas opções:

- `dateStyle` e `timeStyle`: `full`, `long`, `medium` ou `short`.
- `weekday`, `year`, `month`, `day`, `hour`, `minute` e `second`, cada um como o JavaScript os aceita, com `hour12`.
- `timeZone`: `UTC` ou um nome como `America/Sao_Paulo`.

Sem opções, cada método mostra os campos que o JavaScript mostra, como `1/15/2024` para `toLocaleDateString()` em `en-US`.

Os campos pedidos viram um esqueleto de símbolos de data do Unicode, como o `Intl.DateTimeFormat` monta, e cada plataforma o escreve com seus próprios dados de locale: `DateFormatter` no Swift, `getBestDateTimePattern` no Android. Espaçamento e preenchimento podem diferir um pouco de um navegador, como em `2:07 PM` onde o Chrome escreve `02:07 PM`. O Compose para desktop não tem esqueletos, então escreve o estilo mais próximo do locale.

`toString()`, `toDateString()`, `toTimeString()` e uma data escrita em um template literal são recusados, porque cada engine de JavaScript os escreve do seu jeito.

## De JSON e do armazenamento {#from-json-and-storage}

Uma data é escrita em JSON como `toJSON` a escreve, um texto ISO, e lida de um. Uma data inválida é `null`. Um modelo com um campo `Date` o lê do que uma requisição devolve, e `stored('due', new Date())` guarda uma data entre as aberturas do app.

Antes de 1900, um fuso horário pode ter usado a hora média local da sua cidade. O Swift e o JavaScript leem esse deslocamento, e o Kotlin lê o deslocamento padrão do fuso.
