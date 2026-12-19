import { useMemo, useState } from 'react'
import {
  Action,
  Box,
  Column,
  Glass,
  Grid,
  Input,
  Navigation,
  Screen,
  Scroll,
  Text,
  Toggle,
  Toolbar,
} from '@getcortexlabs/mavis-compiler-react/ui'
import ExpenseRow from './ExpenseRow'
import ExpenseDetail from './ExpenseDetail'
import ExpenseEditor from './ExpenseEditor'
import type { Expense, ExpenseRoute } from '../src/models'
import './Expenses.css'

export default function Expenses() {
  const [expenses, setExpenses] = useState<Expense[]>([
    { id: 1, title: 'Rent', amount: 950, isPaid: true },
    { id: 2, title: 'Groceries', amount: 82.4, isPaid: false },
    { id: 3, title: 'Train pass', amount: 49, isPaid: false },
  ])
  const [path, setPath] = useState<ExpenseRoute[]>([])
  const [nextId, setNextId] = useState(4)
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [onlyOpen, setOnlyOpen] = useState(false)
  const shown = useMemo(
    () => expenses.filter((expense) => !onlyOpen || !expense.isPaid),
    [expenses, onlyOpen],
  )
  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0)
  const open = expenses
    .filter((expense) => !expense.isPaid)
    .reduce((sum, expense) => sum + expense.amount, 0)
  const entered = Number(amount)
  const canSave = title.trim().length > 0 && entered > 0

  function close() {
    setTitle('')
    setAmount('')
    setIsAdding(false)
  }

  function save() {
    if (!canSave) return
    const expense: Expense = { id: nextId, title: title.trim(), amount: entered, isPaid: false }
    setExpenses((previous) => [...previous, expense])
    setNextId((previous) => previous + 1)
    close()
  }

  function setPaid(id: number, paid: boolean) {
    setExpenses((previous) =>
      previous.map((expense) => (expense.id === id ? { ...expense, isPaid: paid } : expense)),
    )
  }
  function showExpense(screen: 'detail' | 'edit', expense: Expense) {
    const route: ExpenseRoute = { screen, expense }
    setPath((previous) => [...previous, route])
  }
  function dismiss(route: ExpenseRoute) {
    setPath((previous) => previous.filter((entry) => entry !== route))
  }
  function saveAmount(route: ExpenseRoute, value: number) {
    setExpenses((previous) =>
      previous.map((expense) =>
        expense.id === route.expense.id ? { ...expense, amount: value } : expense,
      ),
    )
    dismiss(route)
  }

  function remove(id: number) {
    setExpenses((previous) => previous.filter((expense) => expense.id !== id))
  }

  return (
    <Navigation path={path} onChange={setPath}>
      <Screen className="page">
        <Toolbar title="Expenses" largeTitle>
          {isAdding && <Action action="close" placement="start" onClick={close} />}
          {isAdding ? (
            <Action text="Save" placement="end" onClick={save} />
          ) : (
            <Action action="add" placement="end" onClick={() => setIsAdding(true)} />
          )}
        </Toolbar>
        <Box>
          <Scroll>
            <Column className="list">
              <Grid columns="1fr auto" className="filter">
                <Text col={0} className="caption">
                  Only what is still to pay
                </Text>
                <Toggle col={1} checked={onlyOpen} onChange={setOnlyOpen} />
              </Grid>
              {shown.length === 0 && <Text className="empty">Nothing to show</Text>}
              {shown.map((expense) => (
                <ExpenseRow
                  key={expense.id}
                  expense={expense}
                  onOpen={() => showExpense('detail', expense)}
                  onToggle={() => setPaid(expense.id, !expense.isPaid)}
                  onRemove={() => remove(expense.id)}
                />
              ))}
            </Column>
          </Scroll>
          {isAdding ? (
            <Glass verticalAlignment="bottom" radius={26} className="composer">
              <Column>
                <Input
                  value={title}
                  onChange={setTitle}
                  placeholder="What was it for?"
                  className="field"
                />
                <Input
                  value={amount}
                  onChange={setAmount}
                  placeholder="How much?"
                  className="field"
                />
                {!canSave && <Text className="hint">A name and an amount above zero</Text>}
              </Column>
            </Glass>
          ) : (
            <Glass
              columns="auto auto"
              verticalAlignment="bottom"
              horizontalAlignment="center"
              className="totals"
            >
              <Text col={0} className="figure">
                {total.toFixed(2)} in all
              </Text>
              <Text col={1} className="figure due">
                {open.toFixed(2)} to pay
              </Text>
            </Glass>
          )}
        </Box>
      </Screen>
      {path.map((route) =>
        route.screen === 'detail' ? (
          <ExpenseDetail
            expenseId={route.expense.id}
            expenses={expenses}
            onEdit={(expense) => showExpense('edit', expense)}
            onPay={(expense) => setPaid(expense.id, true)}
          />
        ) : (
          <ExpenseEditor
            originalAmount={route.expense.amount}
            onSave={(value) => saveAmount(route, value)}
            onCancel={() => dismiss(route)}
          />
        ),
      )}
    </Navigation>
  )
}
