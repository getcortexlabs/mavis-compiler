---
title: 'Fluxos de UI'
description: 'Cenários de toques, digitação e verificações, escritos uma vez em JSON e executados no app em um simulador de iOS e em um emulador de Android.'
---

# Fluxos de UI

Um fluxo é um cenário que uma pessoa percorre: o que ela toca e digita, e o que vê depois. Ele é escrito uma vez, em JSON, e `--flow` o executa no app que `--run` abre, em um simulador de iOS por meio do XCUITest e em um dispositivo ou emulador de Android por meio do adb. O mesmo fluxo roda em um app escrito em Vue, React ou Dart, e nos dois destinos.

```json [flows/add-expense.json]
{
  "name": "Add an expense",
  "steps": [
    { "see": "Expenses" },
    { "tap": "Add" },
    { "type": "Coffee", "into": "What was it for?" },
    { "type": "4.5", "into": "How much?" },
    { "tap": "Save" },
    { "see": "Coffee" },
    { "see": "1085.90 in all" }
  ]
}
```

```sh
mavis-compiler build src/Expenses.vue --app Expenses --out ios --run \
  --flow flows/add-expense.json --flow flows/pay-from-details.json
mavis-compiler build src/Expenses.vue --app Expenses --out android --target compose --run \
  --flow flows/add-expense.json --flow flows/pay-from-details.json
```

Cada fluxo começa com o app recém-instalado, sem nada do que ele guardou. Uma view é encontrada pelo que a tela mostra: seu texto, o rótulo pelo qual ela é lida em voz alta, como `Add` para uma ação da barra de ferramentas desse tipo, ou o placeholder de um campo. O que o sistema mostra por cima do app é encontrado do mesmo jeito, como `{ "tap": "Allow" }` para o alerta que pede uma permissão e, no iOS, o banner de uma notificação pelo seu título.

| Passo                                   | O que faz                                                                           |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| `{ "tap": "Save" }`                     | Espera até 10 segundos por uma view que mostre `Save` e toca nela                   |
| `{ "see": "Coffee" }`                   | Espera até 10 segundos por uma view que mostre `Coffee`                             |
| `{ "absent": "Rent" }`                  | Espera até 5 segundos para que nenhuma view mostre `Rent`                           |
| `{ "type": "Coffee", "into": "Title" }` | Toca no campo que mostra `Title`, seu placeholder ou seu texto, e digita            |
| `{ "back": true }`                      | Volta: o botão de voltar da barra de navegação no iOS, a tecla de voltar no Android |
| `{ "open": "shop://item/42" }`          | Abre um [link](/pt/guide/links), como outro app faria, e deixa o app abri-lo        |
| `{ "wait": 2 }`                         | Espera essa quantidade de segundos, até 60                                          |

O comando diz como cada fluxo foi e termina com uma falha quando algum não passou. Uma falha nomeia o fluxo, o passo e a linha em que ele está escrito:

```
flows/add-expense.json:9: error: Add an expense, step 6, see "Coffee": Nothing on the screen shows "Coffee"
```

Um erro em um fluxo é apontado onde ele está escrito, antes de qualquer build.

## Como ele é executado {#how-it-plays}

No iOS, o Mavis Compiler escreve um pequeno projeto Xcode em `<out>/.build/driver`, cujo teste de UI controla qualquer app instalado pelo seu bundle identifier. `xcodebuild test-without-building` o executa uma vez para cada fluxo e passa a ele o app e os passos por `TEST_RUNNER_MAVIS_APP` e `TEST_RUNNER_MAVIS_FLOW`. Com um `ios.storekit` em `mavis.json`, ele abre uma sessão de teste do StoreKit para o app, que [vende os produtos desse arquivo](/pt/guide/purchases#testing-on-a-simulator). Um link que abre o app pergunta antes, como o iOS faz, e o driver confirma.

No Android, cada fluxo limpa os dados do app e o abre, lê a tela com `uiautomator dump`, toca com `input tap`, digita com `input text` e volta com a tecla de voltar. O texto é digitado como o teclado do dispositivo faria, em ASCII.

## No CI {#in-ci}

O workflow de fluxos de UI executa os fluxos do exemplo Expenses toda noite, e quando é iniciado à mão, para Vue, React, Dart, NativeScript-Vue e React Native, em um emulador de Android e em um simulador de iOS.
