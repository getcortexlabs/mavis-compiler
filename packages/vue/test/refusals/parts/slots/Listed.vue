<script setup lang="ts">
defineProps<{ titles: string[] }>()
</script>

<template>
  <Column>
    <template v-for="(title, position) in titles" :key="title">
      <slot name="row" :title="title" :position="position" />
    </template>
  </Column>
</template>
