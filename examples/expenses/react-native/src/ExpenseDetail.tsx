import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import type { ExpensesStack } from './navigation'
import { colors, shared, spacing } from './theme'

export function ExpenseDetail() {
  const navigation = useNavigation()
  const { params } = useRoute<RouteProp<ExpensesStack, 'ExpenseDetail'>>()

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={shared.title}>{params.title}</Text>
        <Text style={styles.amount}>{params.amount.toFixed(2)}</Text>
        <Text style={shared.caption}>{params.isPaid ? 'Paid' : 'Still to pay'}</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.7}
        onPress={() => navigation.goBack()}
        style={styles.back}
      >
        <Text style={styles.backText}>Back to the expenses</Text>
      </TouchableOpacity>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { gap: spacing.lg, padding: spacing.lg },
  card: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 16,
    gap: 6,
    padding: spacing.lg,
  },
  amount: { fontSize: 34, fontWeight: 'bold', letterSpacing: -0.5, color: colors.text },
  back: { alignSelf: 'center', padding: spacing.sm },
  backText: { fontSize: 16, color: colors.accent },
})
