import { useState } from 'react'
import { Button, Input, Stack } from '@getcortexlabs/mavis-compiler-react/ui'
import ChecklistItem from './ChecklistItem'
import ChecklistSummary from './ChecklistSummary'

interface Item {
  id: number
  title: string
  done: boolean
}
export default function Checklist() {
  const [items, setItems] = useState<Item[]>([
    { id: 1, title: 'Passport', done: false },
    { id: 2, title: 'Tickets', done: true },
  ])
  const [draft, setDraft] = useState(''),
    [nextId, setNextId] = useState(3),
    [renames, setRenames] = useState(0)
  const titles = items.map((i) => i.title),
    left = items.filter((i) => !i.done).length
  function add() {
    if (draft === '') return
    setItems((p) => [...p, { id: nextId, title: draft, done: false }])
    setNextId((n) => n + 1)
    setDraft('')
  }
  function rename(item: Item, title: string) {
    setItems((p) => p.map((i) => (i === item ? { ...i, title } : i)))
    setRenames((n) => n + 1)
  }
  return (
    <Stack>
      <ChecklistSummary
        title="Packing"
        titles={titles}
        left={left}
        total={items.length}
        renames={renames}
        onClear={() => setItems([])}
      />
      {items.map((item, index) => (
        <ChecklistItem
          key={item.id}
          position={index + 1}
          title={item.title}
          done={item.done}
          onToggle={(done) => setItems((p) => p.map((i) => (i === item ? { ...i, done } : i)))}
          onRename={(title) => rename(item, title)}
          onRemove={() => setItems((p) => p.filter((i) => i !== item))}
        />
      ))}
      <Input value={draft} onChange={setDraft} placeholder="Add an item" />
      <Button onClick={add}>Add</Button>
    </Stack>
  )
}
