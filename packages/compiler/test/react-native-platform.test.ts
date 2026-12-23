import { afterEach, describe, expect, it } from 'vitest'
import {
  build,
  file,
  messages,
  project,
  removeProjects,
} from '../../../test/support/react-native-project.js'

afterEach(removeProjects)

const APP = `import { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'

const isIOS = Platform.OS === 'ios'
const TOP = Platform.select({ ios: 44, android: 24, default: 0 })

function greeting(name: string): string {
  if (!isIOS) return 'Hello from Android, ' + name
  return 'Hello from iOS, ' + name
}

export default function App() {
  const [note, setNote] = useState('none')
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{Platform.OS === 'ios' ? 'Cupertino' : 'Material'}</Text>
      {Platform.OS === 'android' && <Text>Only on Android</Text>}
      {isIOS ? <Text>Only on iOS</Text> : null}
      {!isIOS && note !== 'none' ? <Text>Noted on Android</Text> : null}
      <Text>{greeting(note)}</Text>
      {Platform.select({ ios: <Text>Chosen for iOS</Text>, default: <Text>Chosen for others</Text> })}
      <Pressable
        onPress={() => {
          if (Platform.OS === 'ios') setNote('on iOS')
          else setNote('elsewhere')
        }}
      >
        <Text style={styles.link}>{note}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: TOP, paddingHorizontal: Platform.OS === 'ios' ? 20 : 16 },
  title: { fontSize: 24, ...Platform.select({ ios: { fontWeight: '600' }, android: { fontWeight: '700' } }) },
  link: { color: Platform.select({ ios: '#007AFF', android: '#6200EE' }) },
})
`

describe('Platform in a React Native app', { timeout: 30_000 }, () => {
  it('settles what an app reads of the platform for the target it is compiled for', () => {
    const dir = project({ 'src/App.tsx': APP })
    const swift = build(dir, 'src/App.tsx', 'swiftui')
    const kotlin = build(dir, 'src/App.tsx', 'compose')
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    const ios = file(swift, 'App.swift')
    const android = file(kotlin, 'App.kt')
    expect(ios).toContain('Text(verbatim: "Only on iOS")')
    expect(ios).toContain('Text(verbatim: "Chosen for iOS")')
    expect(ios).not.toContain('Only on Android')
    expect(ios).toContain('.padding(EdgeInsets(top: 44, leading: 20, bottom: 0, trailing: 20))')
    expect(ios).toContain('.modifier(MvFont(size: 24, weight: .semibold))')
    expect(ios).toContain('.foregroundStyle(Color(red: 0, green: 122 / 255, blue: 1))')
    expect(ios).toContain('return "Hello from iOS, \\(name)"')
    expect(ios).not.toContain('Hello from Android')
    expect(ios).not.toContain('Noted on Android')
    expect(ios).toMatch(/SwiftUI\.Button \{\n\s+note = "on iOS"\n\s+\} label:/)
    expect(android).toContain('if ((__mvState.note != "none")) {')
    expect(android).toContain('return ("Hello from Android, " + name)')
    expect(android).not.toContain('Hello from iOS')
    expect(android).toContain('__mvState.note = "elsewhere"')
    expect(android).not.toContain('on iOS')
    expect(android).toContain('"Only on Android"')
    expect(android).toContain('"Chosen for others"')
    expect(android).not.toContain('Only on iOS')
    expect(android).toContain('.padding(start = 16.dp, top = 24.dp, end = 16.dp, bottom = 0.dp)')
    expect(android).toContain('fontWeight = FontWeight(700)')
    expect(android).toContain('Color(0xFF6200EE)')
  })

  it('reads only what the platform shows, so that what the other one shows may be anything', () => {
    const dir = project({
      'src/App.tsx': `import { Platform, Text, View } from 'react-native'

export default function App() {
  return (
    <View>
      {Platform.OS === 'ios' ? <Text>Here</Text> : <Text>{[1, 2].map(String).join()}</Text>}
    </View>
  )
}
`,
    })
    expect(messages(build(dir, 'src/App.tsx', 'swiftui'))).toEqual([])
    expect(messages(build(dir, 'src/App.tsx', 'compose'))).not.toEqual([])
  })

  it('refuses what else Platform has, by its name', () => {
    const dir = project({
      'src/App.tsx': `import { Platform, Text, View } from 'react-native'

export default function App() {
  return (
    <View>
      <Text>{Platform.Version}</Text>
    </View>
  )
}
`,
    })
    expect(messages(build(dir, 'src/App.tsx', 'swiftui'))).toEqual([
      'Platform.Version is not read yet: Platform.OS and Platform.select tell an app the platform it is compiled for',
    ])
  })
})
