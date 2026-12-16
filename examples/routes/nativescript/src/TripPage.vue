<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router-ns'
import { signedIn } from './session'

const route = useRoute()
const router = useRouter()

function leave() {
  signedIn.value = false
  router.back()
}
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label :text="'Your trip to ' + route.params.id" fontSize="24" />
      <Label :text="route.fullPath" textWrap="true" />
      <Button text="Trip notes" @tap="router.push('/notes')" />
      <Button text="Sign out" @tap="leave" />
    </StackLayout>
  </Page>
</template>
