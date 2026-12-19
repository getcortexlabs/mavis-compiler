import { useState } from 'react'
import { Button, Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Counter() {
  const [count, setCount] = useState(0)
  function increment() {
    setCount((previous) => previous + 1)
  }
  return (
    <Column>
      <Text>Count: {count}</Text>
      <Button onClick={increment}>Increment</Button>
    </Column>
  )
}
