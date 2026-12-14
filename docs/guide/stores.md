# Values shared between screens

State that several components read, such as a cart, the signed in user or the settings, lives once for the whole app. In Vue it is a `.ts` file that declares refs and computed values. In React it is a context with its provider. A [Pinia](#a-pinia-store) store and a [Zustand](#a-zustand-store) store are ones too. They all become one store: an `@Observable` class in Swift and an object of Compose states in Kotlin.

## A store in Vue

A `.ts` file that declares `ref` and `computed` at its top level is a store. Its functions read and change its refs, and components import what they need from it:

```ts [cart.ts]
import { computed, ref } from 'vue'
import type { Item } from './item'

export const items = ref<Item[]>([])
export const total = computed(() => items.value.reduce((sum, item) => sum + item.price, 0))

export function add(item: Item) {
  items.value.push(item)
}

export function clear() {
  items.value = []
}
```

```vue [App.vue]
<script setup lang="ts">
import { items, add, clear } from './cart'
import Summary from './Summary.vue'
</script>

<template>
  <Column>
    <Text :text="'Items: ' + items.length" />
    <Button text="Add" @click="add({ name: 'Tea', price: 4 })" />
    <Button text="Clear" @click="clear" />
    <Summary />
  </Column>
</template>
```

```vue [Summary.vue]
<script setup lang="ts">
import { computed } from 'vue'
import { items, total } from './cart'

const label = computed(() => 'Total: ' + total.value + ' for ' + items.value.length)
</script>

<template>
  <Text :text="label" />
</template>
```

A component reads `items.value` in its script and `items` in its template, as it would a ref of its own, and can set it or bind it with `v-model`. When one screen adds an item, every screen that shows the cart changes.

## A Pinia store

A setup store of [Pinia](https://pinia.vuejs.org) is the same store. Its function declares refs, computed values and functions, and returns what components read. Install `pinia` in the project, so that its types are there:

```ts [stores/cart.ts]
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Item } from '../item'

export const useCartStore = defineStore('cart', () => {
  const items = ref<Item[]>([])
  const total = computed(() => items.value.reduce((sum, item) => sum + item.price, 0))

  function add(item: Item) {
    items.value.push(item)
  }

  function clear() {
    items.value = []
  }

  return { items, total, add, clear }
})
```

```vue [App.vue]
<script setup lang="ts">
import { useCartStore } from './stores/cart'

const cart = useCartStore()
</script>

<template>
  <Column>
    <Text :text="'Items: ' + cart.items.length" />
    <Button text="Add" @click="cart.add({ name: 'Tea', price: 4 })" />
    <Button text="Clear" @click="cart.clear" />
  </Column>
</template>
```

A component reads `cart.items` and calls `cart.add` as Pinia gives them, or takes the refs apart with `const { items, total } = storeToRefs(cart)`, which the template reads as they are and the script reads through `.value`. The store is named after its id, `'cart'` giving `CartStore`.

### An options store

An options store is the same store too. Its `state` returns the states with their first values, each `getter` takes the state, or reads `this`, and only returns an expression, and each action is a method that changes `this`:

```ts [stores/cart.ts]
import { defineStore } from 'pinia'
import type { Item } from '../item'

export const useCartStore = defineStore('cart', {
  state: () => ({ items: [] as Item[], discount: 0 }),
  getters: {
    total: (state) => state.items.reduce((sum, item) => sum + item.price, 0),
    toPay(): number {
      return this.total - this.discount
    },
  },
  actions: {
    add(item: Item) {
      this.items.push(item)
    },
  },
})
```

A component reads it and calls it as it does a setup store. `cart.$reset()` gives each state its first value again, which a setup store cannot do, as in Pinia. `cart.$patch({ discount: 2 })` changes the states it names, and an object written in place for a state that holds a model changes only the fields it names, as Pinia merges it. `cart.$patch((state) => { … })` changes the state in a function, in a store of either kind. A getter that returns a function, `$subscribe`, `$onAction` and plugins are refused for now.

## A context in React

A context, its provider and a hook that reads it make a store. The provider declares `useState`, values derived from them and functions, and gives them through `value`:

```tsx [cart.tsx]
import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Item } from './item'

interface Cart {
  items: Item[]
  total: number
  add: (item: Item) => void
  clear: () => void
}

const CartContext = createContext<Cart | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([])
  const total = items.reduce((sum, item) => sum + item.price, 0)

  function add(item: Item) {
    setItems([...items, item])
  }

  function clear() {
    setItems([])
  }

  return (
    <CartContext.Provider value={{ items, total, add, clear }}>{children}</CartContext.Provider>
  )
}

export function useCart(): Cart {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart is used inside CartProvider')
  return cart
}
```

```tsx [Shop.tsx]
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { useCart } from './cart'
import Summary from './Summary'

export default function Shop() {
  const { items, add, clear } = useCart()
  return (
    <Column>
      <Text>{'Items: ' + items.length}</Text>
      <Button onClick={() => add({ name: 'Tea', price: 4 })}>Add</Button>
      <Button onClick={clear}>Clear</Button>
      <Summary />
    </Column>
  )
}
```

```tsx [Summary.tsx]
import { Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { useCart } from './cart'

export default function Summary() {
  const cart = useCart()
  return <Text>{'Total: ' + cart.total + ' for ' + cart.items.length}</Text>
}
```

A component reads the context with `useContext(CartContext)` or with a hook such as `useCart()`, and takes it apart by name or reads `cart.items`. `<CartProvider>` shows what it wraps: the store already holds the state for the whole app. A value derived in the provider can be written as is or through `useMemo`, and its setters can be given as well.

## A Zustand store

A store of [Zustand](https://zustand.docs.pmnd.rs) is one too. Its values are the states of the store, and its functions change them with `set`. Install `zustand` in the project, so that its types are there:

```ts [cart.ts]
import { create } from 'zustand'
import type { Item } from './item'

interface Cart {
  items: Item[]
  total: number
  add: (item: Item) => void
  clear: () => void
}

export const useCartStore = create<Cart>()((set) => ({
  items: [],
  total: 0,
  add: (item) =>
    set((state) => ({ items: [...state.items, item], total: state.total + item.price })),
  clear: () => set({ items: [], total: 0 }),
}))
```

```tsx [Shop.tsx]
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { useCartStore } from './cart'

export default function Shop() {
  const items = useCartStore((state) => state.items)
  const { add, clear } = useCartStore()
  return (
    <Column>
      <Text>{'Items: ' + items.length}</Text>
      <Button onClick={() => add({ name: 'Tea', price: 4 })}>Add</Button>
      <Button onClick={clear}>Clear</Button>
    </Column>
  )
}
```

A component reads the store whole, takes it apart by name, or picks one member with a selector, `(state) => state.items`. `set` takes what it changes, or a function of the state that returns it, and `get()` reads the store. The store is named after its hook, `useCartStore` giving `CartStore`. Middleware, as `persist`, a selector that computes and `useShallow` are not supported yet: a value that outlives the app is [stored](/guide/storage).

## What it becomes

```swift [Stores/CartStore.swift]
@MainActor
@Observable
final class CartStore {
    static let shared = CartStore()

    var items: [Item] = []

    var total: Int {
        CartStore.shared.items.reduce(0) { sum, item in sum + item.price }
    }
}
```

```kotlin [model/CartStore.kt]
object CartStore {
    var items: List<Item> by mutableStateOf(listOf<Item>())
    val total: Long get() = CartStore.items.fold(0L) { sum, item -> (sum + item.price) }
}
```

A view reads `CartStore.shared.items` in Swift and `CartStore.items` in Kotlin, and SwiftUI and Compose redraw what reads it when it changes. Each component that calls a function of the store gets it as one of its own, as it does for [functions of `.ts` files](/guide/objects-and-functions#functions-that-components-share).

The store is named after its file in Vue, `cart.ts` giving `CartStore`, and after its provider in React, `CartProvider` giving `CartStore`. Its name cannot be the name of a component or of a type.

## What is not supported yet

A ref of a store can be [stored](/guide/storage#in-a-store), so that it outlives the app. A store file declares refs, computed values, functions and types: a `let`, a class or code that runs when the file loads is refused, and so is every component that reads it. `reactive` and `watch` in a store file are refused. A provider takes no props but its children, and a context with a default value but no provider is refused. A Vue composable or a React hook that holds its own state, one copy for each component that calls it, is a [composable or a hook](/guide/composables-and-hooks) rather than a store.
