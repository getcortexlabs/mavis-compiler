<script setup lang="ts">
import { $navigateBack, ref, watch } from 'nativescript-vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()
const draft = ref('')

watch(
  () => props.expense.amount,
  (value) => {
    draft.value = value.toFixed(2)
  },
  { immediate: true },
)

function save() {
  const value = Number(draft.value)
  if (value <= 0) return
  props.expense.amount = value
  $navigateBack()
}
</script>

<template>
  <Page>
    <ActionBar title="Edit amount">
      <ActionItem text="Cancel" ios.position="left" @tap="$navigateBack()" />
      <ActionItem text="Save" ios.position="right" @tap="save" />
    </ActionBar>
    <StackLayout class="card">
      <TextField v-model="draft" hint="Amount" />
    </StackLayout>
  </Page>
</template>
