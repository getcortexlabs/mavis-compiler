import { useState } from 'react'
import { Button, Grid, Stack, Text, Toggle } from '@getcortexlabs/mavis-compiler-react/ui'
import PlanRow from './PlanRow'
import './Plan.css'

export default function Plan() {
  const [seats, setSeats] = useState(3),
    [isYearly, setIsYearly] = useState(false),
    [isConfirmed, setIsConfirmed] = useState(false)
  const price = isYearly ? 96 : 10,
    total = seats * price
  function remove() {
    if (seats > 1) setSeats((n) => n - 1)
  }
  return (
    <Stack className="screen">
      <Text className="title">Team plan</Text>
      <Text textWrap className="lead">
        Everything in Free, and shared projects for the whole team, with no limit on how many.
      </Text>
      <Stack className="card">
        <PlanRow label="Seats" value={`${seats}`} />
        <PlanRow label="Each" value={`${price} a ${isYearly ? 'year' : 'month'}`} />
        <Grid columns="1fr auto" className="setting">
          <Text col={0}>Pay by the year</Text>
          <Toggle col={1} checked={isYearly} onChange={setIsYearly} />
        </Grid>
      </Stack>
      <Stack axis="horizontal" horizontalAlignment="center" className="stepper">
        <Button className="round" onClick={remove}>
          -
        </Button>
        <Text className="count">{seats}</Text>
        <Button className="round" onClick={() => setSeats((n) => n + 1)}>
          +
        </Button>
      </Stack>
      <Text className="total">{total} in all</Text>
      <Button className="primary" onClick={() => setIsConfirmed(true)}>
        Continue
      </Button>
      {isConfirmed && (
        <Text horizontalAlignment="right" className="thanks">
          Thank you
        </Text>
      )}
    </Stack>
  )
}
