import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-stores-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(dir: string, entry: string, target: Target) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Shop', identifier: 'com.example.shop' },
  })
}

const file = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const item = `export interface Item {
  name: string
  price: number
}
`

const vue: Record<string, string> = {
  'item.ts': item,
  'cart.ts': `import { computed, ref } from 'vue'
import type { Item } from './item'

export const items = ref<Item[]>([])
export const total = computed(() => items.value.reduce((sum, item) => sum + item.price, 0))

export function add(item: Item) {
  items.value.push(item)
}

export function clear() {
  items.value = []
}
`,
  'App.vue': `<script setup lang="ts">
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
`,
  'Summary.vue': `<script setup lang="ts">
import { computed } from 'vue'
import { items, total } from './cart'

const label = computed(() => 'Total: ' + total.value + ' for ' + items.value.length)
</script>

<template>
  <Text :text="label" />
</template>
`,
}

const pinia: Record<string, string> = {
  'item.ts': item,
  'stores/cart.ts': `import { defineStore } from 'pinia'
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
`,
  'App.vue': `<script setup lang="ts">
import { useCartStore } from './stores/cart'
import Summary from './Summary.vue'

const cart = useCartStore()
</script>

<template>
  <Column>
    <Text :text="'Items: ' + cart.items.length" />
    <Button text="Add" @click="cart.add({ name: 'Tea', price: 4 })" />
    <Button text="Clear" @click="cart.clear" />
    <Summary />
  </Column>
</template>
`,
  'Summary.vue': `<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useCartStore } from './stores/cart'

const { items, total } = storeToRefs(useCartStore())
const label = computed(() => 'Total: ' + total.value + ' for ' + items.value.length)
</script>

<template>
  <Text :text="label" />
</template>
`,
}

const piniaOptions: Record<string, string> = {
  ...pinia,
  'stores/cart.ts': `import { defineStore } from 'pinia'
import type { Item } from '../item'

export const useCartStore = defineStore('cart', {
  state: () => ({ items: [] as Item[] }),
  getters: {
    total: (state) => state.items.reduce((sum, item) => sum + item.price, 0),
  },
  actions: {
    add(item: Item) {
      this.items.push(item)
    },
    clear() {
      this.items = []
    },
  },
})
`,
}

const react: Record<string, string> = {
  'item.ts': item,
  'cart.tsx': `import { createContext, useContext, useState, type ReactNode } from 'react'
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

  return <CartContext.Provider value={{ items, total, add, clear }}>{children}</CartContext.Provider>
}

export function useCart(): Cart {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart is used inside CartProvider')
  return cart
}
`,
  'App.tsx': `import { CartProvider } from './cart'
import Shop from './Shop'

export default function App() {
  return (
    <CartProvider>
      <Shop />
    </CartProvider>
  )
}
`,
  'Shop.tsx': `import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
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
`,
  'Summary.tsx': `import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCart } from './cart'

export default function Summary() {
  const cart = useCart()
  return <Text>{'Total: ' + cart.total + ' for ' + cart.items.length}</Text>
}
`,
}

const zustand: Record<string, string> = {
  'item.ts': item,
  'cart.ts': `import { create } from 'zustand'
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
  add: (item) => set((state) => ({ items: [...state.items, item], total: state.total + item.price })),
  clear: () => set({ items: [], total: 0 }),
}))
`,
  'App.tsx': `import { Column } from '@getcortexlabs/mavis-compiler-react/ui'
import Shop from './Shop'

export default function App() {
  return (
    <Column>
      <Shop />
    </Column>
  )
}
`,
  'Shop.tsx': `import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCartStore } from './cart'
import Summary from './Summary'

export default function Shop() {
  const items = useCartStore((state) => state.items)
  const { add, clear } = useCartStore()
  return (
    <Column>
      <Text>{'Items: ' + items.length}</Text>
      <Button onClick={() => add({ name: 'Tea', price: 4 })}>Add</Button>
      <Button onClick={clear}>Clear</Button>
      <Summary />
    </Column>
  )
}
`,
  'Summary.tsx': `import { Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCartStore } from './cart'

export default function Summary() {
  const cart = useCartStore()
  return <Text>{'Total: ' + cart.total + ' for ' + cart.items.length}</Text>
}
`,
}

