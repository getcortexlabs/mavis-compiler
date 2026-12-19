import { useState } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Stepper() {
  const [quantity, setQuantity] = useState(1)
  const [limit] = useState(5)
  const [isLocked, setIsLocked] = useState(false)
  const remaining = limit - quantity
  const isFull = remaining === 0
  const canRemove = quantity > 1 && !isLocked
  function add() {
    if (!isLocked && !isFull) setQuantity((n) => n + 1)
  }
  function remove() {
    if (canRemove) setQuantity((n) => n - 1)
  }
  return (
    <Stack>
      <Text>Quantity: {quantity}</Text>
      {isLocked ? (
        <Text>Locked</Text>
      ) : isFull ? (
        <Text>No more room</Text>
      ) : remaining === 1 ? (
        <Text>One left</Text>
      ) : (
        <Text>{remaining} left</Text>
      )}
      <Stack axis="horizontal">
        <Button onClick={remove}>-</Button>
        <Button onClick={add}>+</Button>
      </Stack>
      <Button onClick={() => setIsLocked((v) => !v)}>{isLocked ? 'Unlock' : 'Lock'}</Button>
      {quantity >= limit / 2 && !isFull && (
        <>
          <Text>Past the middle</Text>
          <Text>Limit: {limit}</Text>
        </>
      )}
    </Stack>
  )
}
