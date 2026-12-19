import { useState } from 'react'
import { Button, Input, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Tip() {
  const [bill, setBill] = useState('')
  const [percent, setPercent] = useState(15)
  const [people, setPeople] = useState(2)
  const amount = Number(bill)
  const isValid = bill.trim() !== '' && !isNaN(amount) && amount > 0
  const tip = (amount * percent) / 100
  const each = (amount + tip) / people
  function leave() {
    if (people > 1) setPeople((n) => n - 1)
  }
  return (
    <Stack>
      <Input value={bill} onChange={setBill} placeholder="Bill" />
      <Stack axis="horizontal">
        <Button onClick={() => setPercent(10)}>10%</Button>
        <Button onClick={() => setPercent(15)}>15%</Button>
        <Button onClick={() => setPercent(20)}>20%</Button>
      </Stack>
      <Stack axis="horizontal">
        <Button onClick={leave}>-</Button>
        <Text>{people} people</Text>
        <Button onClick={() => setPeople((n) => n + 1)}>+</Button>
      </Stack>
      {isValid ? (
        <Stack>
          <Text>Bill as read: {amount}</Text>
          <Text>
            Tip {tip.toFixed(2)} at {percent}%
          </Text>
          <Text>
            Each pays {each.toFixed(2)}, or {Math.ceil(each)} rounded up
          </Text>
          <Text>Off by {Math.abs(Math.round(each) - each).toFixed(2)} from the nearest whole</Text>
        </Stack>
      ) : (
        <Text>Enter the bill</Text>
      )}
    </Stack>
  )
}
