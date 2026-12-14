<script setup lang="ts">
import { $navigateTo } from 'nativescript-vue'
import ExpenseEditor from './ExpenseEditor.vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()

function edit() {
  $navigateTo(ExpenseEditor, { props: { expense: props.expense } })
}

function pay() {
  props.expense.isPaid = true
}
</script>

<template>
  <Page>
    <ActionBar title="Expense details" />
    <StackLayout class="card details">
      <Label :text="expense.title" class="title" />
      <Label :text="expense.amount.toFixed(2)" />
      <Label :text="expense.isPaid ? 'Paid' : 'Still to pay'" class="muted" />
      <Button text="Edit amount" @tap="edit" />
      <Button v-if="!expense.isPaid" text="Mark as paid" @tap="pay" />
    </StackLayout>
  </Page>
</template>

<style scoped>
.details {
  margin-top: 16;
}
.title {
  font-size: 20;
  font-weight: 600;
}
</style>
