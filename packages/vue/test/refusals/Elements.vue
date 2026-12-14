<script setup lang="ts">
import { ref } from 'vue'

const direction = ref('vertical')
</script>

<template>
  <Stack :axis="direction" dock="top">
    <DockLayout stretchLastChild="true" />
    <Text text="Title" outlineOffset="2" @click="direction = 'horizontal'">
      <Button text="Inside" />
    </Text>
  </Stack>
</template>
