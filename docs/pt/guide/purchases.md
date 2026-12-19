---
title: 'Compras no app'
description: 'productPrice, purchase, isPurchased e restorePurchases vendem produtos da App Store com o StoreKit 2 e do Google Play com o Play Billing.'
---

# Compras no app

Quatro funções nativas vendem os produtos da loja de onde o app foi instalado: o StoreKit 2 no iOS e no macOS, e o Google Play Billing no Android.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import {
  isPurchased,
  productPrice,
  purchase,
  restorePurchases,
} from '@getcortexlabs/mavis-compiler/native'

const price = ref('')
const pro = ref(false)
const coins = ref(0)

async function load() {
  price.value = (await productPrice('com.example.shop.pro')) ?? ''
  pro.value = await isPurchased('com.example.shop.pro')
}

async function buy() {
  pro.value = await purchase('com.example.shop.pro')
}

async function buyCoins() {
  if (await purchase('com.example.shop.coins', true)) coins.value += 100
}

async function restore() {
  await restorePurchases()
  pro.value = await isPurchased('com.example.shop.pro')
}
</script>
```

| Função nativa            | Devolve                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `productPrice(id)`       | O preço como a loja da pessoa o escreve, como `R$ 9,90`, ou `null` quando a loja não tem esse produto      |
| `purchase(id, consume?)` | Se a compra foi feita. A loja mostra o preço e pergunta; se for cancelada, o resultado é `false`           |
| `isPurchased(id)`        | Se a pessoa é dona do produto, ou se uma assinatura dele está ativa                                        |
| `restorePurchases()`     | Se a loja respondeu. No iOS, ela sincroniza com a App Store, como a Apple pede que um botão Restaurar faça |

Um produto comprado várias vezes, como moedas, é comprado com `consume` definido como `true`: no Android ele é consumido, e assim pode ser comprado de novo. Os outros são confirmados (acknowledged), porque o Google Play estorna uma compra que não é confirmada em três dias. O StoreKit finaliza cada transação, inclusive as que chegam depois, como uma comprada em outro dispositivo.

A loja confere a própria assinatura: o StoreKit entrega apenas as transações que verificou, e o Google Play apenas as suas próprias compras. Uma compra que vale mais do que aquilo que o app desbloqueia, como um crédito guardado em um servidor, é melhor verificada de novo nesse servidor.

## Os produtos de cada loja {#the-products-of-each-store}

Os ids são os de produtos criados em cada loja:

- **App Store Connect**: o app com o contrato Paid Applications assinado, e cada produto em In-App Purchases ou Subscriptions. Em um dispositivo, uma conta Sandbox de Users and Access compra sem pagar.
- **Google Play Console**: o app enviado para uma faixa de testes, e cada produto em Monetize. As contas em License testing compram sem pagar, em um dispositivo ou emulador com a Play Store e a conta delas.

Um app desktop feito com Compose não vende nada: seus preços são `null`, e suas compras `false`.

## Testando em um simulador {#testing-on-a-simulator}

Um arquivo de configuração StoreKit do Xcode, criado com File › New › File › StoreKit Configuration File, guarda produtos que um simulador vende sem o App Store Connect. `ios.storekit` no `mavis.json` entrega esse arquivo aos [flows](/pt/guide/flows), que começam cada execução sem compras e compram sem a tela da loja:

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "ios": { "storekit": "Products.storekit" }
}
```

```json [buy.flow.json]
{
  "name": "Buys Pro",
  "steps": [{ "tap": "Buy Pro" }, { "see": "Thanks for buying" }]
}
```
