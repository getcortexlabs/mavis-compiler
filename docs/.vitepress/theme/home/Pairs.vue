<script setup lang="ts">
import { press } from '@rafaelaugusto/jolt/web/press'
import { viewportEnter } from '@rafaelaugusto/jolt/web/scroll'
import { withBase } from 'vitepress'
import { ref } from 'vue'
import { useMotion } from '../motion'
import { tokens } from './highlight'
import { useText } from './text'

/** Rows of the table in the guide, as they are written there. */
const pairs: [source: string, written: string][] = [
  ['const count = ref(0)', '@State private var count: Int = 0'],
  ['const isFull = computed(() => left.value === 0)', 'private var isFull: Bool { left == 0 }'],
  ['interface Todo { id: number; title: string }', '@Observable final class Todo { … }'],
  ['<Text v-for="todo in todos" :key="todo.id" … />', 'ForEach(todos, id: \\.id) { todo in … }'],
  [
    '<Input v-model="draft" placeholder="Name" />',
    'TextField(text: $draft) { Text(verbatim: "Name") }',
  ],
  [
    'items.value.reduce((sum, item) => sum + item.price, 0)',
    'items.reduce(0) { sum, item in sum + item.price }',
  ],
  ['watch(score, (value, previous) => { … })', '.onChange(of: score) { previous, value in … }'],
  [
    '<Action action="close" @click="close" />',
    'ToolbarItem(placement: .topBarLeading) { Button { … } }',
  ],
]

const root = ref<HTMLElement>()
const text = useText()

useMotion((motion) => {
  const rows = [...root.value!.querySelectorAll<HTMLElement>('.pair')]
  viewportEnter(motion, rows, {
    keyframes: { y: [30, 0], opacity: [0, 1] },
    transition: { duration: 620, ease: 'easeOut', stagger: 70 },
    threshold: 0.15,
  })
  rows.forEach((row) => press(motion, row, { scale: 0.985 }, { transition: 'snappy' }))
})
</script>

<template>
  <section ref="root" class="band pairs" aria-labelledby="pairs-title">
    <header class="band-head">
      <p class="band-kicker">{{ text.pairs.kicker }}</p>
      <h2 id="pairs-title">{{ text.pairs.title }}</h2>
      <p v-html="text.pairs.text"></p>
    </header>
    <ul class="pair-list">
      <li v-for="[source, written] in pairs" :key="source" class="pair">
        <code class="pair-source"
          ><span v-for="(token, index) in tokens(source, 'vue')" :key="index" :class="token.kind">{{
            token.text
          }}</span></code
        >
        <svg class="pair-arrow" viewBox="0 0 40 16" aria-hidden="true">
          <path d="M1 8h36M30 2l7 6-7 6" />
        </svg>
        <code class="pair-written"
          ><span
            v-for="(token, index) in tokens(written, 'swift')"
            :key="index"
            :class="token.kind"
            >{{ token.text }}</span
          ></code
        >
      </li>
    </ul>
    <a class="band-link" :href="withBase(`${text.prefix}/guide/views`)">{{ text.pairs.link }}</a>
  </section>
</template>
