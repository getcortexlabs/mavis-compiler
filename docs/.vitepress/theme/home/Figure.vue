<script setup lang="ts">
import { rollTo } from '@rafaelaugusto/jolt/web/text'
import { ref, watch } from 'vue'
import { useMotion } from '../motion'

const props = defineProps<{ value: string }>()

/** Vue renders the initial value. Subsequent updates share the same text surface. */
const first = props.value
const figure = ref<HTMLElement>()
const motion = useMotion()

watch(
  () => props.value,
  (value) => {
    const target = figure.value!
    // The detail page hides the totals while a payment can still change them.
    if (!target.getClientRects().length) {
      motion().release(target)
      target.textContent = value
      return
    }
    rollTo(motion(), target, value)
  },
)
</script>

<template>
  <b ref="figure" class="figure">{{ first }}</b>
</template>
