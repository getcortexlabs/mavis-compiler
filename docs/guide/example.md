---
title: 'The example app'
description: 'Explore the Expenses list, detail and editor screens in Vue, NativeScript-Vue, React and Dart and the native projects generated from them.'
---

# The example app

Expenses has a filterable list, an entry form and two totals on glass. Turn on the open-expenses filter, open **Groceries**, choose **Mark as paid** and go back. The filter stays on, Groceries leaves the list, and the outstanding total falls from 131.40 to 49.00. Compare the code for all three languages on the [homepage](/#stage-title) or browse the [native projects and sources](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses).

From the detail screen, **Edit amount** opens a second destination with its own draft. Save returns the edited amount to the list and detail, while Cancel or Back discards the draft. [How the app declares its screens](/guide/screens#choosing-between-screen-components)

```sh
open examples/expenses/ios/Expenses.swiftpm
```

Xcode opens the package as an app. It needs iOS 17, and shows Liquid Glass from iOS 26.

## Expenses in NativeScript-Vue {#nativescript}

The [NativeScript-Vue version](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses/nativescript) has its own `package.json`, `src/app.ts` and `src/app.css`. From the repository root, install the example's dependencies and generate both projects in separate directories.

```sh
npm ci --ignore-scripts --prefix examples/expenses/nativescript
npx @rafaelaugusto/mavis-compiler@0.9.0 build examples/expenses/nativescript/src/app.ts --app Expenses --target swiftui --out out/ios
npx @rafaelaugusto/mavis-compiler@0.9.0 build examples/expenses/nativescript/src/app.ts --app Expenses --target compose --out out/android
```

To try a separate stack for each tab, deep links and resuming a destination after sign-in, see the [Routes example](/guide/nativescript#vue-router-ns).

## Compose Desktop

![Expenses rendered by Compose Desktop](/expenses-compose.png)

The [Compose guide](/guide/compose) includes the Android SDK requirements and Gradle commands.

## What it uses

| In the source                                                           | Where it is covered                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A `Screen` with a `Toolbar` whose items change while the form is open   | [Screens and bars](/guide/screens)                                                     |
| A typed path with separate detail and editor screen components          | [Navigation](/guide/screens#choosing-between-screen-components)                        |
| A `Scroll` under a `Glass`                                              | [Liquid Glass](/guide/glass)                                                           |
| `reduce` for the totals, `filter` for what is shown                     | [Variables and arrays](/guide/variables-and-arrays)                                    |
| `Number()`, `trim()` and `toFixed()` for what is typed and what is read | [Strings and numbers](/guide/strings-and-numbers)                                      |
| An `Expense` shared between components using typed props                | [Objects and functions](/guide/objects-and-functions), [Components](/guide/components) |
| Scoped styles for the cards, the colors and the spacing                 | [Layout and style](/guide/layout-and-style)                                            |

## The screen

The list screen in Vue. The [home page](/#stage-title) compares it part by part with the React and Dart versions and with what Mavis Compiler writes from them. The whole files are in the repository: [Expenses.tsx](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/react/Expenses.tsx), [expenses.dart](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/dart/expenses.dart), the SwiftUI [Views/Expenses.swift](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/ios/Expenses.swiftpm/Sources/Views/Expenses.swift) and the Compose [ui/Expenses.kt](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/expenses/android/Expenses/src/main/kotlin/com/example/expenses/ui/Expenses.kt).

<<< ../../examples/expenses/src/Expenses.vue [Expenses.vue]

## One expense

A row, as it is written and as it is generated for each target.

::: code-group

<<< ../../examples/expenses/src/ExpenseRow.vue [ExpenseRow.vue]

<<< ../../examples/expenses/react/ExpenseRow.tsx [ExpenseRow.tsx]

<<< ../../examples/expenses/ios/Expenses.swiftpm/Sources/Views/ExpenseRow.swift [ExpenseRow.swift]

<<< ../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/ui/ExpenseRow.kt [ExpenseRow.kt]

:::

## What an expense is

::: code-group

<<< ../../examples/expenses/src/models.ts [models.ts]

<<< ../../examples/expenses/ios/Expenses.swiftpm/Sources/Models/Expense.swift [Expense.swift]

<<< ../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/model/Expense.kt [Expense.kt]

:::

## The app around them

::: code-group

<<< ../../examples/expenses/ios/Expenses.swiftpm/Sources/App/ExpensesApp.swift [ExpensesApp.swift]

<<< ../../examples/expenses/ios/Expenses.swiftpm/Package.swift [Package.swift]

<<< ../../examples/expenses/android/Expenses/src/main/kotlin/com/example/expenses/MainActivity.kt [MainActivity.kt]

<<< ../../examples/expenses/desktop/Expenses/src/main/kotlin/com/example/expenses/Main.kt [Main.kt]

:::

[Where each generated file goes](/guide/project-layout)

## Building it again

From `examples/expenses` in a built checkout, these commands regenerate the four checked-in native projects from the Vue source. The other entry points are `react/Expenses.tsx`, `dart/expenses.dart` and `nativescript/src/app.ts`.

```sh
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --out ios
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --platform desktop --out macos
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --out android
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --app Expenses --target compose --platform desktop --out desktop
```

The compiler tests compare the Vue output against those files. All four versions run the same desktop interaction test, including adding, paying, filtering and removing an expense.
