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

## Props {#props}

A component takes its props apart in its parameter, with the type of each:

```tsx
type CardProps = {
  title: string
  subtitle?: string
  size?: number
  icon?: ReactNode
  children: ReactNode
  onPress?: () => void
  style?: StyleProp<ViewStyle>
}

function Card({
  title,
  subtitle = 'No details',
  size = 32,
  icon,
  children,
  onPress,
  style,
}: CardProps) {
  return (
    <View style={[styles.card, style]}>
      {icon && <View style={[styles.icon, { width: size, height: size }]}>{icon}</View>}
      <Pressable onPress={() => onPress?.()}>
        <Text style={styles.title}>{title}</Text>
      </Pressable>
      <Text>{subtitle}</Text>
      {children}
    </View>
  )
}
```

```tsx
<Card title="Tea" icon={<Ionicons name="cafe" size={20} />} style={{ marginTop: 16 }}>
  <Text>Green</Text>
</Card>
```

- `children` and any other prop of type `ReactNode` or `ReactElement` take views, which are shown where the component writes the prop. `{icon ?? <Placeholder />}` shows another view when the prop is not given, and `{icon && <View>{icon}</View>}` shows what is around it only when it is.
- A prop with a default value, as `size = 32`, need not be given.
- A callback may be optional. The component calls it with `onPress?.()` or hands it on, as `<Pressable onPress={onPress}>`.
- `style`, or a prop named as `containerStyle` is, of type `StyleProp<ViewStyle>` goes to the view that the component returns, as `style={[styles.card, style]}`. What it is given moves the component and sizes it: margins, `width`, `height`, `minWidth`, `minHeight`, `flex`, `alignSelf`, `position` with its sides and `zIndex`, and `opacity`.

A component is laid out for the kind of place it is shown in. One that is given a `width` in one place and left to fill its row in another is refused: write it for one of the two.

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

### Modal {#modal}

A `Modal` is shown over the whole screen while `visible` holds, over the tabs and the bars of the app too, and takes no room where it is written. With no `visible` it is open for as long as it is written, as one that a condition shows.

```tsx
<Modal visible={asking} transparent animationType="fade" onRequestClose={() => setAsking(false)}>
  <View style={styles.backdrop}>
    <View style={styles.dialog}>
      <Text>Remove this expense?</Text>
      <Pressable onPress={remove}>
        <Text>Remove</Text>
      </Pressable>
    </View>
  </View>
</Modal>
```

- `transparent` lets what is under the Modal show where it draws nothing. Without it the Modal is drawn on white.
- `animationType` is `none`, `slide` or `fade`. It is written out, as `transparent` is.
- `onRequestClose` runs when Back is pressed on Android. Nothing closes a Modal but the app: set `visible` to false.
- Its children are laid as a column that fills the screen, and one with `position: 'absolute'` is laid over it.
- A Modal may be the root of a component, and may be written beside the `View` that a component returns, in a fragment.

It becomes a `fullScreenCover` in SwiftUI and a `Dialog` as large as the screen in Compose, and both make room for the keyboard. `statusBarTranslucent`, `hardwareAccelerated` and `supportedOrientations` are accepted and have no effect. A `presentationStyle` other than `fullScreen` and `overFullScreen`, `onShow` and `onDismiss` are refused.

## Styles

`style` takes an object, a style of `StyleSheet.create`, or an array of them, each there always or while a condition holds:

```tsx
<View style={[styles.card, isPaid && styles.paid, { marginTop: spacing.sm }]} />
```

Values may come from constants of the same file or of another, with arithmetic, spreads and `StyleSheet.hairlineWidth`, as a theme has them. Colors, opacity, the font, corners, borders, shadows, padding and margins can change with a condition.

The layout is the one of React Native: a column by default, children that stretch across it, `flexDirection`, `justifyContent`, `alignItems`, `alignSelf`, `gap` and `flex: 1`. A more specific side wins over a general one, as `paddingTop` over `paddingVertical` over `padding`.

### A view over another {#position}

`position: 'absolute'` lays a view over the `View` that holds it, out of the flow of what that holds:

```tsx
<View style={styles.avatar}>
  <Image source={photo} style={styles.photo} />
  <View style={styles.badge}>
    <Text style={styles.count}>{unread}</Text>
  </View>
</View>
```

```tsx
const styles = StyleSheet.create({
  avatar: { width: 56, height: 56 },
  photo: { width: 56, height: 56, borderRadius: 28 },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10 },
})
```

