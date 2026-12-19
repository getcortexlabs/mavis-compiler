import { useState } from 'react'
import { Button, Input, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Props {
  position: number
  title: string
  done: boolean
  onToggle: (done: boolean) => void
  onRename: (title: string) => void
  onRemove: () => void
}
export default function ChecklistItem({
  position,
  title,
  done,
  onToggle,
  onRename,
  onRemove,
}: Props) {
  const [isEditing, setIsEditing] = useState(false),
    [draft, setDraft] = useState('')
  function edit() {
    setDraft(title)
    setIsEditing(true)
  }
  function save() {
    setIsEditing(false)
    if (draft !== title) onRename(draft)
  }
  return (
    <Stack axis="horizontal">
      <Text>{position}.</Text>
      {isEditing ? (
        <>
          <Input value={draft} onChange={setDraft} placeholder="Title" />
          <Button onClick={save}>Save</Button>
        </>
      ) : (
        <>
          <Text>{title}</Text>
          <Button onClick={() => onToggle(!done)}>{done ? 'Undo' : 'Done'}</Button>
          <Button onClick={edit}>Edit</Button>
          <Button onClick={onRemove}>Remove</Button>
        </>
      )}
    </Stack>
  )
}
