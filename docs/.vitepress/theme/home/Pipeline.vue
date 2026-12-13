<script setup lang="ts">
import { drawPath } from '@rafaelaugusto/jolt/web/stroke'
import { withBase } from 'vitepress'
import { ref } from 'vue'
import { onceVisible, useMotion } from '../motion'
import { useText } from './text'

const root = ref<HTMLElement>()
const text = useText()

const sources = [
  { name: 'Vue', state: 'now' },
  { name: 'React', state: 'now' },
  { name: 'Dart', state: 'now' },
]
const targets = [
  { name: 'SwiftUI', state: 'now' },
  { name: 'Compose', state: 'now' },
]

useMotion((motion) => {
  const stops = [...root.value!.querySelectorAll<HTMLElement>('.pipe-stop')]
  const wires = [...root.value!.querySelectorAll<SVGPathElement>('.pipe-wire path')]
  const drawn = wires.map((wire) => drawPath(motion, wire, { progress: 0 }))
  return onceVisible(root.value!.querySelector('.pipe')!, () => {
    motion.animate(
      stops,
      { scale: [0.86, 1], opacity: [0, 1] },
      { type: 'spring', bounce: 0.35, duration: 700, stagger: 260 },
    )
    drawn.forEach((wire, index) => wire.animate(1, { duration: 600, delay: 280 + index * 260 }))
    motion.animate(
      [...root.value!.querySelectorAll<HTMLElement>('.pipe-chip')],
      { y: [12, 0], opacity: [0, 1] },
      { duration: 420, ease: 'easeOut', delay: 900, stagger: 70 },
    )
  })
})
</script>

<template>
  <section ref="root" class="band pipeline" aria-labelledby="pipeline-title">
    <header class="band-head">
      <p class="band-kicker">{{ text.pipeline.kicker }}</p>
      <h2 id="pipeline-title">{{ text.pipeline.title }}</h2>
      <p>{{ text.pipeline.text }}</p>
    </header>
    <div class="pipe">
      <div class="pipe-stop">
        <p class="pipe-name">{{ text.pipeline.frontend }}</p>
        <p class="pipe-file">Counter.vue · Counter.tsx · counter.dart</p>
        <ul>
          <li v-for="source in sources" :key="source.name" class="pipe-chip" :class="source.state">
            {{ source.name }}<span>{{ text.pipeline.now }}</span>
          </li>
        </ul>
      </div>
      <svg class="pipe-wire" viewBox="0 0 80 24" aria-hidden="true">
        <path d="M2 12H72L64 5L72 12L64 19" />
      </svg>
      <div class="pipe-stop middle">
        <p class="pipe-name">{{ text.pipeline.representation }}</p>
        <p class="pipe-file">{{ text.pipeline.holds }}</p>
        <ul>
          <li v-for="trait in text.pipeline.traits" :key="trait" class="pipe-chip plain">
            {{ trait }}
          </li>
        </ul>
      </div>
      <svg class="pipe-wire" viewBox="0 0 80 24" aria-hidden="true">
        <path d="M2 12H72L64 5L72 12L64 19" />
      </svg>
      <div class="pipe-stop">
        <p class="pipe-name">{{ text.pipeline.backend }}</p>
        <p class="pipe-file">Counter.swift · Counter.kt</p>
        <ul>
          <li v-for="target in targets" :key="target.name" class="pipe-chip" :class="target.state">
            {{ target.name }}<span>{{ text.pipeline.now }}</span>
          </li>
        </ul>
      </div>
    </div>
    <div class="closing">
      <a class="hero-button primary" :href="withBase(`${text.prefix}/guide/`)">{{
        text.pipeline.guide
      }}</a>
      <a class="hero-button" :href="withBase(`${text.prefix}/guide/status`)">{{
        text.pipeline.status
      }}</a>
    </div>
  </section>
</template>
