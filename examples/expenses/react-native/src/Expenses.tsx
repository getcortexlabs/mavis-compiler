import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useCallback, useMemo, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ExpenseRow } from './ExpenseRow'
import type { Expense } from './models'
import type { ExpensesStack } from './navigation'
import { colors, shared, spacing } from './theme'

export function Expenses() {
  const navigation = useNavigation<NativeStackNavigationProp<ExpensesStack>>()
  const [expenses, setExpenses] = useState<Expense[]>([
    { id: 1, title: 'Rent', amount: 950, isPaid: true },
    { id: 2, title: 'Groceries', amount: 82.4, isPaid: false },
    { id: 3, title: 'Train pass', amount: 49, isPaid: false },
  ])
  const [nextId, setNextId] = useState(4)
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(false)

  const shown = useMemo(
    () => expenses.filter((expense) => !onlyOpen || !expense.isPaid),
    [expenses, onlyOpen],
  )
  const total = useMemo(
    () => expenses.reduce((sum, expense) => sum + expense.amount, 0),
    [expenses],
  )
  const canSave = title.trim().length > 0 && Number(amount) > 0

  const add = useCallback(() => {
    if (!canSave) return
    setExpenses([
      ...expenses,
      { id: nextId, title: title.trim(), amount: Number(amount), isPaid: false },
    ])
    setNextId(nextId + 1)
    setTitle('')
    setAmount('')
  }, [amount, canSave, expenses, nextId, title])

  function toggle(id: number) {
    setExpenses(
      expenses.map((expense) =>
        expense.id === id ? { ...expense, isPaid: !expense.isPaid } : expense,
      ),
    )
  }

  function remove(id: number) {
    setExpenses(expenses.filter((expense) => expense.id !== id))
  }

  return (
    <SafeAreaView edges={['bottom']} style={styles.page}>
      <View style={styles.filter}>
        <Text style={styles.label}>Only what is still to pay</Text>
        <Switch
          accessibilityLabel="Hide what is paid"
          onValueChange={setOnlyOpen}
          value={onlyOpen}
        />
      </View>
      <FlatList
        contentContainerStyle={styles.list}
        data={shown}
        keyExtractor={(expense) => String(expense.id)}
        ListEmptyComponent={<Text style={[shared.caption, styles.empty]}>Nothing to show</Text>}
        renderItem={({ item }) => (
          <ExpenseRow
            expense={item}
            onOpen={() =>
              navigation.navigate('ExpenseDetail', {
                id: item.id,
                title: item.title,
                amount: item.amount,
                isPaid: item.isPaid,
              })
            }
            onRemove={() => remove(item.id)}
            onToggle={() => toggle(item.id)}
          />
        )}
      />
      <View style={styles.composer}>
        <TextInput
          onChangeText={setTitle}
          placeholder="What was it for?"
          placeholderTextColor={colors.muted}
          style={styles.field}
          value={title}
        />
        <View style={styles.entry}>
          <TextInput
            keyboardType="decimal-pad"
            onChangeText={setAmount}
            placeholder="How much?"
            placeholderTextColor={colors.muted}
            style={[styles.field, styles.grows]}
            value={amount}
          />
          <Pressable
            accessibilityRole="button"
            disabled={!canSave}
            onPress={add}
            style={[styles.add, !canSave && styles.off]}
          >
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>
        <View style={styles.totals}>
          <Text style={shared.caption}>In all</Text>
          <Text style={shared.title}>{total.toFixed(2)}</Text>
        </View>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: spacing.sm,
  },
  label: { fontSize: 15, color: colors.text },
  list: { gap: 10, padding: spacing.md },
  empty: { textAlign: 'center' },
  composer: {
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    gap: spacing.sm,
    padding: spacing.md,
  },
  field: {
    backgroundColor: colors.page,
    borderRadius: 10,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  entry: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grows: { flex: 1 },
  add: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    height: 44,
    paddingHorizontal: 20,
  },
  off: { opacity: 0.4 },
  addText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  totals: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
})
