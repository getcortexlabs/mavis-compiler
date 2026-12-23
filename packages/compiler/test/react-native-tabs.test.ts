import { afterEach, describe, expect, it } from 'vitest'
import {
  build,
  check,
  file,
  messages,
  project,
  removeProjects,
} from '../../../test/support/react-native-project.js'
import { hasSwift } from '../../../test/support/swift.js'

afterEach(removeProjects)

const app = (navigator: string, screens = '') => `import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { NavigationContainer, useNavigation } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator, type BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type RootList = { Tabs: undefined; Details: undefined }
const Stack = createNativeStackNavigator<RootList>()
const Tab = createBottomTabNavigator()

function Dot({ color, size }: { color: string; size: number }) {
  return (
    <Text>
      {color} {size}
    </Text>
  )
}

function Home() {
  return <View style={styles.page}><Text>Home page</Text></View>
}

function Search() {
  return <View style={styles.page}><Text>Search page</Text></View>
}

function Details() {
  return <View style={styles.page}><Text>Details page</Text></View>
}

function Profile() {
  return <View style={styles.page}><Text>Profile page</Text></View>
}
${screens}
function Tabs() {
  const [unread] = useState(3)
  const [note] = useState<string | undefined>(undefined)
  return (
${navigator}
  )
}

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="Details" component={Details} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
})
`

const both = (navigator: string, screens = '') => {
  const dir = project({ 'src/App.tsx': app(navigator, screens) })
  const swift = build(dir, 'src/App.tsx', 'swiftui')
  const kotlin = build(dir, 'src/App.tsx', 'compose')
  return { dir, swift, kotlin, ios: file(swift, 'Tabs.swift'), android: file(kotlin, 'Tabs.kt') }
}

const PLAIN = `    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} options={{ title: 'Find' }} />
    </Tab.Navigator>`

