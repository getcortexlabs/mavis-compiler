import { useState, useRef, useEffect } from 'react'
import { Button, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Tally() {
  const [score, setScore] = useState(0),
    [best, setBest] = useState(0),
    [moves, setMoves] = useState(0)
  const [trend, setTrend] = useState('Steady'),
    [banner, setBanner] = useState('')
  const previous = useRef(score)
  const winning = score >= 3
  useEffect(() => {
    if (score === previous.current) return
    setMoves((n) => n + 1)
    setTrend(score > previous.current ? 'Up' : 'Down')
    setBest((n) => (score > n ? score : n))
    previous.current = score
  }, [score])
  useEffect(() => {
    setBanner(winning ? 'You are winning' : 'Keep going')
  }, [winning])
  const over = moves >= 10
  useEffect(() => {
    if (over) setScore(0)
  }, [over])
  return (
    <Stack>
      <Text>{banner}</Text>
      <Text>
        Score: {score} (best {best})
      </Text>
      <Text>
        {trend} after {moves} moves
      </Text>
      <Stack axis="horizontal">
        <Button onClick={() => setScore((n) => n - 1)}>Lose</Button>
        <Button onClick={() => setScore((n) => n + 1)}>Win</Button>
      </Stack>
    </Stack>
  )
}
