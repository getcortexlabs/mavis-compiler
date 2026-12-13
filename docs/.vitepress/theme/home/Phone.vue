<script setup lang="ts">
import type { AnimateOptions, Keyframes, SpringName } from '@rafaelaugusto/jolt/web'
import { animateLayout } from '@rafaelaugusto/jolt/web/layout'
import { computed, nextTick, ref } from 'vue'
import { pressable, useMotion } from '../motion'
import type { Part } from './excerpts'
import Figure from './Figure.vue'

interface Expense {
  id: number
  title: string
  amount: number
  isPaid: boolean
}

const emit = defineEmits<{ touch: [part: Part] }>()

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

const list = ref<HTMLElement>()
const backButton = ref<HTMLButtonElement>()
const filterInput = ref<HTMLInputElement>()
const selectedId = ref<number>()
const selected = computed(() => expenses.value.find((expense) => expense.id === selectedId.value))

async function openDetail(id: number) {
  selectedId.value = id
  emit('touch', 'list')
  await nextTick()
  backButton.value?.focus({ preventScroll: true })
}

async function goBack() {
  const id = selectedId.value
  selectedId.value = undefined
  await nextTick()
  const row = list.value?.querySelector<HTMLButtonElement>(`[data-expense="${id}"]`)
  const trigger = row ?? filterInput.value
  trigger?.focus({ preventScroll: true })
}

function pay(expense: Expense) {
  expense.isPaid = true
  emit('touch', 'totals')
  backButton.value?.focus({ preventScroll: true })
}

const motion = useMotion()
const vPress = pressable(motion)

/** Changes what the list holds, and lets the rows that stay travel to where they now are. */
function rearrange(change: () => void) {
  animateLayout(motion(), list.value!, change, 'smooth')
}

function toggle(expense: Expense) {
  rearrange(() => (expense.isPaid = !expense.isPaid))
  emit('touch', 'totals')
}

function remove(expense: Expense) {
  rearrange(() => expenses.value.splice(expenses.value.indexOf(expense), 1))
  emit('touch', 'list')
}

function filter() {
  rearrange(() => (onlyOpen.value = !onlyOpen.value))
  emit('touch', 'filter')
}

function start() {
  isAdding.value = true
  emit('touch', 'bar')
}

function close() {
  title.value = ''
  amount.value = ''
  isAdding.value = false
  emit('touch', 'bar')
}

function save() {
  if (!canSave.value) return
  const added = {
    id: nextId.value++,
    title: title.value.trim(),
    amount: entered.value,
    isPaid: false,
  }
  rearrange(() => expenses.value.push(added))
  close()
  emit('touch', 'list')
}

type Done = () => void

/** Plays a view in or out. One that Jolt refuses to animate still comes or goes. */
function play(view: Element, keyframes: Keyframes, how: AnimateOptions | SpringName, done: Done) {
  try {
    motion()
      .animate(view as HTMLElement, keyframes, how)
      .finished.then(done)
  } catch (error) {
    done()
    throw error
  }
}

/** The form changes height while it is filled in, so the view is the page's again once it is up. */
const rise = (view: Element, done: Done) =>
  play(view, { y: [36, 0], opacity: [0, 1], scale: [0.94, 1] }, 'snappy', () => {
    motion().release(view as HTMLElement)
    done()
  })
const sink = (view: Element, done: Done) =>
  play(view, { y: [0, 24], opacity: [1, 0] }, { duration: 160, ease: 'easeIn' }, done)
const pop = (view: Element, done: Done) =>
  play(view, { scale: [0.4, 1], opacity: [0, 1] }, 'bouncy', done)
const shrink = (view: Element, done: Done) =>
  play(view, { scale: [1, 0.4], opacity: [1, 0] }, { duration: 120, ease: 'easeIn' }, done)
</script>

