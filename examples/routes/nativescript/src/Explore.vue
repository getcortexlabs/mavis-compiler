<script setup lang="ts">
import { useRouter } from 'vue-router-ns'
import { placeData } from './place-data'
const router = useRouter()

function visitKyoto() {
  router.preload('/saved/Kyoto')
  router.preloadData('/saved/Kyoto', placeData)
  router.push({ name: 'place', params: { id: 'Kyoto' } })
}
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label text="Explore places" fontSize="24" />
      <Button text="Visit Kyoto" @tap="visitKyoto" />
      <Button
        text="Open Porto map"
        @tap="
          router.push('/saved/Porto/map', { frame: 'saved', withParents: true, clearHistory: true })
        "
      />
      <Button text="My trip" @tap="router.push('/trips/Rio%20de%20Janeiro/plan?day=1#train')" />
      <Button text="Replace home" @tap="router.replace('/saved/Oslo')" />
    </StackLayout>
  </Page>
</template>
