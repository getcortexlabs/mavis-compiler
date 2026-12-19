---
title: 'In-app purchases'
description: 'productPrice, purchase, isPurchased and restorePurchases sell products of the App Store with StoreKit 2 and of Google Play with Play Billing.'
---

# In-app purchases

Four built-ins sell the products of the store the app is installed from: StoreKit 2 on iOS and macOS, and Google Play Billing on Android.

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

| Built-in                 | Gives                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `productPrice(id)`       | The price as the person's store writes it, as `R$ 9,90`, or `null` when the store has no such product |
| `purchase(id, consume?)` | Whether it was bought. The store shows the price and asks; cancelled, it is `false`                   |
| `isPurchased(id)`        | Whether the person owns the product, or a subscription of it is active                                |
| `restorePurchases()`     | Whether the store answered. On iOS it syncs with the App Store, as Apple asks a Restore button to     |

A product bought again and again, as coins, is bought with `consume` set to `true`: on Android it is consumed, so it can be bought again. The others are acknowledged, as Google Play refunds a purchase that is not acknowledged in three days. StoreKit finishes each transaction, the ones that come later too, as one bought on another device.

The store checks its own signature: StoreKit gives only the transactions it verified, and Google Play only its own purchases. A purchase worth more than what the app unlocks, as credit kept on a server, is better verified again on that server.

## The products of each store

The ids are those of products made in each store:

- **App Store Connect**: the app with the Paid Applications agreement signed, and each product under In-App Purchases or Subscriptions. On a device, a Sandbox account of Users and Access buys without paying.
- **Google Play Console**: the app uploaded to a testing track, and each product under Monetize. The accounts in License testing buy without paying, on a device or an emulator with the Play Store and their account.

A desktop app made with Compose sells nothing: its prices are `null`, and its purchases `false`.

## Testing on a simulator

A StoreKit configuration file of Xcode, made with File › New › File › StoreKit Configuration File, holds products that a simulator sells without App Store Connect. `ios.storekit` in `mavis.json` gives it to [flows](/guide/flows), which start each run with no purchases, and buy without the store's sheet:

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
