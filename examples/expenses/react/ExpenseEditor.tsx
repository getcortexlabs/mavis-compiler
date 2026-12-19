import { useEffect, useState } from 'react'
import { Action, Input, Screen, Toolbar } from '@getcortexlabs/mavis-compiler-react/ui'

interface Props {
  originalAmount: number
  onSave: (amount: number) => void
  onCancel: () => void
}

export default function ExpenseEditor({ originalAmount, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState('')
  useEffect(() => {
    setDraft(originalAmount.toFixed(2))
  }, [originalAmount])

  function save() {
    const value = Number(draft)
    if (value > 0) onSave(value)
  }

  return (
    <Screen>
      <Toolbar title="Edit amount">
        <Action text="Cancel" placement="start" onClick={onCancel} />
        <Action text="Save" placement="end" onClick={save} />
      </Toolbar>
      <Input value={draft} onChange={setDraft} placeholder="Amount" padding={24} />
    </Screen>
  )
}
