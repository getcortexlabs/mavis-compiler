import { Box, Button, Column, Grid, Icon, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Expense } from '../src/models'
import './ExpenseRow.css'

interface Props {
  expense: Expense
  onOpen: () => void
  onToggle: () => void
  onRemove: () => void
}
export default function ExpenseRow({ expense, onOpen, onToggle, onRemove }: Props) {
  return (
    <Column className="card">
      <Grid columns="auto 1fr auto">
        <Box col={0} className="mark">
          {expense.isPaid ? (
            <Icon name="check-circle" className="icon paid" />
          ) : (
            <Icon name="circle" className="icon" />
          )}
        </Box>
        <Button col={1} className="title" onClick={onOpen}>
          {expense.title}
        </Button>
        <Text col={2} className="amount">
          {expense.amount.toFixed(2)}
        </Text>
      </Grid>
      <Grid columns="1fr auto auto" className="actions">
        <Text col={0} className="status">
          {expense.isPaid ? 'Paid' : 'Still to pay'}
        </Text>
        <Button col={1} className="action" onClick={onToggle}>
          {expense.isPaid ? 'Undo' : 'Pay'}
        </Button>
        <Button col={2} className="action remove" onClick={onRemove}>
          Remove
        </Button>
      </Grid>
    </Column>
  )
}
