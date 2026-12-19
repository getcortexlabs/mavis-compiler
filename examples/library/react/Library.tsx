import { useState } from 'react'
import {
  Tabs,
  Tab,
  Navigation,
  Screen,
  Toolbar,
  Action,
  Search,
  List,
  Button,
  Column,
  Image,
  Text,
  TextArea,
  DatePicker,
} from '@getcortexlabs/mavis-compiler-react/ui'

export default function Library() {
  const [tab, setTab] = useState('books')
  const [books] = useState([
    'Dune',
    'Foundation',
    'Frankenstein',
    'Emma',
    'Dracula',
    'Kindred',
    'Persuasion',
    'Jane Eyre',
    'Rebecca',
    'Heidi',
    'The Hobbit',
    'Middlemarch',
    'Treasure Island',
    'White Fang',
    'Little Women',
    'Don Quixote',
    'The Time Machine',
    'Moby Dick',
    'Oliver Twist',
    'Black Beauty',
  ])
  const [path, setPath] = useState<string[]>([])
  const [journal, setJournal] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const results = books.filter((book) => book.toLowerCase().includes(query.trim().toLowerCase()))
  const [draft, setDraft] = useState('')
  const [saved, setSaved] = useState('')
  const unchanged = draft.trim().length === 0 || draft === saved
  const [due, setDue] = useState('2028-02-29')
  const [cover] = useState(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQLLUHAAF4AM4UoRlHAAAAAElFTkSuQmCC',
  )
  function save() {
    setSaved(draft)
  }
  return (
    <Tabs value={tab} onChange={setTab}>
      <Tab id="books" title="Books" icon="bookmark">
        <Navigation path={path} onChange={setPath}>
          <Screen>
            <Toolbar title="Library" />
            <Search value={query} onChange={setQuery} placeholder="Search books" />
            <List>
              {results.map((book) => (
                <Button
                  key={book}
                  text={book}
                  onClick={() => setPath((previous) => [...previous, book])}
                />
              ))}
            </List>
          </Screen>
          {path.map((book) => (
            <Screen key={book}>
              <Toolbar title={book} />
              <Column>
                <Image src="../assets/cover.png" alt="Book cover" width={96} height={96} />
                <Text>{book}</Text>
              </Column>
            </Screen>
          ))}
        </Navigation>
      </Tab>
      <Tab id="journal" title="Journal" icon="edit">
        <Navigation path={journal} onChange={setJournal}>
          <Screen>
            <Toolbar title="Reading journal" />
            <Column>
              <Text>{saved}</Text>
              <Button
                text="Edit note"
                onClick={() => setJournal((previous) => [...previous, 'Note'])}
              />
            </Column>
          </Screen>
          {journal.map((page) => (
            <Screen key={page}>
              <Toolbar title={page}>
                <Action text="Save note" disabled={unchanged} onClick={save} />
              </Toolbar>
              <Column>
                <TextArea value={draft} onChange={setDraft} placeholder="Reading notes" />
                <DatePicker value={due} onChange={setDue} label="Due date" />
                <Button text="Save" disabled={unchanged} onClick={save} />
                <Image src={cover} alt="Cover preview" fit="cover" width={32} height={32} />
              </Column>
            </Screen>
          ))}
        </Navigation>
      </Tab>
    </Tabs>
  )
}
