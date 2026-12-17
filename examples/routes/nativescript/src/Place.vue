<script setup lang="ts">
import { ref } from 'nativescript-vue'
import { placeData } from './place-data'
import { useRouter, useRoute, useRouteData, usePageState } from 'vue-router-ns'
const router = useRouter()
const route = useRoute()
const details = useRouteData(placeData)
const { data: city, status } = details
const draft = ref('')
usePageState('travel-note', {
  save: () => ({ text: draft.value }),
  restore: (value) => {
    if (typeof value.text === 'string') draft.value = value.text.slice(0, 500)
  },
})
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label :text="'Visiting ' + route.params.id" fontSize="24" />
      <Label :text="route.path" />
      <Label v-if="status === 'success'" :text="city?.landmark ?? 'No landmark listed'" />
      <TextField v-model="draft" hint="Travel note" />
      <Button text="Show map" @tap="router.push(`/saved/${route.params.id}/map`)" />
      <Button text="Back" @tap="router.back()" />
      <Button text="Start exploring" @tap="router.backToRoot({ frame: 'explore' })" />
    </StackLayout>
  </Page>
</template>
