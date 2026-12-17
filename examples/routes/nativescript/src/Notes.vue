<script setup lang="ts">
import { useRouter } from 'vue-router-ns'
import { ref } from 'nativescript-vue'
const router = useRouter()
const records = ref(0)
function check() {
  router.diagnostics?.checkpoint()
  records.value = router.diagnostics?.recording()?.records.length ?? 0
}
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label text="Before you leave" fontSize="24" />
      <Label text="Check your train tickets and hotel address." textWrap="true" />
      <Button text="Capture navigation" @tap="check" />
      <Label :text="'Records ' + records" />
      <Button text="Done" @tap="router.back({ result: true })" />
    </StackLayout>
  </Page>
</template>
