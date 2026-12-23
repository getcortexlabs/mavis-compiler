import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { ExpenseDetail } from './ExpenseDetail'
import { Expenses } from './Expenses'
import type { ExpensesStack } from './navigation'

const Stack = createNativeStackNavigator<ExpensesStack>()

export function App() {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="Expenses" component={Expenses} />
          <Stack.Screen
            name="ExpenseDetail"
            component={ExpenseDetail}
            options={{ title: 'Expense details' }}
          />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  )
}
