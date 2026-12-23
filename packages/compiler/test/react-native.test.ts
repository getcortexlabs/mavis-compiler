import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { REACT_NATIVE_TYPES } from '../../../test/support/react-native.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A React Native app, whose packages are only their types. */
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-react-native-'))
  made.push(dir)
  const all = {
    'package.json': JSON.stringify({ name: 'app', dependencies: { 'react-native': '0.88.1' } }),
    ...REACT_NATIVE_TYPES,
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function build(dir: string, entry: string, target: Target): ReturnType<typeof compile> {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Sample', identifier: 'com.example.sample' },
  })
}

const file = (result: ReturnType<typeof build>, name: string) =>
  result.files.find(({ path }) => path.endsWith(`/${name}`))?.contents ?? ''

const messages = (result: ReturnType<typeof build>) =>
  result.diagnostics.map(({ message }) => message)

/** A component of one element, with the styles and the statements that it needs. */
const component = (view: string, { styles = '', body = '', before = '' } = {}) => ({
  'App.tsx': `import { useCallback, useState } from 'react'
import { ActivityIndicator, Button, FlatList, Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native'
${before}
export function App() {
  ${body}
  return (
    ${view}
  )
}

const styles = StyleSheet.create({ ${styles} })
`,
})

const swift = (files: Record<string, string>) => {
  const result = build(project(files), 'App.tsx', 'swiftui')
  expect(result.diagnostics).toEqual([])
  return file(result, 'App.swift')
}
const kotlin = (files: Record<string, string>) => {
  const result = build(project(files), 'App.tsx', 'compose')
  expect(result.diagnostics).toEqual([])
  return file(result, 'App.kt')
}
const refused = (files: Record<string, string>) =>
  messages(build(project(files), 'App.tsx', 'swiftui'))

function check(dir: string, result: ReturnType<typeof build>): string {
  const out = join(dir, 'swift')
  const paths = result.files.flatMap(({ path, contents }) => {
    if (!path.endsWith('.swift') || path.endsWith('Package.swift')) return []
    const written = join(out, path)
    mkdirSync(dirname(written), { recursive: true })
    writeFileSync(written, contents)
    return [written]
  })
  return typecheck(paths).stderr
}

