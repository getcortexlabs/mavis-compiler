import { Button, Stack, Text, Toggle } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Message } from './models'

interface Props {
  message: Message
  onOpen: (message: Message) => void
  onArchive: (message: Message) => void
  onRead: (read: boolean) => void
}
export default function InboxRow(props: Props) {
  const minutes = props.message.words / 200
  return (
    <Stack axis="horizontal">
      {!props.message.sender.isKnown && <Text>?</Text>}
      <Text>{props.message.sender.name}</Text>
      <Text>{props.message.subject}</Text>
      {minutes > 1 && <Text>Long read</Text>}
      <Toggle checked={props.message.isRead} onChange={props.onRead} />
      <Button onClick={() => props.onOpen(props.message)}>Open</Button>
      <Button onClick={() => props.onArchive(props.message)}>Archive</Button>
    </Stack>
  )
}
