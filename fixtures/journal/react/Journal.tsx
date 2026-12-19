import { useState } from 'react'
import {
  Action,
  Button,
  Glass,
  GlassGroup,
  Grid,
  Icon,
  Input,
  Navigation,
  Screen,
  Scroll,
  Stack,
  Text,
  Toolbar,
} from '@getcortexlabs/mavis-compiler-react/ui'
import './Journal.css'

export default function Journal() {
  const [entries, setEntries] = useState(['Morning run', 'Called the bank']),
    [draft, setDraft] = useState(''),
    [isOpen, setIsOpen] = useState(true)
  function add() {
    const written = draft.trim()
    if (written.length === 0) return
    setEntries((previous) => [...previous, written])
    setDraft('')
  }
  return (
    <Navigation>
      <Screen className="page">
        <Toolbar title="Journal" largeTitle>
          <Action action="close" placement="start" text="Close" onClick={() => setIsOpen(false)} />
          {entries.length > 0 && (
            <Action text="Clear" placement="end" onClick={() => setEntries([])} />
          )}
          <Action icon="edit" placement="end" text="Write" onClick={add} />
        </Toolbar>
        <Grid>
          <Scroll>
            <Stack className="list">
              {!isOpen && <Text className="note">Closed for today</Text>}
              {entries.map((entry, i) => (
                <Grid key={i} columns="auto 1fr" className="entry">
                  <Icon col={0} name="bookmark" className="mark" />
                  <Text col={1} textWrap>
                    {entry}
                  </Text>
                </Grid>
              ))}
            </Stack>
          </Scroll>
          <GlassGroup columns="1fr auto" verticalAlignment="bottom" className="composer">
            <Glass col={0} className="field">
              <Input value={draft} onChange={setDraft} placeholder="What happened?" />
            </Glass>
            <Glass col={1} tint="#007aff" interactive className="send">
              <Button className="add" onClick={add}>
                Add
              </Button>
            </Glass>
          </GlassGroup>
        </Grid>
      </Screen>
    </Navigation>
  )
}
