<script setup lang="ts">
import { scrollLinked } from '@rafaelaugusto/jolt/web/scroll'
import { ref } from 'vue'
import { useMotion } from './motion'

const root = ref<HTMLElement>()

useMotion((motion) => {
  const page = root.value!.closest<HTMLElement>('.VPDoc')!
  const opening = [...page.querySelectorAll<HTMLElement>('.vp-doc h1, .vp-doc h1 + p')]
  motion.animate(
    opening,
    { y: [18, 0], opacity: [0, 1] },
    { duration: 520, ease: 'easeOut', stagger: 90 },
  )
  const line = root.value!.querySelector<HTMLElement>('.reading-line')!
  line.hidden = false
  scrollLinked(
    motion,
    document,
    line,
    { scaleX: [0.001, 1] },
    { range: { element: page, start: 'start start', end: 'end end' } },
  )
})
</script>

<template>
  <div ref="root" class="reading" aria-hidden="true">
    <!-- Hidden until Jolt holds it: a scale written in CSS would multiply the one it drives. -->
    <div class="reading-line" hidden></div>
  </div>
</template>