describe('a React Native app', () => {
  const expenses = () => {
    const dir = project({})
    cpSync(join(root, 'examples/expenses/react-native'), dir, {
      recursive: true,
      filter: (path) => !path.includes('node_modules'),
    })
    return dir
  }

  it('starts from the component that index.js registers', () => {
    for (const target of ['swiftui', 'compose'] as const) {
      const result = build(expenses(), 'index.js', target)
      expect(result.diagnostics).toEqual([])
      const kind = target === 'swiftui' ? 'swift' : 'kt'
      for (const name of ['App', 'Expenses', 'ExpenseRow', 'ExpenseDetail'])
        expect(file(result, `${name}.${kind}`)).not.toBe('')
    }
  })

  it.runIf(hasSwift)('type-checks in Swift', { timeout: 60_000 }, () => {
    const dir = expenses()
    expect(check(dir, build(dir, 'index.js', 'swiftui'))).toBe('')
  })

  it('says what is missing when nothing is registered', () => {
    const dir = project({ 'index.js': `import './App'\n`, ...component('<View />') })
    expect(messages(build(dir, 'index.js', 'swiftui'))).toEqual([
      'Start the app with AppRegistry.registerComponent or registerRootComponent of a component imported from a .tsx file',
    ])
  })

  it('names a component by its folder when it is the index.tsx of it', () => {
    const dir = project({
      'App.tsx': `import { Card } from './components/Card'
export const App = () => <Card title="One" />
`,
      'components/Card/index.tsx': `import { Text } from 'react-native'
export function Card({ title }: { title: string }) {
  return <Text>{title}</Text>
}
`,
    })
    const result = build(dir, 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Card.swift')).toContain('struct Card: View')
    const alone = compile({ root: dir, files: ['components/Card/index.tsx'] })
    expect(alone.diagnostics).toEqual([])
  })

  it('refuses the props that hold styles and children', () => {
    const files = (props: string) => ({
      'App.tsx': `import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { Style } from './styles'
export function App({ given }: { given: Style }) {
  return <View />
}
`.replace('{ given }: { given: Style }', props),
      'styles.ts': `export interface Styles extends Array<string | Styles> {}
export type Style = string | null | Styles
export interface Card { style?: Style }
`,
    })
    expect(refused(files('{ given }: { given: Style }'))).toContain(
      'The type Style is not supported yet',
    )
    expect(refused(files('{ children }: { children: ReactNode }'))).toEqual([
      'A component that takes children is not supported yet: give it props and lay them out in it',
    ])
  })

  it('leaves a project written for Mavis Compiler as it was', () => {
    const dir = project({
      ...component('<View />'),
      'package.json': JSON.stringify({
        dependencies: { 'react-native': '0.88.1', '@getcortexlabs/mavis-compiler-react': '1' },
      }),
    })
    expect(build(dir, 'App.tsx', 'swiftui').diagnostics).not.toEqual([])
  })
})

describe('a file of several components', () => {
  const orders = {
    'App.tsx': `import React, { memo, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { Badge, Button } from './components'
import { colors } from './theme'

type Order = { id: string; title: string; total: number; paid: boolean }

interface RowProps {
  order: Order
  onOpen: (id: string) => void
}

const ORDERS: Order[] = [
  { id: '1', title: 'Coffee', total: 4.5, paid: true },
  { id: '2', title: 'Lunch', total: 18, paid: false },
]

const formatTotal = (value: number) => \`$\${value.toFixed(2)}\`
const state = (paid: boolean) => (paid ? colors.done : colors.open)

function countOpen(orders: Order[]): number {
  return orders.filter((order) => !order.paid).length
}

function useOpened() {
  const [opened, setOpened] = useState('')
  return { opened, setOpened }
}

const Row = memo(({ order, onOpen }: RowProps) => (
  <Pressable style={styles.row} onPress={() => onOpen(order.id)}>
    <Text>{order.title}</Text>
    <Text>{formatTotal(order.total)}</Text>
    <Badge label={state(order.paid)} />
  </Pressable>
))

function Header({ waiting }: { waiting: number }) {
  return (
    <View>
      <Text>{waiting} open</Text>
    </View>
  )
}

const Empty: React.FC = () => <Text>No orders</Text>

export default function App() {
  const [orders, setOrders] = useState<Order[]>(ORDERS)
  const { opened, setOpened } = useOpened()
  return (
    <View style={styles.page}>
      <Header waiting={countOpen(orders)} />
      <FlatList
        data={orders}
        keyExtractor={(order) => order.id}
        renderItem={({ item }) => <Row order={item} onOpen={setOpened} />}
        ListEmptyComponent={<Empty />}
      />
      <Text>{opened}</Text>
      <Button title="Clear" onPress={() => setOrders([])} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
})
`,
    'theme.ts': `export const colors = { done: 'Paid', open: 'Open' }\n`,
    'components/index.ts': `export { Button } from './Button'\nexport { default as Badge } from './Badge'\n`,
    'components/Button.tsx': `import { Pressable, Text } from 'react-native'

interface Props {
  title: string
  onPress: () => void
}

export const Button = ({ title, onPress }: Props) => (
  <Pressable onPress={onPress}>
    <Text>{title}</Text>
  </Pressable>
)
`,
    'components/Badge.tsx': `import React from 'react'
import { Text } from 'react-native'

const Badge = ({ label }: { label: string }) => <Text>{label}</Text>

export default React.memo(Badge)
`,
  }
  const names = (result: ReturnType<typeof build>, extension: string) =>
    result.files.flatMap(({ path }) =>
      path.endsWith(extension) ? [path.slice(path.lastIndexOf('/') + 1)] : [],
    )

  it('reads each one, the functions they call and the types they share', () => {
    const result = build(project(orders), 'App.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(names(result, '.swift')).toEqual(
      expect.arrayContaining(['App.swift', 'Row.swift', 'Header.swift', 'Empty.swift']),
    )
    expect(file(result, 'Order.swift')).toContain('final class Order {')
    expect(file(result, 'App.swift')).toContain('Header(waiting: countOpen(orders))')
    expect(file(result, 'App.swift')).toContain('private func countOpen(_ orders: [Order]) -> Int')
    expect(file(result, 'Row.swift')).toContain('return paid ? "Paid" : "Open"')
  })

  it('follows an index.ts to the file that declares a component', () => {
    const result = build(project(orders), 'App.tsx', 'swiftui')
    expect(file(result, 'Badge.swift')).toContain('struct Badge: View')
    expect(file(result, 'Row.swift')).toContain('Badge(label: state(order.paid))')
  })

  it('gives a component a name of its own where the target has one of that name', () => {
    const dir = project(orders)
    const ios = build(dir, 'App.tsx', 'swiftui')
    expect(names(ios, '.swift')).toContain('ButtonView.swift')
    expect(file(ios, 'App.swift')).toContain('ButtonView(')
    const android = build(dir, 'App.tsx', 'compose')
    expect(android.diagnostics).toEqual([])
    expect(names(android, '.kt')).toEqual(expect.arrayContaining(['Button.kt', 'RowView.kt']))
    expect(file(android, 'App.kt')).toContain('RowView(')
  })

  it.runIf(hasSwift)('type-checks in Swift', { timeout: 60_000 }, () => {
    const dir = project(orders)
    expect(check(dir, build(dir, 'App.tsx', 'swiftui'))).toBe('')
  })

  const screen = (name: string, field: string) => `import { useState } from 'react'
import { Text, View } from 'react-native'

type Item = { id: string; ${field} }

function Row({ item }: { item: Item }) {
  return <Text>{item.id}</Text>
}

export function ${name}() {
  const [item] = useState<Item>({ id: 'a', ${field.replace('string', "'b'").replace('boolean', 'true')} })
  return (
    <View>
      <Row item={item} />
    </View>
  )
}
`

  it('tells the components and the types of two files apart by their files', () => {
    const result = build(
      project({
        'App.tsx': `import { View } from 'react-native'
import { Orders } from './Orders'
import { Tasks } from './Tasks'

export function App() {
  return (
    <View>
      <Orders />
      <Tasks />
    </View>
  )
}
`,
        'Orders.tsx': screen('Orders', 'name: string'),
        'Tasks.tsx': screen('Tasks', 'done: boolean'),
      }),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(names(result, '.swift')).toEqual(
      expect.arrayContaining([
        'OrdersRow.swift',
        'TasksRow.swift',
        'OrdersItem.swift',
        'TasksItem.swift',
      ]),
    )
    expect(file(result, 'TasksRow.swift')).toContain('let item: TasksItem')
  })

  const several = `import { forwardRef } from 'react'
import { Text } from 'react-native'

export const One = () => <Text>One</Text>
export const Two = () => <Text>Two</Text>
export const Held = forwardRef<unknown, { value: string }>(({ value }, ref) => <Text>{value}</Text>)
`

  it('shows the one that is imported by its name', () => {
    const result = build(
      project({
        'Several.tsx': several,
        'App.tsx': `import { View } from 'react-native'
import { One, Two } from './Several'

export function App() {
  return (
    <View>
      <One />
      <Two />
    </View>
  )
}
`,
      }),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(names(result, '.swift')).toEqual(expect.arrayContaining(['One.swift', 'Two.swift']))
  })

  it('refuses a file of several that is shown as one, and a component that is given a ref', () => {
    expect(messages(build(project({ 'Several.tsx': several }), 'Several.tsx', 'swiftui'))).toEqual([
      'This file exports One, Two, Held and none is named as the file: export the one to show as the default',
    ])
    const held = build(
      project({
        'Several.tsx': several,
        'App.tsx': `import { Text, View } from 'react-native'
import { Held } from './Several'

export function App() {
  return (
    <View>
      <Text>Shown</Text>
      <Held value="a" />
    </View>
  )
}
`,
      }),
      'App.tsx',
      'swiftui',
    )
    expect(messages(held)).toEqual([
      'A component that is given a ref with forwardRef is not supported yet',
    ])
  })
})

describe('the flexbox of React Native', () => {
  it('stands children along and across a box', () => {
    const files = component(
      `<View style={styles.page}>
      <View style={styles.bar}><Text>Left</Text><Text>Right</Text></View>
      <View style={styles.middle}><Text style={styles.end}>Middle</Text></View>
    </View>`,
      {
        styles: `page: { flex: 1 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  end: { alignSelf: 'flex-end' }`,
      },
    )
    const ios = swift(files)
    expect(ios).toContain('MvSpreadStack(axis: .horizontal, spacing: 0, spread: .between)')
    expect(ios).toContain('.frame(maxWidth: .infinity, maxHeight: .infinity)')
    const android = kotlin(files)
    expect(android).toContain('horizontalArrangement = Arrangement.SpaceBetween')
    expect(android).toContain(
      'verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically)',
    )
    expect(android).toContain('Modifier.align(Alignment.End)')
  })

  it('lets text wrap in a box that is only as large as what it holds', () => {
    const files = component(
      `<View style={styles.page}>
      <View><Text>One long line</Text><Text>Short</Text></View>
      <View><Text>One long line</Text><Text style={styles.time}>10:00</Text></View>
    </View>`,
      { styles: `page: { flex: 1, alignItems: 'center' }, time: { alignSelf: 'flex-end' }` },
    )
    const ios = swift(files)
    expect(ios).toContain('VStack(alignment: .leading, spacing: 0)')
    expect(ios).toContain('.modifier(MvHug())')
    expect(ios).not.toContain('fixedSize')
    expect(kotlin(files)).toContain('horizontalAlignment = Alignment.Start')
  })

  it('keeps a box with a maxWidth as large as what it holds', () => {
    const files = component(
      `<View style={styles.page}>
      <View style={styles.bubble}><Text>Short</Text><Text style={styles.time}>10:00</Text></View>
    </View>`,
      {
        styles: `page: { flex: 1 },
  bubble: { alignSelf: 'flex-end', maxWidth: '80%', padding: 8 },
  time: { alignSelf: 'flex-end' }`,
      },
    )
    const ios = swift(files)
    expect(ios.indexOf('.modifier(MvHug())')).toBeGreaterThan(0)
    expect(ios.indexOf('.modifier(MvHug())')).toBeLessThan(ios.indexOf('MvMaxWidth(fraction: 0.8)'))
  })

  it('stands one child in the middle of a box whose others start at its side', () => {
    const files = component(
      `<View style={styles.page}>
      <View><Text>One</Text><Text style={{ alignSelf: 'center' }}>Two</Text></View>
    </View>`,
      { styles: `page: { flex: 1, alignItems: 'center' }` },
    )
    const ios = swift(files)
    expect(ios).not.toContain('VStack(alignment:')
    expect(ios.match(/alignment: \.leading/g)).toHaveLength(1)
  })

  it('refuses what it cannot lay out', () => {
    const view = (style: string) =>
      refused(component(`<View style={styles.box} />`, { styles: `box: { ${style} }` }))
    expect(view(`position: 'absolute'`)).toEqual([
      'position is not supported on React Native views yet',
    ])
    expect(view(`flex: 2`)).toEqual(['What grows takes an equal share for now, as with flex: 1'])
    expect(view(`flexWrap: 'wrap'`)).toEqual([
      'flexWrap is not supported on React Native views yet',
    ])
    expect(view(`flexDirection: 'row-reverse'`)).toEqual([
      "flexDirection: 'row-reverse' is not supported yet",
    ])
    expect(view(`width: 90, gap: 8, justifyContent: 'space-evenly', height: 90`)).toEqual([
      "gap is not supported yet with justifyContent: 'space-evenly'",
    ])
  })
})

describe('the styles of React Native', () => {
  it('gives a side its own value over the one of its axis and of every side', () => {
    const files = component(`<View style={styles.box} />`, {
      styles: `box: { paddingTop: 1, paddingVertical: 2, padding: 3, marginHorizontal: 4 }`,
    })
    expect(kotlin(files)).toContain('start = 3.dp, top = 1.dp, end = 3.dp, bottom = 2.dp')
  })

  it('reads the constants of a theme, wherever they are', () => {
    const files = {
      ...component(
        `<Text style={[shared.title, { color: colors.accent }]}>{spacing.md * 2}</Text>`,
        {
          before: `import { colors, shared, spacing } from './theme'`,
        },
      ),
      'theme.ts': `import { StyleSheet } from 'react-native'
export const colors = { accent: '#0000ff' }
export const spacing = { md: 8 }
export const shared = StyleSheet.create({ title: { fontSize: spacing.md + 10, fontWeight: 'bold' } })
`,
    }
    const android = kotlin(files)
    expect(android).toContain('color = Color(0xFF0000FF), fontSize = 18.sp')
    expect(android).toContain('fontWeight = FontWeight(700)')
  })

  it('keeps every side of a border that changes with a condition', () => {
    const files = component(`<View style={[styles.box, on && styles.on]} />`, {
      body: 'const [on] = useState(false)',
      styles: `box: { borderWidth: 2, borderRadius: 7, borderColor: '#ff0000' }, on: { borderColor: '#0000ff' }`,
    })
    const ios = swift(files)
    expect(ios).toContain(
      '.strokeBorder((on ? Color(red: 0, green: 0, blue: 1) : Color(red: 1, green: 0, blue: 0)), lineWidth: 2)',
    )
  })

  it('puts together the sides that two conditions change', () => {
    const files = component(
      `<View style={[styles.box, a && { paddingTop: 4 }, b && { paddingBottom: 6 }]} />`,
      {
        body: 'const [a] = useState(false)\n  const [b] = useState(false)',
        styles: `box: { padding: 1 }`,
      },
    )
    expect(swift(files)).toMatch(/a && b \? .*top: 4, leading: 1, bottom: 6, trailing: 1/)
  })
})

describe('the elements of React Native', () => {
  it('shows text as React Native does', () => {
    const android = kotlin(
      component(
        `<View>
      <Text>Plain <Text>inside</Text></Text>
      <Text numberOfLines={2}>Two lines</Text>
      <Text numberOfLines={1} onPress={() => setCount(count + 1)}>{count}</Text>
    </View>`,
        { body: 'const [count, setCount] = useState(0)' },
      ),
    )
    expect(android).toContain('"Plain inside"')
    expect(android).toContain('fontSize = 14.sp')
    expect(android).toContain('maxLines = 2')
    expect(android).toContain('maxLines = 1')
    expect(android).toContain('MvPressable(')
  })

  it('reads the controls', () => {
    const files = component(
      `<ScrollView contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
      <StatusBar barStyle="dark-content" />
      <TextInput value={name} onChangeText={setName} placeholder="Name" returnKeyType="done" onSubmitEditing={add} />
      <TextInput value={secret} onChangeText={(text) => setSecret(text.trim())} secureTextEntry autoCapitalize="none" />
      <TextInput value={name} onChangeText={setName} multiline numberOfLines={4} />
      <Switch value={on} onValueChange={setOn} />
      <ActivityIndicator animating={on} />
      <Image source={{ uri: 'https://example.com/a.png' }} style={{ width: 40, height: 40 }} resizeMode="contain" />
      <Button title="Add" onPress={add} disabled={!on} />
      <Pressable onPress={add} disabled={!on}>
        {({ pressed }) => <Text style={{ opacity: pressed ? 0.5 : 1 }}>Press</Text>}
      </Pressable>
    </ScrollView>`,
      {
        body: `const [name, setName] = useState('')
  const [secret, setSecret] = useState('')
  const [on, setOn] = useState(false)
  const add = useCallback(() => setName(''), [])`,
      },
    )
    const ios = swift(files)
    expect(ios).toContain('SecureField')
    expect(ios).toContain('.submitLabel(.done)')
    expect(ios).toContain('Toggle(isOn: $on)')
    expect(ios).toContain('MvPressStyle(dims: false)')
    const android = kotlin(files)
    expect(android).toContain('}, dims = false) {')
    expect(android).toMatch(/multiline = true, minLines = 4.*bare = true\)/)
    expect(android).toContain('Color.Unspecified, true, null)')
  })

  it('draws a FlatList as a lazy list, and what it shows without rows', () => {
    const files = component(
      `<FlatList
      data={people}
      keyExtractor={(person) => person.id.toString()}
      renderItem={renderPerson}
      contentContainerStyle={{ gap: 6, paddingHorizontal: 12 }}
      ListEmptyComponent={<Text>Nobody</Text>}
    />`,
      {
        before: `interface Person { id: number; name: string }`,
        body: `const [people] = useState<Person[]>([])
  const renderPerson = useCallback(({ item, index }: { item: Person; index: number }) => <Text>{index}. {item.name}</Text>, [])`,
      },
    )
    const ios = swift(files)
    expect(ios).toContain('LazyVStack(spacing: 6)')
    expect(ios).toContain('people.count == 0')
    expect(ios).toContain('"Nobody"')
    const android = kotlin(files)
    expect(android).toContain('LazyColumn(')
    expect(android).toContain('contentPadding = PaddingValues(start = 12.dp')
  })

  it('refuses the elements, the props and the rows it does not know', () => {
    expect(refused(component(`<Modal visible />`))).toEqual([
      '<Modal> of React Native is not supported yet',
    ])
    expect(
      refused(component(`<Pressable onLongPress={() => {}}><Text>A</Text></Pressable>`)),
    ).toEqual(['onLongPress is not supported on Pressable yet'])
    expect(
      refused(
        component(`<FlatList data={names} renderItem={({ item }) => <Text>{item}</Text>} />`, {
          body: `const [names] = useState(['a'])`,
        }),
      ),
    ).toEqual([
      'A FlatList needs a keyExtractor that gives a field of the item, as (item) => item.id',
    ])
  })
})

describe('the screens of a React Native app', () => {
  const app = (options = '', params = 'id: number; name: string; isNew: boolean') => ({
    'App.tsx': `import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { Home } from './Home'
import { Person } from './Person'
import type { Screens } from './screens'

const Stack = createNativeStackNavigator<Screens>()

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerLargeTitle: true }}>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Person" component={Person} ${options} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
`,
    'screens.ts': `export type Screens = { Home: undefined; Person: { ${params} } }\n`,
    'Home.tsx': `import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Pressable, Text } from 'react-native'
import type { Screens } from './screens'

export const Home = () => {
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  return (
    <Pressable onPress={() => navigation.navigate('Person', { id: 7, name: 'Ana / Bia', isNew: true })}>
      <Text>Open</Text>
    </Pressable>
  )
}
`,
    'Person.tsx': `import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Text, View } from 'react-native'
import type { Screens } from './screens'

export function Person({ route, navigation }: NativeStackScreenProps<Screens, 'Person'>) {
  const { id, name: called, isNew } = route.params
  return (
    <View>
      <Text onPress={() => navigation.goBack()}>{called}</Text>
      <Text>{isNew ? id + 1 : id}</Text>
    </View>
  )
}
`,
  })

  it('gives each screen the bar of its options, and its params with their types', () => {
    const files = app(`options={{ title: 'Someone', headerLargeTitle: false }}`)
    const ios = swift(files)
    expect(ios).toContain('.navigationTitle(Text(verbatim: "Home"))')
    expect(ios).toContain('.navigationTitle(Text(verbatim: "Someone"))')
    expect(ios).toContain('id: Double(parsing: routeParam(')
    expect(ios).toContain('name: "isNew") == "true"')
    const result = build(project(files), 'App.tsx', 'compose')
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Home.kt')).toContain('/Ana%20%2F%20Bia/')
  })

  it.runIf(hasSwift)('type-checks in Swift', { timeout: 60_000 }, () => {
    const dir = project(app())
    expect(check(dir, build(dir, 'App.tsx', 'swiftui'))).toBe('')
  })

  it('shows no bar with headerShown: false, and refuses the options it does not know', () => {
    expect(swift(app('options={{ headerShown: false }}'))).toContain('.toolbar(.hidden')
    expect(refused(app(`options={{ headerTintColor: 'red' }}`))).toEqual([
      'headerTintColor is not supported yet: a screen takes title, headerShown, headerLargeTitle and headerBackVisible',
    ])
  })
})
