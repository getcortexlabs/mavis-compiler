import { useState } from 'react'
import { request } from '@getcortexlabs/mavis-compiler/http'
import {
  Navigation,
  Screen,
  Toolbar,
  Action,
  List,
  Pressable,
  Row,
  Column,
  Grid,
  Text,
  Image,
  TextArea,
  Button,
} from '@getcortexlabs/mavis-compiler-react/ui'
interface Message {
  id: string
  text: string
  avatar: string
}
export default function Messenger() {
  const [path, setPath] = useState<string[]>([])
  const [messages, setMessages] = useState<Message[]>([
    { id: '1', text: 'Morning!', avatar: '../assets/mara.png' },
    { id: '2', text: 'Did the parcel arrive?', avatar: '../assets/jules.png' },
    { id: '3', text: 'Yes, I left it at the studio.', avatar: '../assets/mara.png' },
    { id: '4', text: 'Thanks. I will pick it up after lunch.', avatar: '../assets/jules.png' },
    { id: '5', text: 'See you there.', avatar: '../assets/mara.png' },
    { id: '6', text: 'The side door is open.', avatar: '../assets/jules.png' },
    { id: '7', text: 'Perfect.', avatar: '../assets/mara.png' },
    { id: '8', text: 'On my way.', avatar: '../assets/jules.png' },
  ])
  const [draft, setDraft] = useState('')
  const [focused, setFocused] = useState(false)
  const [revision, setRevision] = useState(0)
  const [sequence, setSequence] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  function loadEarlier() {
    request<Message[]>('http://localhost:8788/history', {
      onData: (older) => {
        setMessages((current) => [...older, ...current])
        setLoaded(true)
      },
      onStart: () => setError(''),
      onError: (message) => setError(message),
    })
  }
  function send() {
    const message: Message = {
      id: 'out-' + (sequence + 1),
      text: draft,
      avatar: '../assets/jules.png',
    }
    setMessages((current) => [...current, message])
    setSequence(sequence + 1)
    setDraft('')
    setFocused(false)
  }
  return (
    <Navigation path={path} onChange={setPath}>
      <Screen>
        <Toolbar title="Inbox" />
        <Pressable
          accessibilityLabel="Open Studio chat"
          verticalAlignment="top"
          padding={12}
          onClick={() => setPath(['Studio'])}
        >
          <Row>
            <Image src="../assets/mara.png" width={40} height={40} />
            <Column paddingLeft={12}>
              <Text>Studio</Text>
              <Text>Open conversation</Text>
            </Column>
          </Row>
        </Pressable>
      </Screen>
      {path.map((room) => (
        <Screen key={room}>
          <Toolbar title={room}>
            <Action text="Earlier" disabled={loaded} onClick={loadEarlier} />
            <Action text="Pinned" onClick={() => setRevision((v) => v + 1)} />
          </Toolbar>
          <Grid rows="*,auto,auto">
            <List
              row={0}
              initialAnchor="end"
              followEnd
              scrollTo={revision > 0 ? '3' : ''}
              scrollAlign="center"
              scrollTrigger={revision}
            >
              {messages.map((item) => (
                <Row key={item.id} padding={8}>
                  <Image
                    src={item.avatar}
                    assets={['../assets/mara.png', '../assets/jules.png']}
                    width={32}
                    height={32}
                  />
                  <Text
                    textWrap
                    maxWidth="83%"
                    marginLeft={6}
                    padding={8}
                    backgroundColor="#deefe9"
                    borderRadius={9}
                  >
                    {item.text}
                  </Text>
                </Row>
              ))}
            </List>
            <TextArea
              row={1}
              value={draft}
              onChange={setDraft}
              focused={focused}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              minLines={1}
              maxLines={4}
              placeholder="Message"
            />
            <Column row={2}>
              {error.length > 0 && <Text>{error}</Text>}
              <Row>
                <Button text="Compose" onClick={() => setFocused(true)} />
                <Button text="Send" disabled={draft.trim().length === 0} onClick={send} />
              </Row>
            </Column>
          </Grid>
        </Screen>
      ))}
    </Navigation>
  )
}
