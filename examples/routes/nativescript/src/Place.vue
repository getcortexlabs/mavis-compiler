<script setup lang="ts">
import { ref } from 'nativescript-vue'
import { useTravelScroll } from './scroll'
import { destinations } from './catalog'
import { placeData } from './place-data'
import { useRouter, useRoute, useRouteData, usePageState } from 'vue-router-ns'
const router = useRouter()
const route = useRoute()
const details = useRouteData(placeData)
const { data: city, status } = details
const position = useTravelScroll()
const draft = ref('')
usePageState('travel-note', {
  save: () => ({ text: draft.value }),
  restore: (value) => {
    if (typeof value.text === 'string') draft.value = value.text.slice(0, 500)
  },
})
</script>

<template>
  <Page class="travel-page">
    <ScrollView
      scrollBarIndicatorVisible="false"
      @loaded="position.measure"
      @layoutChanged="position.measure"
      @scroll="position.moved"
    >
      <StackLayout padding="24">
        <Label :text="'Visiting ' + route.params.id" fontSize="24" />
        <Label :text="route.path" />
        <Label v-if="status === 'success'" :text="city?.landmark ?? 'No landmark listed'" />
        <TextField v-model="draft" hint="Travel note" maxLength="500" />
        <Label v-if="draft.length" :text="`${draft.length} / 500`" />
        <Button text="Show map" @tap="router.push(`/saved/${route.params.id}/map`)" />
        <Button text="Back" @tap="router.back()" />
        <Button text="Start exploring" @tap="router.backToRoot({ frame: 'explore' })" />
        <Label text="More places" fontSize="20" marginTop="28" />
        <StackLayout v-for="place in destinations" :key="place.id" marginTop="16">
          <Label :text="place.id + ' · ' + place.landmark" />
          <Button
            :text="'Explore ' + place.id"
            @tap="router.push({ name: 'place', params: { id: place.id } })"
          />
        </StackLayout>
      </StackLayout>
    </ScrollView>
  </Page>
</template>
