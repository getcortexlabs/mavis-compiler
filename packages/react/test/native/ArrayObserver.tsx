import { useEffect, useState } from 'react'
import { Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Props {
  items: string[]
  filtered: string[]
}

export default function ArrayObserver({ items, filtered }: Props) {
  const [changes, setChanges] = useState(0)
  useEffect(() => setChanges((n) => n + 1), [items, filtered])
  return <Text>Child effects {changes}</Text>
}
