<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router-ns'
import { signedIn } from './session'

const route = useRoute()
const router = useRouter()

function enter() {
  const next = route.query.next
  signedIn.value = true
  router.back()
  if (typeof next === 'string') router.push(next)
}
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label text="Sign in to see your trip" fontSize="24" />
      <Label :text="route.query.next ?? ''" textWrap="true" />
      <Button text="Continue as demo guest" @tap="enter" />
      <Button text="Cancel" @tap="router.back()" />
    </StackLayout>
  </Page>
</template>
