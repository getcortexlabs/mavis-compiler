import vue from '../../../../examples/expenses/src/Expenses.vue?raw'
import react from '../../../../examples/expenses/react/Expenses.tsx?raw'
import dart from '../../../../examples/expenses/dart/expenses.dart?raw'
import vueSwift from '../../../../examples/expenses/ios/Expenses.swiftpm/Sources/Views/Expenses.swift?raw'
import vueKotlin from '../../../../examples/expenses/android/Expenses/src/main/kotlin/com/example/expenses/ui/Expenses.kt?raw'
import reactOutput from './generated/react.json'
import dartOutput from './generated/dart.json'
import { lines, through, nativeExcerpts, type Part } from './excerpt-lines'

export type { Part }
export const languages = { vue: 'Vue', react: 'React', dart: 'Dart' } as const
export const targets = { swift: 'SwiftUI', kotlin: 'Compose' } as const
export type Language = keyof typeof languages
export type Target = keyof typeof targets
export const filenames = {
  vue: 'Expenses.vue',
  react: 'Expenses.tsx',
  dart: 'expenses.dart',
  swift: 'Expenses.swift',
  kotlin: 'Expenses.kt',
}
export const source: Record<Language, Record<Part, string>> = {
  vue: {
    bar: through(vue, '<Toolbar title="Expenses"', '</Toolbar>'),
    list: lines(vue, '<ExpenseRow', 8),
    filter: [lines(vue, 'const shown = computed', 1), lines(vue, '<Toggle col="1"', 1)].join(
      '\n\n',
    ),
    form: lines(vue, '<Glass v-if="isAdding"', 7),
    totals: [
      lines(vue, 'const total = computed', 1),
      lines(vue, '<Text col="0" class="figure"', 2),
    ].join('\n\n'),
  },
  react: {
    bar: through(react, '<Toolbar title="Expenses"', '</Toolbar>'),
    list: lines(react, '{shown.map', 10),
    filter: [lines(react, 'const shown = useMemo', 4), lines(react, '<Toggle col={1}', 1)].join(
      '\n\n',
    ),
    form: lines(react, '<Input', 12),
    totals: [
      lines(react, 'const total = expenses.reduce', 1),
      lines(react, '<Text col={0} className="figure"', 6),
    ].join('\n\n'),
  },
  dart: {
    bar: through(dart, 'Toolbar(', '),'),
    list: lines(dart, 'for (final expense in shown)', 8),
    filter: [lines(dart, 'List<Expense> get shown', 2), lines(dart, 'Toggle(', 5)].join('\n\n'),
    form: lines(dart, 'Input(', 12),
    totals: [
      lines(dart, 'double get total', 2),
      lines(dart, "'${fixed(total, 2)} in all'", 10, 1),
    ].join('\n\n'),
  },
}

export const written = {
  vue: nativeExcerpts(vueSwift, vueKotlin),
  react: reactOutput,
  dart: dartOutput,
}
