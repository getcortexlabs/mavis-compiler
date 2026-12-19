import { useState } from 'react'
import { Button, Input, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

interface Item {
  name: string
  price: number
  quantity: number
}
export default function Cart() {
  const [catalog] = useState(['Tea', 'Milk', 'Bread'])
  const [items, setItems] = useState<Item[]>([]),
    [coupons, setCoupons] = useState<string[]>([]),
    [code, setCode] = useState('')
  const lines = items.map((item, index) => `${index + 1}. ${item.quantity} x ${item.name}`)
  const isEmpty = items.every((item) => item.quantity === 0)
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    pieces = items.reduce((count, item) => count + item.quantity, 0)
  function add(name: string) {
    const at = items.findIndex((item) => item.name === name)
    if (at === -1) {
      setItems((p) => [...p, { name, price: name.length, quantity: 1 }])
      return
    }
    const found = items.filter((item) => item.name === name)
    setItems((p) =>
      p.map((item) => ({
        ...item,
        quantity: found.includes(item) ? item.quantity + 1 : item.quantity,
      })),
    )
  }
  function units() {
    let count = 0
    const doubled = items.filter((item) => item.quantity > 1).length
    count += items.length
    if (doubled > 0) count = count + doubled
    return count
  }
  function redeem() {
    const entered = code
    if (entered === '' || coupons.includes(entered)) return
    let next = [...coupons, entered]
    if (next.length > 2) next = [entered]
    setCoupons(next)
    setCode('')
  }
  return (
    <Stack>
      <Stack axis="horizontal">
        {catalog.map((name) => (
          <Button key={name} onClick={() => add(name)}>
            {name}
          </Button>
        ))}
      </Stack>
      {isEmpty ? (
        <Text>Nothing yet</Text>
      ) : (
        <>
          {lines.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
          <Text>{units()} units</Text>
          <Text>
            {pieces} pieces for {total}
          </Text>
          <Button onClick={() => setItems((p) => p.filter((item, i) => i !== 0))}>
            Drop the first
          </Button>
        </>
      )}
      <Input value={code} onChange={setCode} placeholder="Coupon" />
      <Button onClick={redeem}>Redeem</Button>
      <Text>
        {coupons.length} coupons, {coupons.indexOf('TEN') + 1}
      </Text>
    </Stack>
  )
}
