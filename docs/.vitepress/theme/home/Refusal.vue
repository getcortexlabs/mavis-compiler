<script setup lang="ts">
import { animateText } from '@rafaelaugusto/jolt/web/text'
import { withBase } from 'vitepress'
import { ref } from 'vue'
import { onceVisible, useMotion } from '../motion'
import { useText } from './text'

const terminal = ref<HTMLElement>()
const text = useText()

useMotion((motion) =>
  onceVisible(terminal.value!, () => {
    const lines = [...terminal.value!.querySelectorAll<HTMLElement>('.refusal-line')]
    lines.forEach((line, index) =>
      animateText(motion, line, {
        by: 'letter',
        duration: 240,
        stagger: 9,
        delay: 150 + index * 900,
      }),
    )
    motion.animate(
      [...document.querySelectorAll<HTMLElement>('.refusal-source mark')],
      { scale: [1, 1.08, 1] },
      { duration: 520, ease: 'easeInOut', delay: 200, stagger: 900 },
    )
  }),
)
</script>

<template>
  <section class="band refusal" aria-labelledby="refusal-title">
    <header class="band-head">
      <p class="band-kicker">{{ text.refusal.kicker }}</p>
      <h2 id="refusal-title">{{ text.refusal.title }}</h2>
      <p>{{ text.refusal.text }}</p>
      <a class="band-link" :href="withBase(`${text.prefix}/guide/refusals`)">{{
        text.refusal.link
      }}</a>
    </header>
    <div class="refusal-board">
      <pre
        class="refusal-source"
      ><code><span class="gutter">7</span>  visits.value = <mark>Math.min</mark>(visits.value + 1, 99)
<span class="gutter">13</span> &lt;Text :text="`Visits: ${visits}`" <mark>letterSpacing="2"</mark> /&gt;</code></pre>
      <div ref="terminal" class="refusal-terminal" role="img" :aria-label="text.refusal.terminal">
        <p class="refusal-line">
          src/Profile.vue:7:18: error: Math.min is not supported yet [unsupported-expression]
        </p>
        <p class="refusal-line">
          src/Profile.vue:13:39: error: letterSpacing is not supported on Text yet
          [unknown-attribute]
        </p>
      </div>
    </div>
  </section>
</template>
