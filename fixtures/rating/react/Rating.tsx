import { useState, useEffect } from 'react'
import { Button, Stack, Text, range } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Rating() {
  const [stars, setStars] = useState(5),
    [rating, setRating] = useState(3),
    [votes, setVotes] = useState(0)
  const [history, setHistory] = useState<number[]>([])
  function rate(value: number) {
    setRating(value)
    setHistory((previous) => [...previous, value])
  }
  function symbol(position: number) {
    return position <= rating ? '★' : '☆'
  }
  useEffect(() => {
    setVotes(history.length)
  }, [history])
  return (
    <Stack>
      <Stack axis="horizontal">
        {range(stars).map((star) => (
          <Button key={star} onClick={() => rate(star)}>
            {symbol(star)}
          </Button>
        ))}
      </Stack>
      {range(3).map((step, index) => (
        <Text key={index}>
          Step {step} comes at {index}
        </Text>
      ))}
      <Text>
        {rating} of {stars}, after {votes} votes
      </Text>
      <Button onClick={() => setStars((n) => n + 1)}>More stars</Button>
    </Stack>
  )
}