<template>
  <div class="phone" role="group" aria-label="The example app, running in this page">
    <div class="phone-screen">
      <div class="phone-status" aria-hidden="true">
        <span>9:41</span>
        <span class="phone-island"></span>
        <span class="phone-battery"></span>
      </div>
      <div v-show="!selected" class="phone-root">
        <header class="phone-bar">
          <div class="phone-bar-row">
            <Transition :css="false" @enter="pop" @leave="shrink">
              <button
                v-if="isAdding"
                v-press="0.88"
                class="bar-button"
                aria-label="Close"
                @click="close"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </Transition>
            <span class="bar-space"></span>
            <Transition :css="false" mode="out-in" @enter="pop" @leave="shrink">
              <button
                v-if="isAdding"
                key="save"
                v-press="0.92"
                class="bar-button worded"
                :disabled="!canSave"
                @click="save"
              >
                Save
              </button>
              <button
                v-else
                key="add"
                v-press="0.88"
                class="bar-button"
                aria-label="Add"
                @click="start"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </Transition>
          </div>
          <p class="phone-title">Expenses</p>
        </header>
        <div class="phone-scroll">
          <label class="phone-filter">
            <span>Only what is still to pay</span>
            <input
              ref="filterInput"
              type="checkbox"
              role="switch"
              :checked="onlyOpen"
              @change="filter"
            />
          </label>
          <div ref="list" class="phone-list">
            <p v-if="shown.length === 0" key="empty" class="phone-empty">Nothing to show</p>
            <article v-for="expense in shown" :key="expense.id" class="phone-card">
              <div class="card-top">
                <svg
                  class="card-check"
                  :class="{ paid: expense.isPaid }"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path v-if="expense.isPaid" d="M7.5 12.5l3 3 6-6.5" />
                </svg>
                <button
                  class="expense-title"
                  type="button"
                  :data-expense="expense.id"
                  @click="openDetail(expense.id)"
                >
                  {{ expense.title }}
                </button>
                <span>{{ expense.amount.toFixed(2) }}</span>
              </div>
              <div class="card-actions">
                <span>{{ expense.isPaid ? 'Paid' : 'Still to pay' }}</span>
                <button v-press @click="toggle(expense)">
                  {{ expense.isPaid ? 'Undo' : 'Pay' }}
                </button>
                <button v-press class="remove" @click="remove(expense)">Remove</button>
              </div>
            </article>
          </div>
        </div>
        <Transition :css="false" mode="out-in" @enter="rise" @leave="sink">
          <form v-if="isAdding" key="form" class="phone-glass composer" @submit.prevent="save">
            <input
              v-model="title"
              placeholder="What was it for?"
              aria-label="What was it for?"
              @focus="emit('touch', 'form')"
            />
            <input
              v-model="amount"
              placeholder="How much?"
              aria-label="How much?"
              inputmode="decimal"
              @focus="emit('touch', 'form')"
            />
            <p v-if="!canSave">A name and an amount above zero</p>
          </form>
          <p v-else key="totals" class="phone-glass totals">
            <span><Figure :value="total.toFixed(2)" /> in all</span>
            <span class="due"><Figure :value="open.toFixed(2)" /> to pay</span>
          </p>
        </Transition>
      </div>
      <section
        v-if="selected"
        class="phone-detail"
        aria-label="Expense details"
        @keydown.esc.prevent="goBack"
      >
        <header class="phone-bar">
          <button ref="backButton" class="bar-button worded" type="button" @click="goBack">
            Back
          </button>
          <p class="phone-title">Expense details</p>
        </header>
        <div class="phone-card">
          <div class="card-top">
            <strong>{{ selected.title }}</strong><span>{{ selected.amount.toFixed(2) }}</span>
          </div>
          <div class="card-actions">
            <span>{{ selected.isPaid ? 'Paid' : 'Still to pay' }}</span>
            <button v-if="!selected.isPaid" type="button" @click="pay(selected)">
              Mark as paid
            </button>
          </div>
        </div>
      </section>
      <span class="phone-home" aria-hidden="true"></span>
    </div>
  </div>
</template>