describe.each([
  { name: 'a Vue store', files: vue, entry: 'App.vue', shows: 'App.swift', derived: true },
  {
    name: 'a Zustand store',
    files: zustand,
    entry: 'App.tsx',
    shows: 'Shop.swift',
    derived: false,
  },
  { name: 'a Pinia store', files: pinia, entry: 'App.vue', shows: 'App.swift', derived: true },
  {
    name: 'a Pinia options store',
    files: piniaOptions,
    entry: 'App.vue',
    shows: 'App.swift',
    derived: true,
  },
  { name: 'a React context', files: react, entry: 'App.tsx', shows: 'Shop.swift', derived: true },
])('state that every screen shares, in $name', ({ files, entry, shows, derived }) => {
  it('is one observable object for the whole app in Swift', () => {
    const result = build(project(files), entry, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'CartStore.swift')
    expect(store).toContain('@Observable\nfinal class CartStore {')
    expect(store).toContain('static let shared = CartStore()')
    expect(store).toContain('var items: [Item] = []')
    expect(store).toContain(derived ? 'var total: Int {' : 'var total: Int = 0')
    expect(file(result, shows)).toContain(
      'Text(verbatim: "Items: \\(CartStore.shared.items.count)")',
    )
    expect(file(result, shows)).toContain(
      'private func clear() {\n        CartStore.shared.items = []',
    )
    expect(file(result, 'Summary.swift')).toContain('CartStore.shared.total')
  })

  it('is an object whose states Compose observes in Kotlin', () => {
    const result = build(project(files), entry, 'compose')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'CartStore.kt')
    expect(store).toContain('object CartStore {')
    expect(store).toContain('var items: List<Item> by mutableStateOf(listOf<Item>())')
    expect(store).toContain(
      derived ? 'val total: Long get() =' : 'var total: Long by mutableStateOf(0L)',
    )
    expect(result.files.map(({ contents }) => contents).join('\n')).toContain('CartStore.items = ')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, entry, 'swiftui')
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })
})

