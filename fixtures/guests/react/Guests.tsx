import { useState, Fragment } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Guests() {
  const [guests, setGuests] = useState<string[]>([])
  const [waiting] = useState(['Ana', 'Bruno', 'Clara'])
  const [tables] = useState([2, 4, 6])
  const count = guests.length
  function invite() {
    setGuests((previous) => [...previous, `Guest ${count + 1}`])
  }
  return (
    <Stack>
      {count === 0 ? (
        <Text>Nobody yet</Text>
      ) : (
        <>
          <Text>{count} invited</Text>
          {guests.map((guest, index) => (
            <Text key={index}>
              {index + 1}. {guest}
            </Text>
          ))}
        </>
      )}
      <Button onClick={invite}>Invite</Button>
      <Button onClick={() => setGuests([])}>Clear</Button>
      {waiting.map((name) => (
        <Stack key={name} axis="horizontal">
          <Text>{name}</Text>
          <Button onClick={() => setGuests((previous) => [...previous, name])}>Seat</Button>
        </Stack>
      ))}
      {tables.map((seats, position) => (
        <Fragment key={position}>
          {position === 0 ? <Text>Smallest table: {seats}</Text> : <Text>Table for {seats}</Text>}
        </Fragment>
      ))}
    </Stack>
  )
}
