import { useState } from 'react'
import {
  Action,
  Box,
  Button,
  Column,
  Glass,
  Input,
  Navigation,
  Screen,
  Scroll,
  Text,
  Toolbar,
} from '@getcortexlabs/mavis-compiler-react/ui'
import TaskRow from './TaskRow'
import type { Task } from './models'
import './App.css'

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([
    { id: 1, title: 'Read src/App.tsx', isDone: true },
    { id: 2, title: 'Change something in it', isDone: false },
    { id: 3, title: 'Build it again', isDone: false },
  ])
  const [nextId, setNextId] = useState(4)
  const [draft, setDraft] = useState('')
  const left = tasks.filter((task) => !task.isDone).length

  function add() {
    if (draft.trim().length === 0) return
    const task: Task = { id: nextId, title: draft.trim(), isDone: false }
    setTasks((previous) => [...previous, task])
    setNextId((previous) => previous + 1)
    setDraft('')
  }
  function toggle(id: number) {
    setTasks((previous) =>
      previous.map((task) => (task.id === id ? { ...task, isDone: !task.isDone } : task)),
    )
  }

  return (
    <Navigation>
      <Screen>
        <Toolbar title="__TITLE__">
          {left < tasks.length && (
            <Action
              text="Clear"
              placement="end"
              onClick={() => setTasks((previous) => previous.filter((task) => !task.isDone))}
            />
          )}
        </Toolbar>
        <Box>
          <Scroll>
            <Column className="list">
              <Text className="count">{left === 0 ? 'Nothing left to do' : `${left} to do`}</Text>
              {tasks.map((task) => (
                <TaskRow key={task.id} task={task} onToggle={() => toggle(task.id)} />
              ))}
            </Column>
          </Scroll>
          <Glass columns="1fr auto" verticalAlignment="bottom" radius={26} className="composer">
            <Input
              col={0}
              value={draft}
              onChange={setDraft}
              placeholder="Something to do"
              className="field"
            />
            <Button col={1} className="add" onClick={add}>
              Add
            </Button>
          </Glass>
        </Box>
      </Screen>
    </Navigation>
  )
}
