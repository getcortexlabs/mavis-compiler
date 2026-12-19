import { Grid, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import './PlanRow.css'

export default function PlanRow({ label, value }: { label: string; value: string }) {
  return (
    <Grid columns="1fr auto" className="row">
      <Text col={0}>{label}</Text>
      <Text col={1} className="value">
        {value}
      </Text>
    </Grid>
  )
}
