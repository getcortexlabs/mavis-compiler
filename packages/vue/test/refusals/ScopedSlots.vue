<script setup lang="ts">
import { ref } from 'vue'
import Frame from './parts/Frame.vue'
import Listed from './parts/slots/Listed.vue'

const count = ref(0)
const titles = ref(['One', 'Two'])
</script>

<template>
  <Column>
    <slot :count="count" />
    <slot />
    <Frame v-slot="scope"><Text text="Taken whole" /></Frame>
    <Frame>
      <template #footer="{ total }"><Text text="Not handed" /></template>
    </Frame>
    <Listed :titles="titles">
      <template #row="{ ...rest }"><Text text="Rest" /></template>
    </Listed>
    <Listed :titles="titles">
      <template #row="{ title = 'None' }"><Text :text="title" /></template>
    </Listed>
    <Listed :titles="titles">
      <template #row="row"><Text text="Whole" /></template>
    </Listed>
    <Column v-slot="{ title }"><Text text="No component" /></Column>
  </Column>
</template>
