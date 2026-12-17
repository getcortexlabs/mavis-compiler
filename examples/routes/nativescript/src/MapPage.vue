<script setup lang="ts">
import { useRouter } from 'vue-router-ns'
const props = defineProps<{ id: string }>()
const router = useRouter()
</script>

<template>
  <Page>
    <StackLayout padding="24">
      <Label :text="'Map of ' + props.id" fontSize="24" />
      <Button text="Back to place" @tap="router.back()" />
    </StackLayout>
  </Page>
</template>
