import { useState } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Scoreboard() {
  const title = 'Scoreboard'
  const [home, setHome] = useState(0)
  const [away, setAway] = useState(0)
  const reset = () => {
    setHome(0)
    setAway(0)
  }
  return (
    <Stack>
      <Text>{title}</Text>
      <Text>{'Total: ' + (home + away)}</Text>
      <Stack axis="horizontal">
        <Button onClick={() => setHome((n) => n + 1)}>Home {home}</Button>
        <Button onClick={() => setAway((n) => n + 1)}>Away {away}</Button>
      </Stack>
      <Button onClick={reset}>Reset</Button>
    </Stack>
  )
}
