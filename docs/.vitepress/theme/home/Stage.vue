<script setup lang="ts">
import { fullEngine } from '@rafaelaugusto/jolt/web/engine'
import { drawPath } from '@rafaelaugusto/jolt/web/stroke'
import { withBase } from 'vitepress'
import { ref } from 'vue'
import { useMotion } from '../motion'
import CodeCard from './CodeCard.vue'
import { useText } from './text'
import type { Part } from './excerpts'
import Phone from './Phone.vue'

const part = ref<Part>('bar')
const text = useText()
const stage = ref<HTMLElement>()
const mavis = ref<HTMLElement>()
const thread = ref<SVGPathElement>()

useMotion((runtime) => {
  const motion = fullEngine(runtime)
  motion.animate(
    [...stage.value!.querySelectorAll<HTMLElement>('.code-card, .phone')],
    { y: [48, 0], opacity: [0, 1] },
    { duration: 800, ease: 'easeOut', delay: 250, stagger: 140 },
  )
  drawPath(motion, thread.value!, { progress: 0 }).animate(1, { duration: 1100, delay: 700 })
  const flight = motion.animate(
    mavis.value!,
    { path: 'M -230 150 C -170 -40 -70 -70 0 0', opacity: [0, 1, 1], scale: [0.7, 1] },
    { duration: 1300, ease: 'easeOut', delay: 500 },
  )
  flight.finished.then((landed) => {
    if (!landed) return
    motion.animate(
      mavis.value!,
      { y: [0, -9], rotate: [0, -3] },
      { duration: 1700, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' },
    )
  })
})
</script>

<template>
  <section ref="stage" class="stage" aria-labelledby="stage-title">
    <h2 id="stage-title" class="sr-only">{{ text.stage.title }}</h2>
    <CodeCard v-model="part" />
    <svg class="stage-thread" viewBox="0 0 200 120" aria-hidden="true">
      <path ref="thread" d="M4 96 C 60 96 60 24 110 24 S 170 60 196 60" />
    </svg>
    <div class="stage-device">
      <img
        ref="mavis"
        class="stage-mavis"
        :src="withBase('/logo.webp')"
        alt=""
        width="132"
        height="132"
      />
      <Phone @touch="part = $event" />
      <p class="stage-hint">{{ text.stage.hint }}</p>
    </div>
  </section>
</template>
