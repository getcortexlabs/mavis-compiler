<script setup lang="ts">
import { computed, ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import type { Book } from '../book'

const books = ref<Book[]>(stored('books', [{ title: 'Dune', read: false }]))
const filter = ref(stored('filter', 'All'))
const visible = computed(() => books.value.filter((book) => filter.value === 'All' || !book.read))
const adding = ref(false)
const draft = ref('')
const removing = ref(false)
const selected = ref('')

function add() {
  draft.value = ''
  adding.value = true
}

function save() {
  const title = draft.value.trim()
  if (title.length === 0 || books.value.some((book) => book.title === title)) return
  books.value.push({ title, read: false })
  adding.value = false
}

function ask(title: string) {
  selected.value = title
  removing.value = true
}

function remove() {
  books.value = books.value.filter((book) => book.title !== selected.value)
}
</script>

<template>
  <Navigation>
    <Screen>
      <Toolbar title="Reading list"><Action text="Add" placement="end" @click="add" /></Toolbar>
      <Grid rows="auto 1fr">
        <Picker row="0" label="Show books" v-model="filter" :options="['All', 'Unread']" />
        <List row="1">
          <Row v-for="book in visible" :key="book.title">
            <Text>{{ book.title }}</Text>
            <Button
              :text="book.read ? 'Mark unread' : 'Mark read'"
              @click="book.read = !book.read"
            />
            <Button text="Remove" @click="ask(book.title)" />
          </Row>
        </List>
      </Grid>
      <Sheet v-model="adding">
        <Screen>
          <Toolbar title="New book" />
          <Column>
            <Input v-model="draft" placeholder="Book title" />
            <Button text="Save" @click="save" />
            <Button text="Cancel" @click="adding = false" />
          </Column>
        </Screen>
      </Sheet>
      <Alert
        v-model="removing"
        title="Remove book?"
        :message="selected"
        confirm-text="Delete"
        @confirm="remove"
      />
    </Screen>
  </Navigation>
</template>