`top`, `right`, `bottom`, `left`, `start`, `end` and `inset` say how far the view stands from each side, in points or as a percentage of the box, and its margins move it further. Between two opposite sides it is as large as they leave. With no side along an axis it stands where the first view of the box would, inside its padding.

The views laid over a box are drawn in the order they are written, or in the order of `zIndex` where they have one. One that is written before everything else in the box, or has a negative `zIndex`, is drawn behind what the box holds. `overflow: 'hidden'` cuts what goes past the edges of the box. `StyleSheet.absoluteFill` and `absoluteFillObject` are read as written, in a spread too.

A component whose root is laid over a box stands over the box that shows it. The sides are the same whatever holds: one that changes with a condition is refused.

## Animated {#animated}

An `Animated.Value` is a number of its component that the generated app moves frame by frame, with the timing, the easings and the springs of React Native. `Animated.View`, `Animated.Text`, `Animated.Image`, `Animated.ScrollView` and `Animated.FlatList` are the elements they wrap, and their style says what the number moves:

```tsx
function Toast({ shown }: { shown: boolean }) {
  const fade = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.timing(fade, { toValue: shown ? 1 : 0, duration: 200, useNativeDriver: true }).start()
  }, [shown, fade])

  const rise = fade.interpolate({ inputRange: [0, 1], outputRange: [16, 0] })
  return (
    <Animated.View style={[styles.toast, { opacity: fade, transform: [{ translateY: rise }] }]}>
      <Text>Saved</Text>
    </Animated.View>
  )
}
```

A value is kept as `useRef(new Animated.Value(0)).current`, as `useRef(new Animated.Value(0))` that is read with `.current`, as the first of `useState(new Animated.Value(0))`, as `useMemo(() => new Animated.Value(0), [])` or as `useAnimatedValue(0)`. It starts at a number that is known as the app is compiled, and a custom hook may keep it and return it.

