import { memo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Expense } from './models'
import { colors, shared, spacing } from './theme'

interface Props {
  expense: Expense
  onOpen: () => void
  onToggle: () => void
  onRemove: () => void
}

export const ExpenseRow = memo(function ExpenseRow({ expense, onOpen, onToggle, onRemove }: Props) {
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        onPress={onOpen}
        style={({ pressed }) => [styles.heading, pressed && styles.pressed]}
      >
        <View style={[styles.mark, expense.isPaid && styles.marked]} />
        <Text numberOfLines={1} style={[shared.title, styles.title]}>
          {expense.title}
        </Text>
        <Text style={shared.title}>{expense.amount.toFixed(2)}</Text>
      </Pressable>
      <View style={styles.actions}>
        <Text style={[shared.caption, styles.title]}>
          {expense.isPaid ? 'Paid' : 'Still to pay'}
        </Text>
        <Pressable hitSlop={8} onPress={onToggle}>
          <Text style={styles.action}>{expense.isPaid ? 'Undo' : 'Pay'}</Text>
        </Pressable>
        <Pressable hitSlop={8} onPress={onRemove}>
          <Text style={[styles.action, styles.remove]}>Remove</Text>
        </Pressable>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  mark: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.line },
  marked: { backgroundColor: colors.paid, borderColor: colors.paid },
  title: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  action: { fontSize: 15, color: colors.accent },
  remove: { color: colors.danger },
})
