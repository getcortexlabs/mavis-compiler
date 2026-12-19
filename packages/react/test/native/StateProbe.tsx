import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Column, Input, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import ArrayObserver from './ArrayObserver'

export default function StateProbe() {
  const [count, setCount] = useState(0)
  const [seen, setSeen] = useState(0)
  const [items, setItems] = useState<string[]>([])
  const [runs, setRuns] = useState(0)
  const [form, setForm] = useState({ name: '' })
  const last = useRef(0)
  const [previous, setPrevious] = useState(0)
  const initial = useMemo(() => count, [])
  const filtered = useMemo(() => items.filter((item) => item.length > 1), [items])

  useEffect(() => {
    setPrevious(last.current)
    last.current = count
  }, [count])
  useEffect(() => setRuns((n) => n + 1), [items])

  function record() {
    setSeen(count)
  }
  function copyItems() {
    const next = [...items]
    setItems(next)
    setItems(next)
  }
  function step() {
    setCount(count + 1)
    setCount(count + 1)
    setCount((n) => n + 1)
    record()
  }

  return (
    <Column>
      <Button onClick={step}>Step</Button>
      <Text>
        Count {count}, seen {seen}, previous {previous}, initial {initial}
      </Text>
      <Button onClick={copyItems}>Copy items</Button>
      <Button
        onClick={() => {
          const same = items
          setItems(same)
        }}
      >
        Keep items
      </Button>
      <Text>Effects {runs}</Text>
      <ArrayObserver items={items} filtered={filtered} />
      <Input
        placeholder="Name"
        value={form.name}
        onChange={(name) => setForm((f) => ({ ...f, name }))}
      />
      <Text>Hello {form.name}</Text>
    </Column>
  )
}
