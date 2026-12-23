/** The types of React Native, React Navigation and the safe area that the tests read, as short as they go. */
export const REACT_NATIVE_TYPES: Record<string, string> = {
  'node_modules/react-native/package.json': '{ "name": "react-native", "types": "index.d.ts" }',
  'node_modules/react-native/index.d.ts': `import type { ReactElement, ReactNode } from 'react'

type Style<T> = T | false | null | undefined | '' | readonly Style<T>[]
interface Press { pressed: boolean }
interface Any { [name: string]: unknown }
export interface ViewStyle extends Any {}
export interface TextStyle extends Any {}
export type StyleProp<T> = Style<T>
interface ViewProps {
  style?: Style<Any>
  children?: ReactNode
  testID?: string
  accessible?: boolean
  accessibilityLabel?: string
  accessibilityHint?: string
  accessibilityRole?: string
}
interface TextProps extends ViewProps {
  numberOfLines?: number
  ellipsizeMode?: 'head' | 'middle' | 'tail' | 'clip'
  onPress?: () => void
}
interface PressableProps extends Omit<ViewProps, 'style' | 'children'> {
  style?: Style<Any> | ((state: Press) => Style<Any>)
  children?: ReactNode | ((state: Press) => ReactNode)
  disabled?: boolean
  hitSlop?: number
  activeOpacity?: number
  onPress?: () => void
  onLongPress?: () => void
}
interface TextInputProps extends ViewProps {
  value?: string
  onChangeText?: (text: string) => void
  onSubmitEditing?: () => void
  onFocus?: () => void
  onBlur?: () => void
  placeholder?: string
  placeholderTextColor?: string
  secureTextEntry?: boolean
  multiline?: boolean
  numberOfLines?: number
  maxLength?: number
  keyboardType?: string
  returnKeyType?: string
  autoCapitalize?: string
  autoCorrect?: boolean
}
interface ScrollViewProps extends ViewProps {
  contentContainerStyle?: Style<Any>
  horizontal?: boolean
  showsVerticalScrollIndicator?: boolean
  showsHorizontalScrollIndicator?: boolean
  keyboardShouldPersistTaps?: string
}
interface FlatListProps<T> extends ScrollViewProps {
  data: readonly T[]
  renderItem: (row: { item: T; index: number }) => ReactElement | null
  keyExtractor?: (item: T, index: number) => string
  ListEmptyComponent?: ReactElement
  ListHeaderComponent?: ReactElement
  onEndReached?: () => void
  onEndReachedThreshold?: number
}
export type ImageSourcePropType = number | { uri: string }
export declare function View(props: ViewProps): ReactElement
export declare function SafeAreaView(props: ViewProps): ReactElement
export declare function KeyboardAvoidingView(props: ViewProps & { behavior?: string }): ReactElement
interface ModalProps {
  children?: ReactNode
  visible?: boolean
  transparent?: boolean
  animationType?: 'none' | 'slide' | 'fade'
  presentationStyle?: 'fullScreen' | 'pageSheet' | 'formSheet' | 'overFullScreen'
  statusBarTranslucent?: boolean
  onRequestClose?: () => void
  onShow?: () => void
  onDismiss?: () => void
}
export declare function Modal(props: ModalProps): ReactElement
export declare function RefreshControl(props: { refreshing: boolean; onRefresh?: () => void }): ReactElement
export declare function Text(props: TextProps): ReactElement
export declare function Pressable(props: PressableProps): ReactElement
export declare function TouchableOpacity(props: PressableProps): ReactElement
export declare function Button(props: { title: string; onPress?: () => void; color?: string; disabled?: boolean }): ReactElement
export declare function TextInput(props: TextInputProps): ReactElement
export declare function ScrollView(props: ScrollViewProps): ReactElement
export declare function FlatList<T>(props: FlatListProps<T>): ReactElement
export declare function Switch(props: ViewProps & { value?: boolean; onValueChange?: (on: boolean) => void; disabled?: boolean }): ReactElement
export declare function ActivityIndicator(props: ViewProps & { animating?: boolean; color?: string; size?: 'small' | 'large' | number }): ReactElement
export declare function StatusBar(props: { barStyle?: string }): ReactElement
export declare function Image(props: ViewProps & { source: ImageSourcePropType; resizeMode?: string; alt?: string }): ReactElement
export declare const StyleSheet: { create<T extends Record<string, Any>>(styles: T): T; hairlineWidth: number; absoluteFill: Any; absoluteFillObject: Any }
export declare const Platform: { OS: 'ios' | 'android' | 'web'; Version: number | string; select<T>(choices: { ios?: T; android?: T; native?: T; default?: T }): T }
export declare const AppRegistry: { registerComponent(name: string, component: () => unknown): void }
declare global { function require(path: string): number }
`,
  'node_modules/react-native-safe-area-context/package.json':
    '{ "name": "react-native-safe-area-context", "types": "index.d.ts" }',
  'node_modules/react-native-safe-area-context/index.d.ts': `import type { ReactElement, ReactNode } from 'react'
export declare function SafeAreaProvider(props: { children?: ReactNode }): ReactElement
export declare function SafeAreaView(props: { children?: ReactNode; style?: unknown; edges?: string[] }): ReactElement
`,
  'node_modules/@react-navigation/native/package.json':
    '{ "name": "@react-navigation/native", "types": "index.d.ts" }',
  'node_modules/@react-navigation/native/index.d.ts': `import type { ReactElement, ReactNode } from 'react'
export type ParamListBase = Record<string, object | undefined>
export interface RouteProp<List extends object, Name extends keyof List> { name: Name; params: List[Name] }
export interface NavigationProp<List extends object> {
  navigate<Name extends keyof List>(...to: undefined extends List[Name] ? [Name] | [Name, List[Name]] : [Name, List[Name]]): void
  goBack(): void
  popToTop(): void
}
export declare function NavigationContainer(props: { children?: ReactNode }): ReactElement
export declare function useNavigation<T = NavigationProp<ParamListBase>>(): T
export declare function useRoute<T>(): T
`,
  'node_modules/@react-navigation/native-stack/package.json':
    '{ "name": "@react-navigation/native-stack", "types": "index.d.ts" }',
  'node_modules/@react-navigation/native-stack/index.d.ts': `import type { ComponentType, ReactElement, ReactNode } from 'react'
import type { NavigationProp, RouteProp } from '@react-navigation/native'
export interface NativeStackNavigationProp<List extends object> extends NavigationProp<List> {}
export interface NativeStackScreenProps<List extends object, Name extends keyof List> {
  navigation: NativeStackNavigationProp<List>
  route: RouteProp<List, Name>
}
interface Options {
  title?: string
  headerShown?: boolean
  headerLargeTitle?: boolean
  headerBackVisible?: boolean
  headerTintColor?: string
}
export declare function createNativeStackNavigator<List extends object>(): {
  Navigator(props: { children?: ReactNode; initialRouteName?: keyof List; screenOptions?: Options }): ReactElement
  Screen<Name extends keyof List>(props: { name: Name; component: ComponentType<any>; options?: Options }): ReactElement
}
`,
  'node_modules/@react-navigation/bottom-tabs/package.json':
    '{ "name": "@react-navigation/bottom-tabs", "types": "index.d.ts" }',
  'node_modules/@react-navigation/bottom-tabs/index.d.ts': `import type { ComponentType, ReactElement, ReactNode } from 'react'
import type { NavigationProp } from '@react-navigation/native'
interface Drawn { focused: boolean; color: string; size: number }
interface Options {
  title?: string
  headerShown?: boolean
  tabBarLabel?: string
  tabBarShowLabel?: boolean
  tabBarIcon?: (drawn: Drawn) => ReactNode
  tabBarBadge?: number | string
  tabBarActiveTintColor?: string
  tabBarInactiveTintColor?: string
  tabBarStyle?: { [name: string]: unknown }
  tabBarButton?: () => ReactNode
  lazy?: boolean
}
type Given = Options | ((screen: { route: { name: string } }) => Options)
export interface BottomTabNavigationProp<List extends object> extends NavigationProp<List> {
  jumpTo<Name extends keyof List>(name: Name): void
}
export declare function createBottomTabNavigator<List extends object = Record<string, undefined>>(): {
  Navigator(props: { children?: ReactNode; initialRouteName?: string; screenOptions?: Given; tabBar?: () => ReactNode }): ReactElement
  Screen(props: { name: string; component: ComponentType<any>; options?: Given }): ReactElement
}
`,
}
