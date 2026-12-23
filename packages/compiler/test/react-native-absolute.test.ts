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

const app = (body: string, styles: string, before = '') => `import { useState } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
${before}
interface Dot {
  id: string
  x: number
}

export default function App() {
  const [count, setCount] = useState(3)
  const [offset, setOffset] = useState(12)
  const [dots] = useState<Dot[]>([
    { id: 'a', x: 8 },
    { id: 'b', x: 40 },
  ])
  return (
${body}
  )
}

const styles = StyleSheet.create({
${styles}
})
`

const both = (body: string, styles: string, before = '') => {
  const dir = project({ 'src/App.tsx': app(body, styles, before) })
  const swift = build(dir, 'src/App.tsx', 'swiftui')
  const kotlin = build(dir, 'src/App.tsx', 'compose')
  return { dir, swift, kotlin, ios: file(swift, 'App.swift'), android: file(kotlin, 'App.kt') }
}

describe('position absolute in a React Native app', { timeout: 30_000 }, () => {
  it('lays a view over the box that holds it, as far from its sides as it says', () => {
    const { swift, kotlin, ios, android } = both(
      `    <View style={styles.avatar}>
      <Text>MC</Text>
      <View style={styles.badge}><Text>{count}</Text></View>
    </View>`,
      `  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#2563EB' },
  badge: { position: 'absolute', top: -4, right: -4, height: 20, minWidth: 20, backgroundColor: '#EF4444' },`,
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toContain('.clipShape(.rect(cornerRadius: 28))\n        .overlay {')
    expect(ios).toContain('MvPinned(top: MvInset(points: -4), trailing: MvInset(points: -4)) {')
    expect(file(swift, 'MvPinned.swift')).toContain('struct MvPinned<Content: View>: View')
    expect(android).toContain(
      'MvOverlaid(__mvModifier.width(56.dp).height(56.dp).background(Color(0xFF2563EB), mvShape0)) {',
    )
    expect(android).toContain(
      'MvPinned(MvPin(top = MvInset(points = (-4).dp), end = MvInset(points = (-4).dp)), covers = true) {',
    )
    expect(file(kotlin, 'Pinned.kt')).toContain('fun MvOverlaid(')
  })

  it('draws behind what the box holds a view that comes before all of it, and cuts at the edges of a box that hides what overflows', () => {
    const { ios, android } = both(
      `    <View style={styles.card}>
      <View style={StyleSheet.absoluteFill} />
      <Text>Card</Text>
      <View style={styles.corner} />
    </View>`,
      `  card: { height: 72, padding: 12, overflow: 'hidden', backgroundColor: 'white' },
  corner: { position: 'absolute', right: -20, bottom: -20, width: 56, height: 56 },`,
    )
    expect(ios).toMatch(
      /\.background \{\n\s+MvPinned\(top: MvInset\(points: 0\), bottom: MvInset\(points: 0\), leading: MvInset\(points: 0\), trailing: MvInset\(points: 0\)\) \{/,
    )
    expect(ios.indexOf('.background {')).toBeLessThan(ios.indexOf('.background(.white)'))
    expect(ios).toMatch(
      /\.overlay \{\n\s+MvPinned\(bottom: MvInset\(points: -20\), trailing: MvInset\(points: -20\)\) \{/,
    )
    expect(ios.indexOf('.overlay {')).toBeLessThan(ios.indexOf('.clipped()'))
    expect(android).toContain(
      '.clip(androidx.compose.ui.graphics.RectangleShape).background(Color(0xFFFFFFFF))',
    )
    expect(android).toContain(
      'padding = PaddingValues(start = 12.dp, top = 12.dp, end = 12.dp, bottom = 12.dp)) {',
    )
    const [behind, flow, over] = [
      'MvPinned(MvPin(top = MvInset(points = (0).dp)',
      'Column(Modifier,',
      'MvPinned(MvPin(bottom = ',
    ].map((part) => android.indexOf(part))
    expect(behind).toBeGreaterThan(0)
    expect(flow).toBeGreaterThan(behind!)
    expect(over).toBeGreaterThan(flow!)
  })

  it('takes a percentage of the box, a margin that moves it, and a length worked out as the app runs', () => {
    const { swift, ios, android } = both(
      `    <View style={styles.stage}>
      <Text>Stage</Text>
      <View style={styles.middle} />
      <View style={[styles.marker, { left: offset, top: count * 2 }]} />
      <View style={styles.bar} />
    </View>`,
      `  stage: { height: 160, padding: 12 },
  middle: { position: 'absolute', top: '50%', left: '50%', width: 40, height: 40, marginLeft: -20, marginTop: -20 },
  marker: { position: 'absolute', width: 8, height: 8 },
  bar: { position: 'absolute', start: 12, end: 12, bottom: 12, height: 8 },`,
    )
    expect(messages(swift)).toEqual([])
    expect(ios).toContain(
      'MvPinned(top: MvInset(points: -20, share: 0.5), leading: MvInset(points: -20, share: 0.5)) {',
    )
    expect(ios).toContain(
      'MvPinned(top: MvInset(points: CGFloat(Double(count * 2))), leading: MvInset(points: CGFloat(Double(offset)))) {',
    )
    expect(ios).toContain(
      'MvPinned(bottom: MvInset(points: 12), leading: MvInset(points: 12), trailing: MvInset(points: 12)) {',
    )
    expect(ios).toContain(
      '.frame(height: 8, alignment: .top)\n                .frame(maxWidth: .infinity)',
    )
    expect(android).toContain(
      'MvPinned(MvPin(top = MvInset(points = (-20).dp, share = 0.5f), start = MvInset(points = (-20).dp, share = 0.5f))) {',
    )
    expect(android).toMatch(
      /MvPinned\(MvPin\(top = MvInset\(points = \(.*count.*\)\.dp\), start = MvInset\(points = \(.*offset.*\)\.dp\)\)\) \{/,
    )
  })

  it('stands with no side where what flows in the box would start, inside its padding', () => {
    const { ios, android } = both(
      `    <View style={styles.box}>
      <Text>Box</Text>
      <View style={styles.dot} />
    </View>`,
      `  box: { height: 80, padding: 12, alignItems: 'center', justifyContent: 'flex-end' },
  dot: { position: 'absolute', width: 16, height: 16 },`,
    )
    expect(ios).toContain('MvPinned(bottom: MvInset(points: 12), horizontal: .center) {')
    expect(android).toContain(
      'MvPinned(MvPin(bottom = MvInset(points = (12).dp), horizontal = 0.5f)) {',
    )
  })

  it('draws in the order of zIndex, and keeps under a condition or in a list what is laid over the box', () => {
    const { swift, kotlin, ios, android } = both(
      `    <View style={styles.screen}>
      <Text>Screen</Text>
      <Pressable style={styles.fab} onPress={() => setCount(count + 1)}><Text>+</Text></Pressable>
      {count > 3 ? <View style={styles.cover}><Text>Busy</Text></View> : null}
      {dots.map((dot) => <View key={dot.id} style={[styles.dot, { left: dot.x }]} />)}
    </View>`,
      `  screen: { flex: 1 },
  fab: { position: 'absolute', right: 24, bottom: 24, width: 56, height: 56, zIndex: 2 },
  cover: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  dot: { position: 'absolute', top: 0, width: 4, height: 4 },`,
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    const order = (text: string, parts: string[]) => parts.map((part) => text.indexOf(part))
    const [cover, dot, fab] = order(ios, ['if count > 3 {', 'ForEach(', 'SwiftUI.Button {'])
    expect(cover).toBeGreaterThan(ios.indexOf('.overlay {'))
    expect(dot).toBeGreaterThan(cover!)
    expect(fab).toBeGreaterThan(dot!)
    expect(ios).toContain(
      'MvPinned(top: MvInset(points: 0), leading: MvInset(points: CGFloat(Double(dot.x)))) {',
    )
    const [flow, covered, pressed] = order(android, ['Column(Modifier,', 'if (', 'MvPressable('])
    expect(covered).toBeGreaterThan(flow!)
    expect(pressed).toBeGreaterThan(covered!)
  })

  it('lays over the box a component whose root says so, behind what the box holds when it comes first', () => {
    const { swift, kotlin, ios, android } = both(
      `    <View style={styles.avatar}>
      <Backdrop />
      <Text>MC</Text>
      {count > 0 && <Badge count={count} />}
    </View>`,
      `  avatar: { width: 56, height: 56 },
  badge: { position: 'absolute', top: -4, right: -4, height: 20, minWidth: 20 },`,
      `function Backdrop() {
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#2563EB' }]} />
}

function Badge({ count }: { count: number }) {
  return (
    <View style={styles.badge}>
      <Text>{count}</Text>
    </View>
  )
}
`,
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toMatch(/\.background \{\n\s+Backdrop\(\)\n/)
    expect(ios).toMatch(/\.overlay \{\n\s+if count > 0 \{\n\s+Badge\(count: count\)/)
    expect(file(swift, 'Badge.swift')).toContain(
      'MvPinned(top: MvInset(points: -4), trailing: MvInset(points: -4)) {',
    )
    const order = ['Backdrop(', 'Column(Modifier,', 'Badge('].map((part) => android.indexOf(part))
    expect(order).toEqual([...order].sort((one, other) => one - other))
    expect(order[0]).toBeGreaterThan(android.indexOf('MvOverlaid('))
    expect(file(kotlin, 'Badge.kt')).toContain('MvPinned(MvPin(top = MvInset(points = (-4).dp)')
  })

  it.runIf(hasSwift)('generates Swift that the compiler takes', { timeout: 60_000 }, () => {
    const { dir, swift } = both(
      `    <View style={styles.screen}>
      <View style={StyleSheet.absoluteFill} />
      <Text>Screen</Text>
      <View style={styles.middle} />
      <View style={[styles.marker, { left: offset, top: count * 2 }]} />
      {count > 3 ? <View style={styles.cover}><Text>Busy</Text></View> : null}
      {dots.map((dot) => <View key={dot.id} style={[styles.marker, { left: dot.x }]} />)}
      <Pressable style={styles.fab} onPress={() => setCount(count + 1)}><Text>+</Text></Pressable>
    </View>`,
      `  screen: { flex: 1, padding: 16, overflow: 'hidden' },
  middle: { position: 'absolute', top: '50%', left: '50%', width: 40, height: 40, marginLeft: -20, marginTop: -20 },
  marker: { position: 'absolute', width: 8, height: 8 },
  cover: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  fab: { position: 'absolute', right: 24, bottom: 24, width: 56, height: 56, zIndex: 2 },`,
    )
    expect(messages(swift)).toEqual([])
    expect(check(dir, swift)).toBe('')
  })

  it('refuses what it cannot lay over a box yet, each where it is written', () => {
    const { swift } = both(
      `    <View style={styles.loose}>
      <View style={styles.box}>
        <View style={[styles.pinned, count > 3 && { top: 8 }]} />
        <View style={styles.sticky} />
        <View style={[styles.wide, { marginLeft: count }]} />
      </View>
    </View>`,
      `  loose: { position: 'absolute', top: 0 },
  box: { height: 80 },
  pinned: { position: 'absolute', left: 0 },
  sticky: { position: 'sticky' },
  wide: { position: 'absolute', left: 'auto' },`,
    )
    expect(messages(swift)).toEqual([
      "View with position: 'absolute' is laid over the View that holds it, and nothing holds it here: put it inside a View",
      'top is the same whatever holds, for now',
      'left is a number of points or a percentage, where a view is laid over another',
      'marginLeft is the same whatever holds, for now',
      "position: 'sticky' is not supported yet",
    ])
  })
})
