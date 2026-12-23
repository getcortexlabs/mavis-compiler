---
title: 'UI flows'
description: 'Scenarios of taps, typing and checks, written once as JSON and played on the app on an iOS simulator and an Android emulator.'
---

# UI flows

A flow is a scenario that a person goes through: what they tap and type, and what they then see. It is written once, as JSON, and `--flow` plays it on the app that `--run` opens, on an iOS simulator through XCUITest and on an Android device or emulator through adb. The same flow runs on an app written in Vue, React or Dart, and on both targets.

```json [flows/add-expense.json]
{
  "name": "Add an expense",
  "steps": [
    { "see": "Expenses" },
    { "tap": "Add" },
    { "type": "Coffee", "into": "What was it for?" },
    { "type": "4.5", "into": "How much?" },
    { "tap": "Save" },
    { "see": "Coffee" },
    { "see": "1085.90 in all" }
  ]
}
```

```sh
mavis-compiler build src/Expenses.vue --app Expenses --out ios --run \
  --flow flows/add-expense.json --flow flows/pay-from-details.json
mavis-compiler build src/Expenses.vue --app Expenses --out android --target compose --run \
  --flow flows/add-expense.json --flow flows/pay-from-details.json
```

Each flow starts on the app installed afresh, with nothing it stored. A view is found by what the screen shows: its text, the label it is read out by, as `Add` for a toolbar action of that kind, or the placeholder of a field. What the system shows over the app is found the same way, as `{ "tap": "Allow" }` for the alert that asks for a permission, and on iOS the banner of a notification by its title.

| Step                                    | What it does                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| `{ "tap": "Save" }`                     | Waits up to 10 seconds for a view that shows `Save`, and taps it                 |
| `{ "see": "Coffee" }`                   | Waits up to 10 seconds for a view that shows `Coffee`                            |
| `{ "absent": "Rent" }`                  | Waits up to 5 seconds for no view to show `Rent`                                 |
| `{ "type": "Coffee", "into": "Title" }` | Taps the field that shows `Title`, its placeholder or its text, and types        |
| `{ "back": true }`                      | Goes back: the back button of the navigation bar on iOS, the back key on Android |
| `{ "open": "shop://item/42" }`          | Opens a [link](/guide/links), as another app would, and lets the app open it     |
| `{ "wait": 2 }`                         | Waits for that many seconds, up to 60                                            |

The command says how each flow went, and stops with a failure when one did not pass. A failure names the flow, the step and the line it is written on:

```
flows/add-expense.json:9: error: Add an expense, step 6, see "Coffee": Nothing on the screen shows "Coffee"
```

A mistake in a flow is said where it is written before anything is built.

## How it plays

On iOS, Mavis Compiler writes a small Xcode project into `<out>/.build/driver`, whose UI test drives any installed app by its bundle identifier. `xcodebuild test-without-building` runs it once for each flow, and gives it the app and the steps through `TEST_RUNNER_MAVIS_APP` and `TEST_RUNNER_MAVIS_FLOW`. With an `ios.storekit` in `mavis.json`, it opens a StoreKit test session for the app, which [sells the products of that file](/guide/purchases#testing-on-a-simulator). A link that opens the app asks first, as iOS does, and the driver confirms.

On Android, each flow clears the app's data and opens it, reads the screen with `uiautomator dump`, taps with `input tap`, types with `input text` and goes back with the back key. Text is typed as the keyboard of the device would, in ASCII.

## In CI

The UI flows workflow plays the flows of the Expenses example every night, and when it is started by hand, for Vue, React, Dart, NativeScript-Vue and React Native, on an Android emulator and on an iOS simulator.
