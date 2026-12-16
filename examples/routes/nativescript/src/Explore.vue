<script setup lang="ts">
import { useRouter } from 'vue-router-ns'
const router = useRouter()
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label text="Explore places" fontSize="24" />
      <Button text="Visit Kyoto" @tap="router.push({ name: 'place', params: { id: 'Kyoto' } })" />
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
