<script setup lang="ts">
import { computed, ref } from 'nativescript-vue'
import ExpenseRow from './ExpenseRow.vue'
import ExpenseDetail from './ExpenseDetail.vue'
import type { Expense } from './models'

const expenses = ref<Expense[]>([
  { id: 1, title: 'Rent', amount: 950, isPaid: true },
  { id: 2, title: 'Groceries', amount: 82.4, isPaid: false },
  { id: 3, title: 'Train pass', amount: 49, isPaid: false },
])
const nextId = ref(4)
const title = ref('')
const amount = ref('')
const isAdding = ref(false)
const onlyOpen = ref(false)

const shown = computed(() => expenses.value.filter((expense) => !onlyOpen.value || !expense.isPaid))
const total = computed(() => expenses.value.reduce((sum, expense) => sum + expense.amount, 0))
const open = computed(() =>
  expenses.value
    .filter((expense) => !expense.isPaid)
    .reduce((sum, expense) => sum + expense.amount, 0),
)
const entered = computed(() => Number(amount.value))
const canSave = computed(() => title.value.trim().length > 0 && entered.value > 0)

function close() {
  title.value = ''
  amount.value = ''
  isAdding.value = false
}

function save() {
  if (!canSave.value) return
  expenses.value.push({
    id: nextId.value,
    title: title.value.trim(),
    amount: entered.value,
    isPaid: false,
  })
  nextId.value++
  close()
}

function remove(expense: Expense) {
  const at = expenses.value.indexOf(expense)
  if (at !== -1) expenses.value.splice(at, 1)
}
</script>

<template>
  <Frame>
    <Page>
      <ActionBar title="Expenses">
        <ActionItem v-if="isAdding" text="Cancel" ios.position="left" @tap="close" />
        <ActionItem v-if="isAdding" text="Save" ios.position="right" @tap="save" />
        <ActionItem
          v-else
          ios.systemIcon="4"
          android.systemIcon="ic_menu_add"
          ios.position="right"
          @tap="isAdding = true"
        />
      </ActionBar>
      <GridLayout rows="auto, *, auto">
        <GridLayout row="0" columns="*, auto" class="filter">
          <Label col="0" text="Only what is still to pay" />
          <Switch col="1" v-model="onlyOpen" />
        </GridLayout>
        <ListView row="1" :items="shown" class="list">
          <template #default="{ item }">
            <ExpenseRow
              :expense="item"
              @open="$navigateTo(ExpenseDetail, { props: { expense: item } })"
              @toggle="item.isPaid = !item.isPaid"
              @remove="remove(item)"
            />
          </template>
        </ListView>
        <StackLayout row="2">
          <StackLayout v-if="isAdding" class="card composer">
            <TextField v-model="title" hint="What was it for?" class="field" />
            <TextField v-model="amount" hint="How much?" class="field" />
            <Label v-if="!canSave" text="A name and an amount above zero" class="muted hint" />
          </StackLayout>
          <GridLayout v-else columns="auto, auto" class="totals">
            <Label col="0" :text="`${total.toFixed(2)} in all`" class="figure" />
            <Label col="1" :text="`${open.toFixed(2)} to pay`" class="figure due" />
          </GridLayout>
        </StackLayout>
      </GridLayout>
    </Page>
  </Frame>
</template>

<style scoped>
.filter {
  padding: 12 20;
}
.list {
  background-color: #f2f2f7;
}
.composer {
  margin-top: 8;
}
.field {
  padding: 10 0;
}
.hint {
  font-size: 13;
  padding-bottom: 8;
}
.totals {
  horizontal-align: center;
  padding: 14 22 24 22;
}
.figure {
  font-weight: 600;
}
.due {
  color: #ff3b30;
  margin-left: 16;
}
</style>
