import { useState } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import InboxRow from './InboxRow'
import type { Sender, Message } from './models'

export default function Inbox() {
  const [ana] = useState<Sender>({ name: 'Ana', isKnown: true })
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 1,
      sender: { name: 'Ana', isKnown: true },
      subject: 'Lunch on Friday',
      words: 40,
      isRead: false,
    },
    {
      id: 2,
      sender: { name: 'Billing', isKnown: false },
      subject: 'Your invoice',
      words: 320,
      isRead: true,
    },
  ])
  const [archived, setArchived] = useState<Message[]>([]),
    [next, setNext] = useState(3)
  const unread = messages.filter((message) => !message.isRead).length
  function mark(message: Message, read: boolean) {
    setMessages((p) => p.map((m) => (m === message ? { ...m, isRead: read } : m)))
  }
  function open(message: Message) {
    mark(message, true)
  }
  function archive(message: Message) {
    setMessages((p) => p.filter((other) => other !== message))
    setArchived((p) => [...p, message])
  }
  function receive() {
    setMessages((p) => [
      ...p,
      { id: next, sender: ana, subject: `Message ${next}`, words: next * 90, isRead: false },
    ])
    setNext((n) => n + 1)
  }
  return (
    <Stack>
      <Text>
        {unread} unread, {archived.length} archived
      </Text>
      {messages.map((message) => (
        <InboxRow
          key={message.id}
          message={message}
          onOpen={open}
          onArchive={archive}
          onRead={(read) => mark(message, read)}
        />
      ))}
      <Button onClick={receive}>Receive</Button>
    </Stack>
  )
}
