import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SHOP = `<script setup lang="ts">
import { ref } from 'vue'
import { isPurchased, productPrice, purchase, restorePurchases } from '@getcortexlabs/mavis-compiler/native'

const status = ref('')

async function buy() {
  const price = (await productPrice('pro')) ?? 'None'
  const bought = await purchase('coins', true)
  status.value = bought && (await isPurchased('pro')) ? price : 'No'
  if (!(await restorePurchases())) status.value = 'Store unavailable'
}
</script>

<template>
  <Column>
    <Text :text="status" />
    <Button text="Buy" @click="buy" />
  </Column>
</template>
`

function build(
  files: Record<string, string>,
  entry: string,
  target: Target,
  platform: Platform = 'mobile',
) {
  const dir = mkdtempSync(join(root, '.mavis-purchases-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text)
  const result = compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    platform,
    app: { name: 'Shop', identifier: 'com.example.shop' },
  })
  return { dir, result }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

describe('purchases', () => {
  it.each<Platform>(['mobile', 'desktop'])('sells with StoreKit 2 on %s', (platform) => {
    const { result } = build({ 'Shop.vue': SHOP }, 'Shop.vue', 'swiftui', platform)
    expect(result.diagnostics).toEqual([])
    const view = file(result, 'Views/Shop.swift')
    expect(view).toContain('await productPrice(productId: "pro")')
    expect(view).toContain('await purchase(productId: "coins", consume: true)')
    expect(view).toContain('await restorePurchases()')
    expect(file(result, 'Support/MvPurchases.swift')).toContain('try await AppStore.sync()')
  })

  it('sells with Google Play Billing on Android, and nothing on the desktop', () => {
    const android = build({ 'Shop.vue': SHOP }, 'Shop.vue', 'compose').result
    expect(android.diagnostics).toEqual([])
    expect(file(android, 'ui/Shop.kt')).toContain('purchase("coins", true)')
    expect(file(android, 'build.gradle.kts')).toContain('com.android.billingclient:billing:8.3.0')
    expect(file(android, 'platform/MavisPurchases.kt')).toContain('object MvPurchases')
    const desktop = build({ 'Shop.vue': SHOP }, 'Shop.vue', 'compose', 'desktop').result
    expect(desktop.diagnostics).toEqual([])
    expect(file(desktop, 'build.gradle.kts')).not.toContain('billingclient')
    expect(file(desktop, 'platform/MavisPurchases.kt')).toContain(
      'suspend fun restorePurchases(): Boolean = false',
    )
  })

  it('is a function that resolves, so it is awaited', () => {
    const { result } = build(
      {
        'Shop.vue': SHOP.replace(
          "const bought = await purchase('coins', true)",
          "const bought = true\n  purchase('coins')",
        ),
      },
      'Shop.vue',
      'swiftui',
    )
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      'purchase finishes later: await it in an async function',
    ])
  })
})
