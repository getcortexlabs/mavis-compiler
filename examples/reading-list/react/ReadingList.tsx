import { useState } from 'react'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import {
  Navigation,
  Screen,
  Toolbar,
  Action,
  Grid,
  Row,
  Column,
  Text,
  Input,
  Button,
  List,
  Picker,
  Alert,
  Sheet,
} from '@getcortexlabs/mavis-compiler-react/ui'
import type { Book } from '../book'

export default function ReadingList() {
  const [books, setBooks] = useState<Book[]>(stored('books', [{ title: 'Dune', read: false }]))
  const [filter, setFilter] = useState(stored('filter', 'All'))
  const visible = books.filter((book) => filter === 'All' || !book.read)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [removing, setRemoving] = useState(false)
  const [selected, setSelected] = useState('')

  function add() {
    setDraft('')
    setAdding(true)
  }
  function save() {
    const title = draft.trim()
    if (title.length === 0 || books.some((book) => book.title === title)) return
    const book: Book = { title, read: false }
    setBooks((previous) => [...previous, book])
    setAdding(false)
  }
  function toggle(title: string) {
    setBooks((previous) =>
      previous.map((book) => (book.title === title ? { ...book, read: !book.read } : book)),
    )
  }
  function ask(title: string) {
    setSelected(title)
    setRemoving(true)
  }
  function remove() {
    setBooks((previous) => previous.filter((book) => book.title !== selected))
  }
  return (
    <Navigation>
      <Screen>
        <Toolbar title="Reading list">
          <Action text="Add" placement="end" onClick={add} />
        </Toolbar>
        <Grid rows="auto 1fr">
          <Picker
            row={0}
            label="Show books"
            value={filter}
            onChange={setFilter}
            options={['All', 'Unread']}
          />
          <List row={1}>
            {visible.map((book) => (
              <Row key={book.title}>
                <Text>{book.title}</Text>
                <Button
                  text={book.read ? 'Mark unread' : 'Mark read'}
                  onClick={() => toggle(book.title)}
                />
                <Button text="Remove" onClick={() => ask(book.title)} />
              </Row>
            ))}
          </List>
        </Grid>
        <Sheet open={adding} onChange={setAdding}>
          <Screen>
            <Toolbar title="New book" />
            <Column>
              <Input value={draft} onChange={setDraft} placeholder="Book title" />
              <Button text="Save" onClick={save} />
              <Button text="Cancel" onClick={() => setAdding(false)} />
            </Column>
          </Screen>
        </Sheet>
        <Alert
          open={removing}
          onChange={setRemoving}
          title="Remove book?"
          message={selected}
          confirmText="Delete"
          onConfirm={remove}
        />
      </Screen>
    </Navigation>
  )
}
