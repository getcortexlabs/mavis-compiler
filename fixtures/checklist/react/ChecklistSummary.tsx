import { useState, useRef, useEffect } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Props {
  title: string
  titles: string[]
  left: number
  total: number
  renames: number
  onClear: () => void
}
export default function ChecklistSummary({ title, titles, left, total, renames, onClear }: Props) {
  const [changes, setChanges] = useState(0)
  const mounted = useRef(false)
  const isDone = total > 0 && left === 0,
    longest = titles.filter((t) => t.length > 7).length
  useEffect(() => {
    if (mounted.current) setChanges((n) => n + 1)
    mounted.current = true
  }, [left])
  return (
    <Stack>
      <Text>
        {title}: {left} of {total} left
      </Text>
      <Text>
        {longest} long, {renames} renamed, {changes} changes
      </Text>
      {isDone && <Text>All packed</Text>}
      {total > 0 && <Button onClick={onClear}>Clear</Button>}
    </Stack>
  )
}
