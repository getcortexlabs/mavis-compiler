<script setup lang="ts">
import { ref } from 'vue'
import { request } from '@getcortexlabs/mavis-compiler/http'

interface Book {
  id: string
  title: string
  price: number
}
interface Draft {
  title: string
}
const endpoint = ref('http://localhost:8787/books')
const books = ref<Book[]>([])
const path = ref<string[]>([])
const query = ref('')
const revision = ref(0)
const editCount = ref(0)
const deleteCount = ref(0)
const loading = ref(false)
const writing = ref(false)
const loadError = ref('')
const writeError = ref('')
const titleError = ref('')
const newBook = ref<Draft>({ title: '' })
const creating = ref(false)
const createError = ref('')
const newTitleError = ref('')
const draft = ref<Draft>({ title: '' })

function startRead() {
  loading.value = true
  loadError.value = ''
}
function readFailed(message: string) {
  loading.value = false
  loadError.value = message
}
function startCreate() {
  creating.value = true
  createError.value = ''
  newTitleError.value = ''
}
function createFailed(message: string) {
  creating.value = false
  createError.value = message
}
function newFieldError(field: string, message: string) {
  if (field === 'title') newTitleError.value = message
}
function created() {
  creating.value = false
  newBook.value.title = ''
  revision.value++
}
function submitNew() {
  if (!creating.value)
    request(endpoint.value, {
      method: 'POST',
      body: newBook.value,
      onStart: startCreate,
      onSuccess: created,
      onError: createFailed,
      onFieldError: newFieldError,
    })
}
function submitEdit() {
  if (!writing.value) editCount.value++
}
function startWrite() {
  writing.value = true
  writeError.value = ''
  titleError.value = ''
}
function writeFailed(message: string) {
  writing.value = false
  writeError.value = message
}
function fieldError(field: string, message: string) {
  if (field === 'title') titleError.value = message
}
function saved() {
  writing.value = false
  path.value = []
  draft.value.title = ''
  revision.value++
}
function open(book: Book) {
  writing.value = false
  draft.value.title = book.title
  writeError.value = ''
  titleError.value = ''
  path.value.push(book.id)
}
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Books"><Action action="refresh" @click="revision++" /></Toolbar>
      <Search v-model="query" placeholder="Search books" />
      <Request
        v-model="books"
        :url="endpoint"
        :query="query"
        :trigger="revision"
        refreshable
        @start="startRead"
        @success="loading = false"
        @error="readFailed"
      />
      <Form>
        <Section title="Catalog">
          <Progress v-if="loading" label="Loading books" />
          <Text v-if="loadError.length > 0">{{ loadError }}</Text>
          <Button v-if="loadError.length > 0" @click="revision++">Try again</Button>
          <Button v-for="book in books" :key="book.id" @click="open(book)">{{ book.title }}</Button>
        </Section>
        <Section title="Add a book">
          <Input
            v-model="newBook.title"
            placeholder="Title"
            :error="newTitleError"
            submit-label="send"
            @submit="submitNew"
          />
          <Button :disabled="creating" @click="submitNew">Create</Button>
          <Text>{{ createError }}</Text>
        </Section>
      </Form>
    </Screen>
    <Screen v-for="id in path" :key="id">
      <Toolbar title="Edit book" />
      <Request
        method="PATCH"
        :url="endpoint + '/' + id"
        :body="draft"
        :trigger="editCount"
        @start="startWrite"
        @success="saved"
        @error="writeFailed"
        @field-error="fieldError"
      />
      <Request
        method="DELETE"
        :url="endpoint + '/' + id"
        :trigger="deleteCount"
        @start="startWrite"
        @success="saved"
        @error="writeFailed"
      />
      <Form
        ><Section title="Book">
          <Input
            v-model="draft.title"
            placeholder="Title"
            :error="titleError"
            submit-label="done"
            @submit="submitEdit"
          />
          <Button :disabled="writing" @click="submitEdit">Save</Button>
          <Button :disabled="writing" @click="deleteCount++">Delete</Button>
          <Text>{{ writeError }}</Text>
        </Section></Form
      >
    </Screen>
  </Navigation>
</template>