describe('what a store takes', () => {
  it('binds a ref of a Vue store with v-model', () => {
    const result = build(
      project({
        'settings.ts': `import { ref } from 'vue'

export const name = ref('')
`,
        'App.vue': `<script setup lang="ts">
import { name } from './settings'
</script>

<template>
  <Input v-model="name" placeholder="Name" />
</template>
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'App.swift')).toContain('Bindable(SettingsStore.shared).name')
  })

  it('takes useMemo and setters from a React provider', () => {
    const result = build(
      project({
        'counter.tsx': `import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

const CounterContext = createContext({ count: 0, doubled: 0, setCount: (count: number) => {} })

export function CounterProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0)
  const doubled = useMemo(() => count * 2, [count])
  return <CounterContext.Provider value={{ count, doubled, setCount }}>{children}</CounterContext.Provider>
}

export const useCounter = () => useContext(CounterContext)
`,
        'App.tsx': `import { Button, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import { useCounter } from './counter'

export default function App() {
  const { count, doubled, setCount } = useCounter()
  return <Button onClick={() => setCount(count + 1)}>{'Doubled: ' + doubled}</Button>
}
`,
      }),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'CounterStore.swift')).toContain('var doubled: Int {')
    expect(file(result, 'App.swift')).toContain('CounterStore.shared.count = render_count + 1')
  })
})

describe('what is refused about stores', () => {
  it('says where a store is refused, and refuses what reads it', () => {
    const result = build(
      project({
        'App.vue': `<script setup lang="ts">
import { count } from './counter'
</script>

<template>
  <Text :text="'Count: ' + count" />
</template>
`,
        'counter.ts': `import { ref } from 'vue'

export const count = ref(0)
export let label = 'Count'
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ span, message }) => `${span.file}: ${message}`)).toEqual([
      'App.vue: count cannot be read: the file that declares it is refused',
      'counter.ts: A .ts file that holds state declares refs, computed values, functions and types, for now',
    ])
  })

  it('says what of an options store is not read yet', () => {
    const result = build(
      project({
        'App.vue': `<script setup lang="ts">
import { useCounterStore } from './counter'

const counter = useCounterStore()
</script>

<template>
  <Text :text="'Count: ' + counter.count + counter.times(2)" />
</template>
`,
        'counter.ts': `import { defineStore } from 'pinia'

export const useCounterStore = defineStore('counter', {
  state: () => ({ count: 0 }),
  getters: {
    times: (state) => (by: number) => state.count * by,
  },
  hydrate() {},
})
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ span, message }) => `${span.file}: ${message}`)).toEqual([
      'App.vue: useCounterStore cannot be read: the file that declares it is refused',
      'App.vue: counter.count cannot be read: the file that declares it is refused',
      'counter.ts: A getter takes the state, or nothing, and only returns an expression, as in total: (state) => state.items.length',
      'counter.ts: An options store takes state, a function that returns an object, getters that take the state and only return an expression, and actions written as methods, for now',
    ])
  })

  it('refuses $reset of a setup store', () => {
    const result = build(
      project({
        ...pinia,
        'App.vue': `<script setup lang="ts">
import { useCartStore } from './stores/cart'

const cart = useCartStore()
</script>

<template>
  <Button text="Reset" @click="cart.$reset()" />
</template>
`,
      }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      '$reset gives the state of an options store back: a setup store declares a function of its own that does it',
    ])
  })
})

describe('a Pinia options store', () => {
  const files: Record<string, string> = {
    'item.ts': `export interface Item {
  name: string
  price: number
}

export interface Owner {
  name: string
  email: string
}
`,
    'stores/cart.ts': `import { defineStore } from 'pinia'
import type { Item, Owner } from '../item'

export const useCartStore = defineStore('cart', {
  state: () => ({
    items: [] as Item[],
    discount: 0,
    owner: { name: 'Ana', email: 'ana@example.com' } as Owner,
  }),
  getters: {
    total: (state) => state.items.reduce((sum, item) => sum + item.price, 0),
    count(): number {
      return this.items.length
    },
    toPay(): number {
      return this.total - this.discount
    },
  },
  actions: {
    add(item: Item) {
      this.items.push(item)
      this.remember(item.name)
    },
    remember(name: string) {
      this.owner.name = name
    },
    clear() {
      this.$reset()
    },
  },
})
`,
    'App.vue': `<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useCartStore } from './stores/cart'

const cart = useCartStore()
const { toPay } = storeToRefs(cart)

function sale() {
  cart.$patch({ discount: 2, owner: { email: 'sale@example.com' } })
}

function empty() {
  cart.$patch((state) => {
    state.items = []
    state.discount = 0
  })
}
</script>

<template>
  <Column>
    <Text :text="'Items: ' + cart.count + ', to pay ' + toPay" />
    <Text :text="cart.owner.name + ' ' + cart.owner.email" />
    <Button text="Add" @click="cart.add({ name: 'Tea', price: 4 })" />
    <Button text="Sale" @click="sale" />
    <Button text="Empty" @click="empty" />
    <Button text="Clear" @click="cart.clear" />
    <Button text="Reset" @click="cart.$reset()" />
  </Column>
</template>
`,
  }

  it('gives its state, getters and actions to SwiftUI', () => {
    const result = build(project(files), 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'CartStore.swift')
    expect(store).toContain('var items: [Item] = []')
    expect(store).toContain('var discount: Int = 0')
    expect(store).toContain('var count: Int {')
    expect(store).toContain('var toPay: Int {')
    const app = file(result, 'App.swift')
    expect(app).toContain('CartStore.shared.items.append(item)')
    expect(app).toContain('remember(item.name)')
    expect(app).toContain('CartStore.shared.owner.name = name')
    expect(app).toContain(
      'CartStore.shared.discount = 2\n        CartStore.shared.owner.email = "sale@example.com"',
    )
    expect(app).toContain('CartStore.shared.items = []\n        CartStore.shared.discount = 0')
    expect(app).toContain(
      'CartStore.shared.items = []\n        CartStore.shared.discount = 0\n        CartStore.shared.owner = Owner(name: "Ana", email: "ana@example.com")',
    )
  })

  it('gives its state, getters and actions to Compose', () => {
    const result = build(project(files), 'App.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const store = file(result, 'CartStore.kt')
    expect(store).toContain('var discount: Long by mutableStateOf(0L)')
    expect(store).toContain('val toPay: Long get() =')
    const all = result.files.map(({ contents }) => contents).join('\n')
    expect(all).toContain('CartStore.owner.email = "sale@example.com"')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project(files)
    const result = build(dir, 'App.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const out = join(dir, 'out')
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
      .map(({ path, contents }) => {
        const written = join(out, path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths).stderr).toBe('')
  })
})

describe('bounded conversations in a shared store', () => {
  const source = `import { ref } from 'vue'
export interface Plan { label: string }
export const dates = [{ label: 'Friday' }, { label: 'Sunday' }] as const
export const plans = ref<Record<string, Plan>>({})
export const chats = ref<Record<string, string[]>>({})
export function reserve(id:string, proposed: Plan) {
  if(!dates.some((choice)=> choice.label === proposed.label)) throw new Error('Invalid date')
  plans.value = {...plans.value, [id]: proposed}
}
export function plan(id: string): Plan {
  return plans.value[id] ?? { label: dates[0].label }
}
export function send(id: string, message: string) {
  const text = message.trim()
  if (!text) return
  chats.value = Object.fromEntries([
    ...Object.entries(chats.value).filter(([key]) => key !== id),
    [id, [...(chats.value[id] ?? []), text].slice(-30)],
  ].slice(-12))
}`
  const view = `<script setup lang="ts">
import { computed, ref } from 'vue'
import { plan, reserve, send, chats } from './chat'
const name = ref<string | null>(null)
const title = computed(() => plan('first').label)
const size = computed(() => Object.keys(chats.value).length)
function add() {
  try {
    reserve('first',plan('first'))
    send('first', name.value || 'Guest')
  } catch (e) {
    name.value = (e as Error).message
  }
}
</script>
<template><Column>
  <Text :text="title" />
  <Text v-if="size" :text="size" />
  <Button @click="add">Add</Button>
</Column></template>`
  const example = (code = source) => project({ 'chat.ts': code, 'Room.vue': view })
  it('retains the latest pairs, accepts a known index and keys the computed by record revision', () => {
    const dir = example()
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'Room.vue', target)
      expect(result.diagnostics).toEqual([])
      const output = result.files.map((f) => f.contents).join('\n')
      expect(output).toContain(
        target === 'swiftui' ? '.plans.revision' : '.takeIf { it.isNotEmpty() }',
      )
      expect(output).toContain(target === 'swiftui' ? 'try reserve("first",' : 'reserve("first",')
      expect(output).toContain(
        target === 'swiftui' ? '_ proposed: Plan) throws' : 'throw Exception("Invalid date")',
      )
      expect(output).toContain(target === 'swiftui' ? '.refreshing(id,' : '.mvRefresh(id,')
      expect(output).toContain(target === 'swiftui' ? 'keeping: 12)' : ', 12)')
      if (target === 'swiftui' && hasSwift) {
        const paths = result.files
          .filter((f) => f.path.endsWith('.swift') && f.path.includes('/Sources/'))
          .map((f) => {
            const path = join(dir, f.path)
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, f.contents)
            return path
          })
        const checked = typecheck(paths)
        expect(checked.status, checked.stderr).toBe(0)
      }
    }
  }, 60000)
  it.each(["reserve('first', plan('first'))", 'reserve'])(
    'requires a catch when an event calls %s directly',
    (action) => {
      const dir = project({
        'chat.ts': source,
        'Room.vue': view.replace('@click="add"', `@click="${action}"`),
      })
      const result = build(dir, 'Room.vue', 'swiftui')
      expect(result.files).toEqual([])
      expect(result.diagnostics.map((d) => d.message)).toContain(
        'Call this throwing action inside a try with a catch',
      )
    },
  )
  it.each([
    ['key !== id', "key !== 'other'"],
    ['key !== id', 'key === id'],
    ['([key]) => key !== id', '([key]) => { console.log(key); return key !== id }'],
    ['.slice(-12)', '.slice(12)'],
    ['dates[0]', 'dates[2]'],
  ])('refuses an unchecked record or position when %s becomes %s', (before, after) => {
    const result = build(example(source.replace(before, after)), 'Room.vue', 'swiftui')
    expect(result.files).toEqual([])
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === (before === 'dates[0]' ? 'unsupported-position' : 'unsupported-expression'),
      ),
    ).toBe(true)
  })
})

describe('static catalog projections', () => {
  const dataset = {
    'data.ts': `export interface Place {id:string; city:string}
export const places:Place[]=[{id:'sp',city:'São Paulo'},{id:'ba',city:'Salvador'}]`,
    'search.ts': String.raw`import {places,type Place} from './data'
export const price = (n:number)=>Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.')
export function results(query:string, ids:string[]) {
  const key=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  const term=key(query.trim())
  const rows=places.filter(p=>key(p.city).includes(term))
  const byId=new Map(rows.map(row=>[row.id,row]))
  return ids.flatMap(id=>{const place=byId.get(id); return place?[place]:[]})
}`,
    'App.vue': `<script setup lang="ts">
import {computed,ref} from 'vue'
import {results,price} from './search'
import {places} from './data'
const selected=places.find(p=>p.id==='sp')!
const value=ref('sao paulo')
const rows=computed(()=>results(value.value,[...new Set(['sp','ba','sp'])]).map(place=>({place,city:place.city})))
const amount=computed(()=>price(1240.6))
</script>
<template><Screen><Column><Text>{{ selected.city }} {{ amount }}</Text>
<Text v-for="row in rows" :key="row.place.id">{{row.city}}</Text></Column></Screen></template>`,
  }
  it('preserves the order of requested keys and ignores missing entries on both targets', () => {
    const dir = project(dataset)
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(dir, 'App.vue', target)
      expect(result.diagnostics).toEqual([])
      const swift = target === 'swiftui'
      const view = file(result, swift ? 'App.swift' : 'App.kt')
      expect(view).toContain(
        swift ? 'decomposedStringWithCanonicalMapping' : 'Normalizer.normalize',
      )
      expect(view).toContain(swift ? 'MvMap<Place>' : 'associateBy')
      expect(view).toContain(swift ? 'compactMap' : 'mapNotNull')
      expect(view).toContain(swift ? 'seen.insert' : '.distinct()')
      expect(view).toContain('RowsItem')
      expect(view).toContain(String.raw`\B(?=`)
    }
  })
  it('does not turn an unknown catalog ID into a forced lookup', () => {
    const result = build(
      project({ ...dataset, 'App.vue': dataset['App.vue'].replace("==='sp'", "==='none'") }),
      'App.vue',
      'swiftui',
    )
    expect(result.diagnostics.some((d) => d.code === 'unsupported-declaration')).toBe(true)
  })
  it('does not discard side effects from a flatMap body', () => {
    const result = build(
      project({
        ...dataset,
        'search.ts': dataset['search.ts'].replace('return place?', 'console.log(id);return place?'),
      }),
      'App.vue',
      'compose',
    )
    expect(result.diagnostics.length).toBeGreaterThan(0)
    expect(result.files).toHaveLength(0)
  })
})
