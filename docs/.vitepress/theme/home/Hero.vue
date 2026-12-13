<script setup lang="ts">
import { pointerFollow } from '@rafaelaugusto/jolt/web/gestures'
import { press } from '@rafaelaugusto/jolt/web/press'
import { bind } from '@rafaelaugusto/jolt/web/values'
import { withBase } from 'vitepress'
import { ref } from 'vue'
import compiler from '../../../../packages/compiler/package.json'
import { useMotion } from '../motion'
import { useText } from './text'

const npm = `https://www.npmjs.com/package/${compiler.name}`

const root = ref<HTMLElement>()
const text = useText()

useMotion((motion) => {
  const all = <T extends HTMLElement>(selector: string) => [
    ...root.value!.querySelectorAll<T>(selector),
  ]
  motion.animate(
    all('h1 > span'),
    { y: [56, 0], opacity: [0, 1] },
    { duration: 900, ease: 'easeOut', stagger: 110 },
  )
  motion.animate(
    all('.hero-chip, .hero-lede, .hero-actions, .hero-command'),
    { y: [22, 0], opacity: [0, 1] },
    { duration: 700, ease: 'easeOut', delay: 320, stagger: 90 },
  )
  all('.hero-glow').forEach((glow, index) =>
    motion.animate(
      glow,
      { x: [0, index % 2 ? -46 : 52], y: [0, index % 2 ? 34 : -28], scale: [1, 1.14] },
      {
        duration: 7000 + index * 1600,
        ease: 'easeInOut',
        repeat: Infinity,
        repeatType: 'reverse',
      },
    ),
  )
  const actions = root.value!.querySelector<HTMLElement>('.hero-actions')!
  const primary = actions.querySelector<HTMLElement>('.primary')!
  const pull = pointerFollow(motion, actions, {
    range: { x: [-8, 8], y: [-5, 5] },
    spring: { stiffness: 190, damping: 17 },
  })
  bind(motion, primary, { x: pull.x, y: pull.y })
  all('.hero-actions a').forEach((link) =>
    press(motion, link, { scale: 0.95 }, { transition: 'snappy' }),
  )
})
</script>

<template>
  <section ref="root" class="hero">
    <span class="hero-glow gold" aria-hidden="true"></span>
    <span class="hero-glow rose" aria-hidden="true"></span>
    <span class="hero-glow violet" aria-hidden="true"></span>
    <p class="hero-chip">
      <span class="chip-dot"></span>Experimental ·
      <a :href="npm">{{ text.hero.packages }}</a>
    </p>
    <h1>
      <span>{{ text.hero.write }}</span>
      <span class="hero-accent">{{ text.hero.get }}</span>
    </h1>
    <p class="hero-lede">{{ text.hero.lede }}</p>
    <div class="hero-actions">
      <a class="hero-button primary" :href="withBase(`${text.prefix}/guide/quick-start`)">{{
        text.hero.start
      }}</a>
      <a class="hero-button" :href="withBase(`${text.prefix}/guide/example`)">{{
        text.hero.example
      }}</a>
    </div>
    <p class="hero-command">
      <span aria-hidden="true">$</span>
      <code>pnpm create @rafaelaugusto/mavis-compiler</code>
    </p>
    <details class="hero-options">
      <summary>{{ text.hero.options }}</summary>
      <pre><code>pnpm create @rafaelaugusto/mavis-compiler my-app --framework vue --platforms mobile,android --yes</code></pre>
    </details>
  </section>
</template>
