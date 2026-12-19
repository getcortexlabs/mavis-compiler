import { useState } from 'react'
import { request } from '@getcortexlabs/mavis-compiler/http'
import {
  Navigation,
  Screen,
  Toolbar,
  Action,
  Request,
  Search,
  Form,
  Section,
  Progress,
  Input,
  Text,
  Button,
} from '@getcortexlabs/mavis-compiler-react/ui'

interface Book {
  id: string
  title: string
  price: number
}
interface Draft {
  title: string
}
export default function Catalog() {
  const endpoint = 'http://localhost:8787/books'
  const [books, setBooks] = useState<Book[]>([])
  const [path, setPath] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [revision, reload] = useState(0)
  const [editCount, edit] = useState(0)
  const [deleteCount, remove] = useState(0)
  const [loading, setLoading] = useState(false)
  const [writing, setWriting] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [writeError, setWriteError] = useState('')
  const [titleError, setTitleError] = useState('')
  const [title, setTitle] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [newTitleError, setNewTitleError] = useState('')
  const newBook: Draft = { title: newTitle }
  const draft: Draft = { title }
  function startRead() {
    setLoading(true)
    setLoadError('')
  }
  function readFailed(message: string) {
    setLoading(false)
    setLoadError(message)
  }
  function startCreate() {
    setCreating(true)
    setCreateError('')
    setNewTitleError('')
  }
  function createFailed(message: string) {
    setCreating(false)
    setCreateError(message)
  }
  function newFieldError(field: string, message: string) {
    if (field === 'title') setNewTitleError(message)
  }
  function created() {
    setCreating(false)
    setNewTitle('')
    reload((n) => n + 1)
  }
  function submitNew() {
    if (!creating)
      request(endpoint, {
        method: 'POST',
        body: newBook,
        onStart: startCreate,
        onSuccess: created,
        onError: createFailed,
        onFieldError: newFieldError,
      })
  }
  function submitEdit() {
    if (!writing) edit((n) => n + 1)
  }
  function startWrite() {
    setWriting(true)
    setWriteError('')
    setTitleError('')
  }
  function writeFailed(message: string) {
    setWriting(false)
    setWriteError(message)
  }
  function fieldError(field: string, message: string) {
    if (field === 'title') setTitleError(message)
  }
  function saved() {
    setWriting(false)
    setPath([])
    setTitle('')
    reload((n) => n + 1)
  }
  function open(book: Book) {
    setWriting(false)
    setTitle(book.title)
    setWriteError('')
    setTitleError('')
    setPath([book.id])
  }
  return (
    <Navigation path={path} onChange={setPath}>
      <Screen>
        <Toolbar title="Books">
          <Action action="refresh" onClick={() => reload((n) => n + 1)} />
        </Toolbar>
        <Search value={query} onChange={setQuery} placeholder="Search books" />
        <Request
          value={books}
          onChange={setBooks}
          url={endpoint}
          query={query}
          trigger={revision}
          refreshable
          onStart={startRead}
          onSuccess={() => setLoading(false)}
          onError={readFailed}
        />
        <Form>
          <Section title="Catalog">
            {loading && <Progress label="Loading books" />}
            {loadError.length > 0 && <Text>{loadError}</Text>}
            {loadError.length > 0 && (
              <Button onClick={() => reload((n) => n + 1)}>Try again</Button>
            )}
            {books.map((book) => (
              <Button key={book.id} onClick={() => open(book)}>
                {book.title}
              </Button>
            ))}
          </Section>
          <Section title="Add a book">
            <Input
              value={newTitle}
              onChange={setNewTitle}
              placeholder="Title"
              error={newTitleError}
              submitLabel="send"
              onSubmit={submitNew}
            />
            <Button disabled={creating} onClick={submitNew}>
              Create
            </Button>
            <Text>{createError}</Text>
          </Section>
        </Form>
      </Screen>
      {path.map((id) => (
        <Screen key={id}>
          <Toolbar title="Edit book" />
          <Request
            method="PATCH"
            url={endpoint + '/' + id}
            body={draft}
            trigger={editCount}
            onStart={startWrite}
            onSuccess={saved}
            onError={writeFailed}
            onFieldError={fieldError}
          />
          <Request
            method="DELETE"
            url={endpoint + '/' + id}
            trigger={deleteCount}
            onStart={startWrite}
            onSuccess={saved}
            onError={writeFailed}
          />
          <Form>
            <Section title="Book">
              <Input
                value={title}
                onChange={setTitle}
                placeholder="Title"
                error={titleError}
                submitLabel="done"
                onSubmit={submitEdit}
              />
              <Button disabled={writing} onClick={submitEdit}>
                Save
              </Button>
              <Button disabled={writing} onClick={() => remove((n) => n + 1)}>
                Delete
              </Button>
              <Text>{writeError}</Text>
            </Section>
          </Form>
        </Screen>
      ))}
    </Navigation>
  )
}
