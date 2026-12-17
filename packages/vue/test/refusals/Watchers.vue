<script setup lang="ts">
import { ref, watch, watchEffect } from 'vue'

interface Point {
  x: number
}

const count = ref(0)
const total = ref(0)
const names = ref(['Ana'])
const point = ref<Point>({ x: 0 })

function announce(value: number) {
  total.value = value
}

watch([count, total], (values) => {})
watch(names, () => {})
watch(names, (value, previous) => {}, { deep: true })
watch(count, async () => {})
watch(count, (value, previous, onCleanup) => {})
watch(count, () => {}, { flush: 'sync' })
watch(count, () => {}, { deep: 2 })
watch(point, () => {})
watch(count, announce)
watch(
  count,
  (value, previous) => {
    total.value = value
  },
  { immediate: true },
)
watchEffect(async () => {})
watchEffect((onCleanup) => {})
watchEffect(() => {}, { flush: 'post' })
const stop = watch(count, () => {})
</script>

<template>
  <Text :text="`${count} ${total}`" />
</template>
