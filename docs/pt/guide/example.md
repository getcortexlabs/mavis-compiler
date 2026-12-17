---
title: 'O app de exemplo'
description: 'Explore as telas de lista, detalhe e edição do Expenses em Vue, NativeScript-Vue, React e Dart e os projetos nativos gerados a partir delas.'
---

# O app de exemplo

O Expenses tem uma lista com filtro, um formulário de lançamento e dois totais sobre vidro. Ative o filtro de despesas em aberto, abra **Groceries**, escolha **Mark as paid** e volte. O filtro continua ativo, Groceries sai da lista e o total pendente cai de 131,40 para 49,00. Compare o código nas três linguagens na [página inicial](/pt/#stage-title) ou navegue pelos [projetos nativos e códigos-fonte](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses).

Na tela de detalhe, **Edit amount** abre um segundo destino com seu próprio rascunho. Salvar devolve o valor editado para a lista e para o detalhe, enquanto Cancelar ou Voltar descarta o rascunho. [Como o app declara suas telas](/pt/guide/screens#choosing-between-screen-components)

```sh
open examples/expenses/ios/Expenses.swiftpm
```

O Xcode abre o pacote como um app. Ele exige iOS 17 e mostra o Liquid Glass a partir do iOS 26.

## Expenses em NativeScript-Vue {#nativescript}

A [versão em NativeScript-Vue](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses/nativescript) tem `package.json`, `src/app.ts` e `src/app.css` próprios. Na raiz do repositório, instale as dependências desse exemplo e gere os dois projetos em pastas separadas.

```sh
npm ci --ignore-scripts --prefix examples/expenses/nativescript
npx @rafaelaugusto/mavis-compiler@0.9.0 build examples/expenses/nativescript/src/app.ts --app Expenses --target swiftui --out out/ios
npx @rafaelaugusto/mavis-compiler@0.9.0 build examples/expenses/nativescript/src/app.ts --app Expenses --target compose --out out/android
```

Para testar uma pilha por aba, links diretos e retorno após o login, use o [exemplo Routes](/pt/guide/nativescript#vue-router-ns).

## Compose Desktop {#compose-desktop}

![Expenses renderizado pelo Compose Desktop](/expenses-compose.png)

O [guia do Compose](/pt/guide/compose) inclui os requisitos do Android SDK e os comandos do Gradle.

## O que ele usa {#what-it-uses}

| No código-fonte                                                                    | Onde está explicado                                                                       |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Uma `Screen` com uma `Toolbar` cujos itens mudam enquanto o formulário está aberto | [Telas e barras](/pt/guide/screens)                                                       |
| Um caminho tipado com componentes de tela separados para detalhe e edição          | [Navegação](/pt/guide/screens#choosing-between-screen-components)                         |
| Um `Scroll` sob um `Glass`                                                         | [Liquid Glass](/pt/guide/glass)                                                           |
| `reduce` para os totais, `filter` para o que é mostrado                            | [Variáveis e arrays](/pt/guide/variables-and-arrays)                                      |
| `Number()`, `trim()` e `toFixed()` para o que é digitado e o que é lido            | [Strings e números](/pt/guide/strings-and-numbers)                                        |
| Um `Expense` compartilhado entre componentes por props tipadas                     | [Objetos e funções](/pt/guide/objects-and-functions), [Componentes](/pt/guide/components) |
| Estilos com escopo para os cards, as cores e o espaçamento                         | [Layout e estilo](/pt/guide/layout-and-style)                                             |

## A tela {#the-screen}

A tela de lista em Vue. A [página inicial](/pt/#stage-title) a compara parte por parte com as versões em React e Dart e com o que o Mavis Compiler escreve a partir delas. Os arquivos completos estão no repositório: [Expenses.tsx](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/react/Expenses.tsx), [expenses.dart](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/dart/expenses.dart), o [Views/Expenses.swift](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/ios/Expenses.swiftpm/Sources/Views/Expenses.swift) do SwiftUI e o [ui/Expenses.kt](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/android/Expenses/src/main/kotlin/com/example/expenses/ui/Expenses.kt) do Compose.

<<< ../../../examples/expenses/src/Expenses.vue [Expenses.vue]

## Uma despesa {#one-expense}

Uma linha, como ela é escrita e como é gerada para cada destino.

::: code-group

<<< ../../../examples/expenses/src/ExpenseRow.vue [ExpenseRow.vue]

<<< ../../../examples/expenses/react/ExpenseRow.tsx [ExpenseRow.tsx]

<<< ../../../examples/expenses/ios/Expenses.swiftpm/Sources/Views/ExpenseRow.swift [ExpenseRow.swift]

<<< ../../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/ui/ExpenseRow.kt [ExpenseRow.kt]

:::

## O que é uma despesa {#what-an-expense-is}

::: code-group

<<< ../../../examples/expenses/src/models.ts [models.ts]

<<< ../../../examples/expenses/ios/Expenses.swiftpm/Sources/Models/Expense.swift [Expense.swift]

<<< ../../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/model/Expense.kt [Expense.kt]

:::

## O app ao redor {#the-app-around-them}

::: code-group

<<< ../../../examples/expenses/ios/Expenses.swiftpm/Sources/App/ExpensesApp.swift [ExpensesApp.swift]

<<< ../../../examples/expenses/ios/Expenses.swiftpm/Package.swift [Package.swift]

<<< ../../../examples/expenses/android/Expenses/src/main/kotlin/com/example/expenses/MainActivity.kt [MainActivity.kt]

<<< ../../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/Main.kt [Main.kt]

:::

[Onde vai cada arquivo gerado](/pt/guide/project-layout)

## Gerando de novo {#building-it-again}

A partir de `examples/expenses` em um checkout com build feito, estes comandos regeneram os quatro projetos nativos versionados a partir do código Vue. As outras entradas são `react/Expenses.tsx`, `dart/expenses.dart` e `nativescript/src/app.ts`.

```sh
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --out ios
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --platform desktop --out macos
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --out android
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --platform desktop --out desktop
```

Os testes do compilador comparam a saída do Vue com esses arquivos. As quatro versões rodam o mesmo teste de interação no desktop, que inclui adicionar, pagar, filtrar e remover uma despesa.
