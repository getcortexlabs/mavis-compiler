import { useState } from 'react'
import { Button, Input, Stack, Text, Toggle } from '@getcortexlabs/mavis-compiler-react/ui'

interface Todo {
  id: number
  title: string
  done: boolean
}
export default function Todos() {
  const [todos, setTodos] = useState<Todo[]>([])
  const [draft, setDraft] = useState('')
  const [nextId, setNextId] = useState(1)
  const [hideDone, setHideDone] = useState(false)
  const remaining = todos.filter((todo) => !todo.done).length
  const visible = todos.filter((todo) => !(hideDone && todo.done))
  function add() {
    const title = draft
    if (title === '') return
    setTodos((previous) => [...previous, { id: nextId, title, done: false }])
    setNextId((n) => n + 1)
    setDraft('')
  }
  function toggle(todo: Todo) {
    setTodos((previous) =>
      previous.map((item) => (item === todo ? { ...item, done: !item.done } : item)),
    )
  }
  function remove(todo: Todo) {
    setTodos((previous) => previous.filter((item) => item !== todo))
  }
  function summary(count: number) {
    if (count === 0) return 'All done'
    return count === 1 ? '1 task left' : `${count} tasks left`
  }
  return (
    <Stack>
      <Input value={draft} onChange={setDraft} placeholder="What needs doing?" />
      <Button onClick={add}>Add</Button>
      <Text>{summary(remaining)}</Text>
      <Toggle checked={hideDone} onChange={setHideDone} />
      {visible.map((todo) => (
        <Stack key={todo.id} axis="horizontal">
          <Text>{todo.title}</Text>
          <Button onClick={() => toggle(todo)}>{todo.done ? 'Undo' : 'Done'}</Button>
          <Button onClick={() => remove(todo)}>Remove</Button>
        </Stack>
      ))}
      {todos.some((todo) => todo.done) && (
        <Button onClick={() => setTodos((previous) => previous.filter((todo) => !todo.done))}>
          Clear done
        </Button>
      )}
    </Stack>
  )
}
