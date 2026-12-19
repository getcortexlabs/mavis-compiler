import { useState, useRef, useEffect } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Ledger() {
  const title = 'Ledger'
  const [amounts] = useState([10, 25, 5])
  const [rates, setRates] = useState([0.5])
  const [rows] = useState([
    [1, 2],
    [3, 4],
  ])
  const [isOpen, setIsOpen] = useState(true)
  const [visits, setVisits] = useState(0)
  const mounted = useRef(false)
  useEffect(() => {
    if (mounted.current && isOpen) setVisits((n) => n + 1)
    mounted.current = true
  }, [isOpen])
  const entries = amounts.length + rates.length
  return isOpen ? (
    <Stack>
      <Text>{title.length > 5 ? `${title}, in full` : title}</Text>
      <Text>
        {entries} entries, {visits} visits
      </Text>
      {amounts.map((amount, index) => (
        <Text key={index}>Amount {amount}</Text>
      ))}
      {amounts.map((amount, position) => (
        <Text key={amount}>
          {position}: {amount}
        </Text>
      ))}
      {rows.map((row, i) => (
        <Stack key={i} axis="horizontal">
          {row.map((cell) => (
            <Text key={cell}>{cell}</Text>
          ))}
        </Stack>
      ))}
      <Button onClick={() => setRates(amounts)}>Copy</Button>
      <Button onClick={() => setIsOpen(false)}>Close</Button>
    </Stack>
  ) : (
    <Button onClick={() => setIsOpen(true)}>Open</Button>
  )
}
