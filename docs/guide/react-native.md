# Compiling a React Native app

> React Native apps require the [0.10.0-rc.2 release candidate](/guide/status#rc). This is initial support: see [what is missing](#what-is-not-supported-yet) before you migrate an app. The stable version is 0.9.0.

Mavis Compiler compiles an app written with [React Native](https://reactnative.dev) into SwiftUI for iOS and macOS and Compose for Android and desktop, without rewriting it. The generated app uses the platform UI directly and has no JavaScript runtime.

A `.tsx` file whose nearest `package.json` lists `react-native` in its `dependencies` is read as part of a React Native app, unless the project also depends on `@getcortexlabs/mavis-compiler-react`. Start from the file that registers the app:

```js [index.js]
import { AppRegistry } from 'react-native'
import { App } from './src/App'

AppRegistry.registerComponent('Expenses', () => App)
```

```sh
npx @getcortexlabs/mavis-compiler@0.10.0-rc.2 build index.js --target swiftui --app Expenses --out ios-native
npx @getcortexlabs/mavis-compiler@0.10.0-rc.2 build index.js --target compose --app Expenses --out android-native
```

`registerRootComponent(App)` of Expo works too, and so does giving the compiler `App.tsx`. Install the app's dependencies first, since the compiler checks the source against the types of React Native. Use an output folder other than the `ios` and `android` of the project.

## A component

<<< ../../examples/expenses/react-native/src/ExpenseRow.tsx [ExpenseRow.tsx]

A component is exported by name or as the default, on its own or inside `memo`. A component in `Card/index.tsx` is called `Card`. State, memos, effects and custom hooks follow the [React guide](/guide/react), and `useCallback` is read as the function it is given.

## Files {#files}

A file may declare several components, the functions and the hooks they call, the types they share and constants that are worked out before the app runs:

```tsx [Orders.tsx]
type Order = { id: string; title: string; total: number }

const formatTotal = (value: number) => `$${value.toFixed(2)}`

function Row({ order }: { order: Order }) {
  return (
    <Text>
      {order.title} {formatTotal(order.total)}
    </Text>
  )
}

export function Orders() {
  const [orders] = useState<Order[]>([])
  return (
    <FlatList
      data={orders}
      keyExtractor={(order) => order.id}
      renderItem={({ item }) => <Row order={item} />}
    />
  )
}
```

Each component becomes a view of its own. Two of the same name in different files are told apart by their files, as `OrdersRow` and `TasksRow`, and so are their types. A component named as a type of the target, as `Button` is in SwiftUI, is `ButtonView` there.

A component is imported from the file that declares it or through an `index.ts` that exports it again. A hook is a function or a constant, as `function useOrders() {}` or `const useOrders = () => {}`. A file given to the compiler directly is known by its default export, by the only component it exports or by the one named as the file.

## Elements

| React Native                                              | What is read                                                                                                                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `View`, `SafeAreaView`, `KeyboardAvoidingView`            | A flexbox. The generated app keeps its content inside the safe area and above the keyboard by itself                                                                                                      |
| `Text`                                                    | `numberOfLines`, `onPress`, `allowFontScaling`, and a `Text` with no props of its own inside another                                                                                                      |
| `Pressable`, `TouchableOpacity` and the other touchables  | `onPress`, `disabled`, and `style` or children given as a function of `pressed`. The native button shows the press, so what `pressed` changes is left out                                                 |
| `Button`                                                  | `title`, `onPress`, `color`, `disabled`                                                                                                                                                                   |
| `TextInput`                                               | `value` with `onChangeText`, `placeholder`, `placeholderTextColor`, `secureTextEntry`, `keyboardType`, `returnKeyType`, `multiline`, `numberOfLines`, `maxLength`, `onSubmitEditing`, `onFocus`, `onBlur` |
| `Switch`                                                  | `value` with `onValueChange`, `disabled`                                                                                                                                                                  |
| `ScrollView`                                              | `contentContainerStyle`, `horizontal` and the scroll indicators                                                                                                                                           |
| `FlatList`                                                | `data`, `renderItem`, `keyExtractor`, `contentContainerStyle` with padding and `gap`, `ListEmptyComponent`, `onEndReached`. It becomes a `LazyVStack` or a `LazyColumn`                                   |
| `Image`                                                   | `source` as `require('./photo.png')`, an imported picture or `{ uri }`, and `resizeMode` as `cover` or `contain`                                                                                          |
| `ActivityIndicator`                                       | `animating`                                                                                                                                                                                               |
| `StatusBar`, `SafeAreaProvider`, `GestureHandlerRootView` | Nothing is drawn for them, and what the last two hold is shown                                                                                                                                            |

`testID`, `accessibilityLabel`, `accessibilityHint` and `accessibilityRole` go to VoiceOver and TalkBack. A `FlatList` needs a `keyExtractor` that gives a field of the item, or items with a `key` or an `id`.

Props that only tune React Native, such as `hitSlop`, `activeOpacity`, `initialNumToRender`, `keyboardShouldPersistTaps`, the colors of a `Switch` and the size of an `ActivityIndicator`, are accepted and have no effect, as are the styles `flexShrink`, `borderCurve`, `includeFontPadding` and `textAlignVertical`. Any other prop or style is refused with its file and line.

## Styles

`style` takes an object, a style of `StyleSheet.create`, or an array of them, each there always or while a condition holds:

```tsx
<View style={[styles.card, isPaid && styles.paid, { marginTop: spacing.sm }]} />
```

Values may come from constants of the same file or of another, with arithmetic, spreads and `StyleSheet.hairlineWidth`, as a theme has them. Colors, opacity, the font, corners, borders, shadows, padding and margins can change with a condition.

The layout is the one of React Native: a column by default, children that stretch across it, `flexDirection`, `justifyContent`, `alignItems`, `alignSelf`, `gap` and `flex: 1`. A more specific side wins over a general one, as `paddingTop` over `paddingVertical` over `padding`.

## Screens

The native stack of React Navigation is read as in the [React guide](/guide/react), and here each screen gets its bar from its options:

```tsx
<Stack.Navigator screenOptions={{ headerLargeTitle: true }}>
  <Stack.Screen name="Expenses" component={Expenses} />
  <Stack.Screen name="ExpenseDetail" component={ExpenseDetail} options={{ title: 'Details' }} />
</Stack.Navigator>
```

`title`, `headerTitle` as text, `headerShown`, `headerLargeTitle` and `headerBackVisible` are read, with values written in place. A param is text that is not empty, a number, or `true` or `false`, and a screen reads it from `route.params` or `useRoute()`, taken apart or not.

## What looks different

- A `Pressable` takes at least 44 points each way, the least that is easy to touch. One that was smaller moves what is next to it.
- `Button`, `Switch` and `ActivityIndicator` are the ones of the platform.
- The background of a view at the edge of the screen goes under the system bars on iOS.

## What is not supported yet

- `position: 'absolute'`, `flexWrap`, `flex` other than 1, reversed directions, `aspectRatio`, and lengths in percentages other than `100%` and `maxWidth`.
- Components that take `children`, a `style` or an optional callback, and components given a ref with `forwardRef`.
- `Animated`, `Modal`, `SectionList`, `RefreshControl`, `ImageBackground`, `Alert`, `Linking`, `Platform`, `Dimensions`, `useWindowDimensions`, `useColorScheme` and refs to elements.
- Tabs and drawers of React Navigation, options given as a function, and `navigation.setOptions`.
- Libraries with native code, such as vector icons, SVG, Reanimated and AsyncStorage. [Native code](/guide/native-code) and [storage](/guide/storage) cover part of what they do.

Each of these is refused with its file and line, and a build with errors writes nothing. So most published apps need changes before they compile whole: start from a screen, and see what the compiler says of it.
