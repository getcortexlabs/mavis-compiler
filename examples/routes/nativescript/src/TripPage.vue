<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router-ns'
import { ref } from 'nativescript-vue'
import { signedIn } from './session'

const route = useRoute()
const router = useRouter()

const review = ref('')

async function notes() {
  const confirmed = await router.pushForResult<boolean>('/notes')
  review.value = confirmed ? 'Notes reviewed' : 'Review cancelled'
}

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
      <Button text="Trip notes" @tap="notes" />
      <Label :text="review" />
      <Button text="Sign out" @tap="leave" />
    </StackLayout>
  </Page>
</template>
