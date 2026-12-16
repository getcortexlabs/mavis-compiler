<script setup lang="ts">
import { useRouter, useRoute } from 'vue-router-ns'
const router = useRouter()
const route = useRoute()
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label :text="'Visiting ' + route.params.id" fontSize="24" />
      <Label :text="route.path" />
      <Button text="Show map" @tap="router.push(`/saved/${route.params.id}/map`)" />
      <Button text="Back" @tap="router.back()" />
      <Button text="Start exploring" @tap="router.backToRoot({ frame: 'explore' })" />
    </StackLayout>
  </Page>
</template>
