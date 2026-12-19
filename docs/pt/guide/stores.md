# Valores compartilhados entre telas

O estado que vários componentes leem, como um carrinho, o usuário logado ou as configurações, existe uma só vez para o app inteiro. No Vue, é um arquivo `.ts` que declara refs e valores computados. No React, é um contexto com o provider dele. Um store do [Pinia](#a-pinia-store) e um store do [Zustand](#a-zustand-store) também são. Todos viram um único store: uma classe `@Observable` no Swift e um objeto de estados do Compose no Kotlin.

## Um store no Vue {#a-store-in-vue}

Um arquivo `.ts` que declara `ref` e `computed` no nível mais alto é um store. As funções dele leem e mudam os refs dele, e os componentes importam dele o que precisam:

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

Um componente lê `items.value` no script e `items` no template, como leria um ref próprio, e pode atribuí-lo ou ligá-lo com `v-model`. Quando uma tela adiciona um item, toda tela que mostra o carrinho muda.

## Um store do Pinia {#a-pinia-store}

Um store de setup do [Pinia](https://pinia.vuejs.org) é o mesmo store. A função dele declara refs, valores computados e funções, e devolve o que os componentes leem. Instale o `pinia` no projeto, para que os tipos dele estejam lá:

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

Um componente lê `cart.items` e chama `cart.add` como o Pinia os entrega, ou separa os refs com `const { items, total } = storeToRefs(cart)`, que o template lê como estão e o script lê por `.value`. O store recebe o nome do id dele, e `'cart'` dá `CartStore`.

### Um store de opções {#an-options-store}

Um store de opções também é o mesmo store. O `state` dele devolve os estados com os primeiros valores, cada `getter` recebe o estado, ou lê `this`, e só devolve uma expressão, e cada action é um método que muda `this`:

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

Um componente lê e chama esse store como faz com um store de setup. `cart.$reset()` devolve a cada estado o primeiro valor dele, o que um store de setup não faz, como no Pinia. `cart.$patch({ discount: 2 })` muda os estados que nomeia, e um objeto escrito ali mesmo para um estado que guarda um modelo muda só os campos que nomeia, como o Pinia mescla. `cart.$patch((state) => { … })` muda o estado dentro de uma função, nos dois tipos de store. Um getter que devolve uma função, `$subscribe`, `$onAction` e plugins são recusados por enquanto.

## Um contexto no React {#a-context-in-react}

Um contexto, o provider dele e um hook que o lê formam um store. O provider declara `useState`, valores derivados deles e funções, e os entrega por `value`:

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
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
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
import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCart } from './cart'

export default function Summary() {
  const cart = useCart()
  return <Text>{'Total: ' + cart.total + ' for ' + cart.items.length}</Text>
}
```

Um componente lê o contexto com `useContext(CartContext)` ou com um hook como `useCart()`, e o separa por nome ou lê `cart.items`. `<CartProvider>` mostra o que envolve: o store já guarda o estado do app inteiro. Um valor derivado no provider pode ser escrito direto ou por meio de `useMemo`, e os setters dele também podem ser entregues.

## Um store do Zustand {#a-zustand-store}

Um store do [Zustand](https://zustand.docs.pmnd.rs) também é um store. Os valores dele são os estados do store, e as funções dele os mudam com `set`. Instale o `zustand` no projeto, para que os tipos dele estejam lá:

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
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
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

Um componente lê o store inteiro, o separa por nome, ou escolhe um membro com um seletor, `(state) => state.items`. `set` recebe o que muda, ou uma função do estado que devolve isso, e `get()` lê o store. O store recebe o nome do hook dele, e `useCartStore` dá `CartStore`. Middleware, como `persist`, um seletor que calcula e `useShallow` ainda não são suportados: um valor que sobrevive ao app é [guardado](/pt/guide/storage).

## No que ele se transforma {#what-it-becomes}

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

Uma view lê `CartStore.shared.items` no Swift e `CartStore.items` no Kotlin, e o SwiftUI e o Compose redesenham o que o lê quando ele muda. Cada componente que chama uma função do store a recebe como uma função própria, como acontece com as [funções de arquivos `.ts`](/pt/guide/objects-and-functions#functions-that-components-share).

O store recebe o nome do arquivo dele no Vue, e `cart.ts` dá `CartStore`, e o nome do provider dele no React, e `CartProvider` dá `CartStore`. O nome dele não pode ser o nome de um componente nem de um tipo.

## O que ainda não é suportado {#what-is-not-supported-yet}

Um ref de um store pode ser [guardado](/pt/guide/storage#in-a-store), para sobreviver ao app. Um arquivo de store declara refs, valores computados, funções e tipos: um `let`, uma classe ou código que executa quando o arquivo carrega é recusado, e todo componente que o lê também. `reactive` e `watch` em um arquivo de store são recusados. Um provider não recebe props além dos filhos dele, e um contexto com valor padrão mas sem provider é recusado. Um composable do Vue ou um hook do React que guarda estado próprio, uma cópia para cada componente que o chama, é um [composable ou hook](/pt/guide/composables-and-hooks) e não um store.
