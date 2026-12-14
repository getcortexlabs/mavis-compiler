<script setup lang="ts">
import type { Expense } from './models'

defineProps<{ expense: Expense }>()
const emit = defineEmits<{ open: []; toggle: []; remove: [] }>()
</script>

<template>
  <StackLayout class="card">
    <GridLayout columns="*, auto">
      <Label col="0" :text="expense.title" class="title" @tap="emit('open')" />
      <Label col="1" :text="expense.amount.toFixed(2)" class="amount" />
    </GridLayout>
    <GridLayout columns="*, auto, auto" class="actions">
      <Label col="0" :text="expense.isPaid ? 'Paid' : 'Still to pay'" class="muted status" />
      <Button
        col="1"
        :text="expense.isPaid ? 'Undo' : 'Pay'"
        class="action"
        @tap="emit('toggle')"
      />
      <Button col="2" text="Remove" class="action remove" @tap="emit('remove')" />
    </GridLayout>
  </StackLayout>
</template>

<style scoped>
.title {
  font-size: 17;
  font-weight: 600;
}
.amount {
  font-size: 17;
}
.actions {
  margin-top: 6;
}
.status {
  font-size: 13;
}
.action {
  font-size: 15;
  color: #007aff;
  padding: 6 0 6 16;
}
.remove {
  color: #ff3b30;
}
</style>