| Animated                                   | What is read                                                                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Animated.timing`                          | `toValue`, `duration`, `delay` and `easing`                                                                                                                 |
| `Animated.spring`                          | `toValue`, `tension` and `friction`, `bounciness` and `speed`, or `stiffness`, `damping` and `mass`, with `velocity`, `overshootClamping` and `delay`       |
| `Easing`                                   | `linear`, `ease`, `quad`, `cubic`, `poly`, `sin`, `circle`, `exp`, `elastic`, `back`, `bounce` and `bezier`, on their own or inside `in`, `out` and `inOut` |
| `sequence`, `parallel`, `stagger`, `delay` | The animations they take are written out in an array                                                                                                        |
| `Animated.loop`                            | `iterations` and `resetBeforeIteration`                                                                                                                     |
| `start`, `stop`, `reset`                   | `start` takes a function that runs when the animation ends, and `finished` tells it whether the animation got to its end                                    |
| `setValue`, `stopAnimation`                | And `resetAnimation`, which puts the number back where it started                                                                                           |
| `interpolate`                              | `inputRange` and an `outputRange` of numbers or of angles, as `'45deg'` and `'1rad'`, with `extrapolate`, `extrapolateLeft` and `extrapolateRight`          |
| `add`, `subtract`, `multiply`, `divide`    | And `modulo`, worked out where a style reads them                                                                                                           |

An animation is written where it is started, or named by a `const` and started later. An effect that starts one may return a function that stops it:

```tsx
useEffect(() => {
  const pulse = Animated.loop(
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.2, duration: 600, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]),
  )
  pulse.start()
  return () => pulse.stop()
}, [scale])
```

In a style, a number that is moved may be the `opacity`, a part of the `transform`, or a length such as `width` and `height`. A `transform` takes `translateX`, `translateY`, `rotate`, `scale`, `scaleX` and `scaleY`, with or without `Animated`. The view is scaled, then turned about its middle, then moved, which is what `[{ translateY }, { rotate }, { scale }]` says: a move written after a turn, and a turn written after `scaleX` or `scaleY`, are refused.

Opacity and `transform` are drawn without laying the view out again, whatever `useNativeDriver` says. A length lays the view out on every frame, as it does in React Native.

What is not the same:

- An animation ends when its component leaves the screen, and what `start` was given does not run then.
- `stop()` of a composed animation stills every number that it moves, those it had not reached yet too.
- `useNativeDriver` and `isInteraction` are accepted and have no effect.

`Animated.event`, `Animated.ValueXY`, `Animated.decay`, `Animated.diffClamp`, `createAnimatedComponent`, listeners and offsets are refused. So are an `interpolate` that gives colors or percentages or takes an `easing`, a `toValue` that is another `Animated.Value`, `Easing.step0`, `Easing.step1` and an easing function of your own, the rest thresholds of a spring, `stopTogether: false`, and turns in depth such as `rotateX` and `skewX`. A list of values, a value given to another component as a prop, and a value read anywhere but in a style are refused too: keep each value in the component whose views it moves.

## Icons {#icons}

The icons of `react-native-vector-icons`, of the `@react-native-vector-icons/*` packages and of `@expo/vector-icons` are drawn as React Native draws them: each one is a character of the font of its set. The compiler reads the names and the font from the package that is installed, and the app carries only the fonts of the sets it uses.

```tsx
import Ionicons from 'react-native-vector-icons/Ionicons'
import { FontAwesome6 } from '@react-native-vector-icons/fontawesome6'

<Ionicons name={liked ? 'heart' : 'heart-outline'} size={24} color={liked ? colors.like : colors.muted} />
<FontAwesome6 name="house" iconStyle="solid" size={20} />
```

`name`, `size`, `color`, `style` and `allowFontScaling` are read, and so are the styles of FontAwesome, as `iconStyle="solid"` or as `solid` and `brand`. An icon is 12 points and black unless it is told otherwise, and keeps its size when the text of the system grows unless `allowFontScaling` is set. VoiceOver and TalkBack skip an icon with no `accessibilityLabel`.

A name that is written out is checked against the set, and one the set does not have is refused. A name that comes from a prop or from data is looked up as the app runs: among the names its type allows, as `'home' | 'cart'`, or, when its type is `string`, among every text of the app that names an icon of the set. So a name written nowhere in the app, as one a server sends, draws nothing.

## Drawings {#drawings}

An `Svg` of `react-native-svg` is drawn on a `Canvas` of SwiftUI or of Compose:

```tsx
import Svg, { Circle, Path } from 'react-native-svg'

function Check({ size, tint }: { size: number; tint: string }) {
  const line = { stroke: tint, strokeWidth: 2, strokeLinecap: 'round' as const, fill: 'none' }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} {...line} />
      <Path d="M7 12.5l3.5 3.5L17 9" {...line} />
    </Svg>
  )
}
```

| react-native-svg                                   | What is read                                                                                                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Svg`                                              | `width`, `height`, `style`, `opacity`, a `viewBox` written out or in a template, and `preserveAspectRatio` as `none`, `xMidYMid meet` or `xMidYMid slice` |
| `Path`, `Polygon`, `Polyline`                      | `d` and `points`, written out or worked out as the app runs                                                                                               |
| `Rect`, `Circle`, `Ellipse`, `Line`                | Their positions and sizes, as numbers or as percentages of the drawing                                                                                    |
| `G`                                                | `x`, `y`, `scale`, `rotation`, `origin`, `originX`, `originY` and `opacity`                                                                               |
| `Defs`, `LinearGradient`, `RadialGradient`, `Stop` | Gradients with an `id` that is written out, in fractions of the shape they fill or, with `gradientUnits="userSpaceOnUse"`, in the units of the drawing    |

Every shape takes `fill`, `stroke`, `strokeWidth`, `strokeLinecap`, `strokeLinejoin`, `strokeDasharray`, `fillRule`, `opacity`, `fillOpacity` and `strokeOpacity`. What a shape does not say, it takes from the `G` and the `Svg` that hold it. A color is one that is written out, `none`, `currentColor`, `url(#id)` for a gradient, or a text of the app that is read as it runs: in hexadecimal, as `rgb()` or `rgba()`, or by one of the names a style takes.

Shapes come from lists and conditions as views do, so a chart draws one bar for each value. A shape can be given the props of a constant object with `{...line}`, from the component or from the top of a file. An `Svg` with no `width` and no `height` fills the room it is given, and one with no `viewBox` is drawn in points.

A drawing takes no touches, so `onPress` is refused on it and on its shapes.

## Screens

The native stack of React Navigation is read as in the [React guide](/guide/react), and here each screen gets its bar from its options:

```tsx
<Stack.Navigator screenOptions={{ headerLargeTitle: true }}>
  <Stack.Screen name="Expenses" component={Expenses} />
  <Stack.Screen name="ExpenseDetail" component={ExpenseDetail} options={{ title: 'Details' }} />
</Stack.Navigator>
```

`title`, `headerTitle` as text, `headerShown`, `headerLargeTitle` and `headerBackVisible` are read, with values written in place. A param is text that is not empty, a number, or `true` or `false`, and a screen reads it from `route.params` or `useRoute()`, taken apart or not.

### Tabs {#tabs}

The tabs of `@react-navigation/bottom-tabs` are drawn as React Navigation draws them, with the bar under the screens:

```tsx
const Tab = createBottomTabNavigator<TabList>()

function Tabs() {
  const [unread] = useState(3)
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#2563EB',
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons
            name={route.name === 'Home' ? (focused ? 'home' : 'home-outline') : 'search'}
            color={color}
            size={size}
          />
        ),
      })}
    >
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} options={{ tabBarBadge: unread }} />
    </Tab.Navigator>
  )
}
```

`screenOptions` and the `options` of a screen are an object or a function of the route that returns one. They give `title`, `tabBarLabel`, `tabBarShowLabel`, `tabBarIcon`, `tabBarBadge`, `tabBarActiveTintColor`, `tabBarInactiveTintColor` and, in `tabBarStyle`, `backgroundColor`, `borderTopColor`, `borderTopWidth` and `height`. `tabBarIcon` is a function that returns the icon, and it may choose what to return by `route.name`, with `?:`, `if` or `switch`. A badge may come from the state of the component.

The screen of a tab is made when the tab is first opened, and it stays as it was left while another is open. `navigation.navigate('Search')` and `jumpTo('Search')` open a tab from any screen, where each tab has a name that no other screen has. The Navigator of tabs can be the root of the app or a screen of a stack, which then opens its other screens over the tabs.

The tabs draw no header yet, so `headerShown: false` is needed and each screen draws its own. A stack inside a tab, a `tabBar` of your own, params given to a tab and the other options are refused.

## Platform {#platform}

An app is compiled once for each platform, so what it asks of `Platform` is settled as it is compiled, and only what the platform shows is read:

```tsx
const styles = StyleSheet.create({
  title: {
    paddingTop: Platform.OS === 'ios' ? 20 : 16,
    ...Platform.select({ ios: { fontWeight: '600' }, android: { fontWeight: '700' } }),
  },
})
```

```tsx
<View style={styles.screen}>
  {Platform.OS === 'android' && <Text>Only on Android</Text>}
  {Platform.select({ ios: <Text>Made for iOS</Text>, default: <Text>Made for the others</Text> })}
</View>
```

`Platform.OS` is `'ios'` in the app for SwiftUI and `'android'` in the one for Compose. `Platform.select` chooses among `ios`, `android`, `native` and `default`, and what it is given may be values, styles or views. A condition on the platform leaves no trace in the generated code, in views, styles, functions and constants alike, so what is written for the other platform may use what is not supported yet. The other members of `Platform`, as `Version`, are refused.

## What looks different

- A `Pressable` takes at least 44 points each way, the least that is easy to touch. One that was smaller moves what is next to it.
- `Button`, `Switch` and `ActivityIndicator` are the ones of the platform.
- The background of a view at the edge of the screen goes under the system bars on iOS.
- A `Modal` covers the status bar on iOS. On Android it is drawn between the bars of the system, which stay as the app has them.
- A `Modal` that a condition removes goes at once, whatever its `animationType`. Give it `visible` for it to leave as it came.

## What is not supported yet

- `flexWrap`, `flex` other than 1, reversed directions, `aspectRatio`, lengths in percentages other than `100%`, `maxWidth` and the sides of a view laid over another, and `zIndex` or a side on a view that is in the flow.
- Components that take the props that are left over with `...rest`, `children` that is text or a function, a style for anything but their root, and components given a ref with `forwardRef`.
- `SectionList`, `RefreshControl`, `ImageBackground`, `Alert`, `Linking`, `Dimensions`, `useWindowDimensions`, `useColorScheme` and refs to elements.
- Drawers and top tabs of React Navigation, a stack inside a tab, the header of tabs, the options of a stack given as a function, and `navigation.setOptions`.
- Icons that take `onPress`, `Icon.Button`, and sets of your own made with `createIconSet`.
- In a drawing: `Text`, `Pattern`, `ClipPath`, `Mask`, `Image`, `Use`, `transform`, touches, shapes that a component returns for the `Svg` of another, and `.svg` files imported as components.
- `LayoutAnimation`, `PanResponder`, `onPressIn` and `onPressOut`, and the parts of `Animated` that [its section](#animated) lists.
- Libraries with native code, such as Reanimated and AsyncStorage. [Native code](/guide/native-code) and [storage](/guide/storage) cover part of what they do.

Each of these is refused with its file and line, and a build with errors writes nothing. So most published apps need changes before they compile whole: start from a screen, and see what the compiler says of it.
