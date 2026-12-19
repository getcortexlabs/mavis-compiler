import { Button, Column, Screen, Text, Toolbar } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Expense } from '../src/models'

interface Props {
  expenseId: number
  expenses: Expense[]
  onEdit: (expense: Expense) => void
  onPay: (expense: Expense) => void
}

export default function ExpenseDetail({ expenseId, expenses, onEdit, onPay }: Props) {
  return (
    <Screen>
      <Toolbar title="Expense details" />
      <Column padding={24}>
        {expenses
          .filter((entry) => entry.id === expenseId)
          .map((expense) => (
            <Column key={expense.id}>
              <Text fontWeight={600}>{expense.title}</Text>
              <Text>{expense.amount.toFixed(2)}</Text>
              <Text>{expense.isPaid ? 'Paid' : 'Still to pay'}</Text>
              <Button onClick={() => onEdit(expense)}>Edit amount</Button>
              {!expense.isPaid && <Button onClick={() => onPay(expense)}>Mark as paid</Button>}
            </Column>
          ))}
      </Column>
    </Screen>
  )
}