describe('the tabs of React Navigation in a React Native app', { timeout: 30_000 }, () => {
  it('shows the open screen over the others, which stay as they were left, and a bar that opens each', () => {
    const { swift, kotlin, ios, android } = both(PLAIN)
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(file(swift, 'RouterStore.swift')).toContain('var tab: String = "Home"')
    expect(ios).toMatch(
      /MvDeck\(shown: RouterStore\.shared\.tab\) \{\n\s+VStack\(spacing: 0\) \{\n\s+Home\(\)\n\s+\}\n[^\n]+\n\s+\.mvDeckItem\("Home"\)\n\s+VStack\(spacing: 0\) \{\n\s+Search\(\)\n/,
    )
    expect(file(swift, 'MvDeck.swift')).toContain('TabView(selection: .constant(shown))')
    expect(ios).toMatch(/SwiftUI\.Button \{\n\s+RouterStore\.shared\.tab = "Search"\n/)
    expect(ios).toContain('Text(verbatim: "Find")')
    expect(ios).toContain(
      '.foregroundStyle((RouterStore.shared.tab == "Home" ? Color(red: 0, green: 122 / 255, blue: 1) : Color(red: 142 / 255, green: 142 / 255, blue: 147 / 255)))',
    )
    expect(ios).toContain('.frame(height: 49)')
    expect(android).toContain(
      'MvDeck(RouterStore.tab, Modifier.fillMaxSize(), listOf("Home", "Search")) { mvShown ->',
    )
    expect(android).toMatch(/"Search" -> \{\n\s+Column\(/)
    expect(file(kotlin, 'Deck.kt')).toContain('internal fun MvDeck(')
  })

  it('starts on the screen that initialRouteName names, and takes the colors, the labels and the bar an app gives', () => {
    const { swift, ios } = both(`    <Tab.Navigator
      initialRouteName="Search"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#2563EB',
        tabBarInactiveTintColor: '#94A3B8',
        tabBarShowLabel: false,
        tabBarStyle: { backgroundColor: '#0F172A', height: 64, borderTopWidth: 0 },
      }}
    >
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} options={{ tabBarShowLabel: true, tabBarLabel: 'Find' }} />
    </Tab.Navigator>`)
    expect(messages(swift)).toEqual([])
    expect(file(swift, 'RouterStore.swift')).toContain('var tab: String = "Search"')
    expect(ios).toContain('Text(verbatim: "Find")')
    expect(ios).not.toContain('Text(verbatim: "Home")')
    expect(ios).toContain('.frame(height: 64)')
    expect(ios).toContain('.background(Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255))')
    expect(ios).toContain('Color(red: 37 / 255, green: 99 / 255, blue: 235 / 255)')
  })

  it('draws the icon that tabBarIcon returns for each screen, chosen by the name of the route, and a badge over it', () => {
    const { swift, kotlin, ios, android } = both(`    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ focused, color, size }) => {
          let tone = 'gray'
          if (route.name === 'Home') {
            tone = focused ? 'red' : 'blue'
          } else if (route.name === 'Search') {
            tone = color
          }
          return <Dot color={tone} size={size} />
        },
      })}
    >
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} options={{ tabBarBadge: unread }} />
      <Tab.Screen name="Profile" component={Profile} options={{ tabBarBadge: note }} />
    </Tab.Navigator>`)
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toContain('Dot(color: RouterStore.shared.tab == "Home" ? "red" : "blue", size: 24)')
    expect(ios).toContain(
      'Dot(color: RouterStore.shared.tab == "Search" ? "#007AFF" : "#8E8E93", size: 24)',
    )
    expect(ios).toContain('Dot(color: "gray", size: 24)')
    expect(ios).toMatch(
      /\.overlay \{\n\s+MvPinned\(top: MvInset\(points: -4\), trailing: MvInset\(points: -10\)\) \{\n\s+VStack\(spacing: 0\) \{\n\s+Text\(verbatim: "\\\(unread\)"\)/,
    )
    expect(ios).toMatch(/if \(note != nil\) \{\n\s+MvPinned\(top: MvInset\(points: -4\)/)
    expect(android).toContain(
      'MvPinned(MvPin(top = MvInset(points = (-4).dp), end = MvInset(points = (-10).dp)), covers = true) {',
    )
  })

  it.runIf(hasSwift)('generates Swift that the compiler takes', { timeout: 120_000 }, () => {
    const { dir, swift } = both(`    <Tab.Navigator
      screenOptions={{ headerShown: false, tabBarIcon: ({ color, size }) => <Dot color={color} size={size} /> }}
    >
      <Tab.Screen name="Home" component={Home} options={{ tabBarBadge: unread }} />
      <Tab.Screen name="Search" component={Search} options={{ tabBarBadge: note }} />
    </Tab.Navigator>`)
    expect(messages(swift)).toEqual([])
    expect(check(dir, swift)).toBe('')
    const mac = build(dir, 'src/App.tsx', 'swiftui', 'desktop')
    expect(messages(mac)).toEqual([])
    expect(check(dir, mac, 'desktop')).toBe('')
  })

  it('settles what an icon asks of the name of its route where it is written', () => {
    const { swift, ios } = both(`    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ focused, size }) => (
          <Dot color={route.name === 'Home' ? (focused ? 'red' : 'blue') : route.name} size={size} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} />
      <Tab.Screen
        name="Profile"
        component={Profile}
        options={({ route }) => ({ tabBarIcon: ({ size }) => <Dot color={route.name} size={size} /> })}
      />
    </Tab.Navigator>`)
    expect(messages(swift)).toEqual([])
    expect(ios).toContain('Dot(color: RouterStore.shared.tab == "Home" ? "red" : "blue", size: 24)')
    expect(ios).toContain('Dot(color: "Search", size: 24)')
    expect(ios).toContain('Dot(color: "Profile", size: 24)')
  })

  it('opens a tab from any screen with navigate and with jumpTo', () => {
    const screens = `
type TabList = { Home: undefined; Search: undefined }

function Links() {
  const navigation = useNavigation<BottomTabNavigationProp<TabList>>()
  return (
    <View>
      <Pressable onPress={() => navigation.navigate('Search')}><Text>Find</Text></Pressable>
      <Pressable onPress={() => navigation.jumpTo('Home')}><Text>Back home</Text></Pressable>
    </View>
  )
}
`
    const navigator = `    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Home" component={Links} />
      <Tab.Screen name="Search" component={Search} />
    </Tab.Navigator>`
    const { swift, kotlin } = both(navigator, screens)
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    const links = file(swift, 'Links.swift')
    expect(links).toMatch(/SwiftUI\.Button \{\n\s+RouterStore\.shared\.tab = "Search"\n/)
    expect(links).toMatch(/SwiftUI\.Button \{\n\s+RouterStore\.shared\.tab = "Home"\n/)
    expect(file(kotlin, 'Links.kt')).toContain('RouterStore.tab = "Search"')
    expect(file(swift, 'RouterStore.swift')).toContain('var tab: String = "Home"')
  })

  it('refuses a name that a tab and another screen share, and params given to a tab', () => {
    const screens = (call: string) => `
type TabList = { Home: undefined; Search: { query: string } | undefined; Details: undefined }

function Links() {
  const navigation = useNavigation<BottomTabNavigationProp<TabList>>()
  return (
    <Pressable onPress={() => ${call}}><Text>Go</Text></Pressable>
  )
}
`
    const navigator = `    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Home" component={Links} />
      <Tab.Screen name="Search" component={Search} />
      <Tab.Screen name="Details" component={Home} />
    </Tab.Navigator>`
    const refused = (call: string) => messages(both(navigator, screens(call)).swift)
    expect(refused("navigation.navigate('Details')")).toContain(
      'Details names more than one screen of the app: give each screen of a tab a name of its own, so that navigate knows which to open',
    )
    expect(refused("navigation.navigate('Search', { query: 'tea' })")).toContain(
      'Search is a tab, and a tab takes no params for now',
    )
  })

  it('refuses what the tabs do not draw yet, each where it is written', () => {
    const refused = (navigator: string) =>
      messages(both(navigator).swift).filter((message) => !message.startsWith('A Navigation holds'))
    expect(
      refused(`    <Tab.Navigator>
      <Tab.Screen name="Home" component={Home} />
    </Tab.Navigator>`),
    ).toEqual([
      'The header that tabs draw over Home is not drawn yet: say headerShown: false in screenOptions, and draw the header in the screen',
    ])
    expect(
      refused(`    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={() => <View />}>
      <Tab.Screen name="Home" component={Home} />
    </Tab.Navigator>`),
    ).toEqual([
      'The Navigator of tabs takes initialRouteName and screenOptions for now: a tabBar of its own is not drawn yet',
    ])
    expect(
      refused(`    <Tab.Navigator screenOptions={{ headerShown: false, lazy: false, tabBarStyle: { position: 'absolute' } }}>
      <Tab.Screen name="Home" component={Home} options={{ tabBarButton: () => <View /> }} />
    </Tab.Navigator>`),
    ).toEqual([
      'lazy is not supported yet: a tab takes title, tabBarLabel, tabBarShowLabel, tabBarIcon, tabBarBadge, tabBarActiveTintColor, tabBarInactiveTintColor, tabBarStyle and headerShown',
      'position is not supported in tabBarStyle yet: it takes backgroundColor, borderTopColor, borderTopWidth and height, written in place',
      'tabBarButton is not supported yet: a tab takes title, tabBarLabel, tabBarShowLabel, tabBarIcon, tabBarBadge, tabBarActiveTintColor, tabBarInactiveTintColor, tabBarStyle and headerShown',
    ])
    expect(
      refused(`    <Tab.Navigator screenOptions={{ headerShown: false, tabBarIcon: ({ color }) => { if (unread > 2) return null; return <Dot color={color} size={8} /> } }}>
      <Tab.Screen name="Home" component={Home} />
    </Tab.Navigator>`),
    ).toEqual([
      'tabBarIcon is a function that returns the icon, as ({ focused, color, size }) => <Icon name="home" color={color} size={size} />, after it has chosen a name by route.name at most',
    ])
  })
})
