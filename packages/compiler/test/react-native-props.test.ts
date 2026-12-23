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

const HEAD = `import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
`

const STYLES = `
const styles = StyleSheet.create({
  card: { padding: 16, gap: 8 },
  icon: { width: 32, height: 32 },
  chip: { paddingHorizontal: 12, alignSelf: 'flex-start' },
  screen: { flex: 1 },
  row: { flexDirection: 'row' },
})
`

const CARD = `
interface CardProps {
  title: string
  subtitle?: string
  size?: number
  icon?: ReactNode
  footer?: ReactNode
  children: ReactNode
  onPress?: () => void
}

function Card({ title, subtitle = 'None', size = 32, icon, footer, children, onPress }: CardProps) {
  return (
    <Pressable style={styles.card} onPress={() => onPress?.()}>
      {icon && <View style={[styles.icon, { width: size }]}>{icon}</View>}
      <Text>{title}</Text>
      <Text>{subtitle}</Text>
      {children}
      {footer ?? <Text>No footer</Text>}
    </Pressable>
  )
}
`

const CHIP = `
function Chip({ label, onPress, style }: { label: string; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, style]}>
      <Text>{label}</Text>
    </Pressable>
  )
}
`

const app = (body: string, before = CARD + CHIP) => `${HEAD}${before}
export default function App() {
  const [count, setCount] = useState(0)
  return (
${body}
  )
}
${STYLES}`

const both = (source: string) => {
  const dir = project({ 'src/App.tsx': source })
  const swift = build(dir, 'src/App.tsx', 'swiftui')
  const kotlin = build(dir, 'src/App.tsx', 'compose')
  return { dir, swift, kotlin }
}

const SHOWN = `    <View style={styles.screen}>
      <Card title="First" icon={<Text>★</Text>} onPress={() => setCount(count + 1)}>
        <Text>Pressed {count} times</Text>
      </Card>
      <Card title="Second" subtitle="Told" size={40} footer={<Chip label="Reset" onPress={() => setCount(0)} />}>
        <Chip label="Idle" style={{ marginTop: 12 }} />
      </Card>
    </View>`

describe('the props of a component in a React Native app', { timeout: 30_000 }, () => {
  it('shows what is between the tags of a component where it reads children, and the views of a prop where it reads the prop', () => {
    const { swift, kotlin } = both(app(SHOWN))
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    const card = file(swift, 'Card.swift')
    expect(card).toContain('struct Card<Content: View, Icon: View, Footer: View>: View {')
    expect(card).toMatch(
      /\n\s+content\n\s+if let footer \{\n\s+footer\n\s+\} else \{\n\s+Text\(verbatim: "No footer"\)/,
    )
    const shown = file(swift, 'App.swift')
    expect(shown).toMatch(/Card\(\n\s+title: "First",\n\s+iconGiven: true,/)
    expect(shown).toMatch(/\} icon: \{\n\s+Text\(verbatim: "★"\)/)
    expect(shown).toMatch(/\} footer: \{\n\s+Chip\(/)
    expect(file(kotlin, 'Card.kt')).toContain('content: @Composable')
    expect(file(kotlin, 'App.kt')).toContain('iconGiven = true')
  })

  it('asks whether the views of a prop were given, and shows others in their place when they were not', () => {
    const { swift, kotlin } = both(app(SHOWN))
    const card = file(swift, 'Card.swift')
    expect(card).toContain('var iconGiven: Bool = false')
    expect(card).toMatch(/if iconGiven \{\n\s+VStack\(spacing: 0\) \{\n\s+icon\n/)
    expect(card).not.toContain('footerGiven')
    expect(file(kotlin, 'Card.kt')).toContain('if (__mvState.iconGiven) {')
  })

  it('gives a prop the value that the component writes for when it is not given, and leaves out a callback', () => {
    const { swift, kotlin } = both(app(SHOWN))
    const card = file(swift, 'Card.swift')
    expect(card).toContain('var subtitle: String = "None"')
    expect(card).toContain('var size: Int = 32')
    expect(card).toContain('var onPress: () -> Void = {}')
    expect(card).toContain('subtitle: String = "None",')
    expect(file(swift, 'App.swift')).toContain(
      'Card(title: "Second", subtitle: "Told", size: 40) {',
    )
    const composed = file(kotlin, 'Card.kt')
    expect(composed).toContain('subtitle: String = "None"')
    expect(composed).toContain('size: Long = 32L')
    expect(composed).toContain('onPress: () -> Unit = { }')
  })

  it('lays the style that a component is given around it, where it hands the style to its root', () => {
    const { swift, kotlin } = both(
      app(`    <View style={styles.screen}>
      <Chip label="Plain" />
      <Chip label="Moved" style={{ marginTop: 12, marginLeft: 24, opacity: 0.5 }} />
      <View style={styles.row}>
        <Chip label="Half" style={{ flex: 1 }} />
        <Chip label="Half" style={[{ flex: 1 }, count > 0 && { opacity: 0.5 }]} />
      </View>
    </View>`),
    )
    expect(messages(swift)).toEqual([
      'Chip is laid out for the room it has at src/App.tsx:38:7, and it has another here: a component is shown in one kind of place for now',
      'Chip is laid out for the room it has at src/App.tsx:38:7, and it has another here: a component is shown in one kind of place for now',
    ])
    const moved = both(
      app(`    <View style={styles.screen}>
      <Chip label="Plain" />
      <Chip label="Moved" style={{ marginTop: 12, marginLeft: 24, opacity: 0.5 }} />
    </View>`),
    )
    expect(messages(moved.swift)).toEqual([])
    expect(messages(moved.kotlin)).toEqual([])
    expect(file(moved.swift, 'App.swift')).toMatch(
      /VStack\(spacing: 0\) \{\n\s+Chip\(label: "Moved"\)\n\s+\}\n\s+\.frame\(maxWidth: \.infinity\)\n\s+\.opacity\(0\.5\)\n\s+\.padding\(EdgeInsets\(top: 12, leading: 24, bottom: 0, trailing: 0\)\)/,
    )
    expect(file(moved.kotlin, 'App.kt')).toMatch(
      /Column\(Modifier\.padding\(start = 24\.dp, top = 12\.dp, end = 0\.dp, bottom = 0\.dp\)\.fillMaxWidth\(\)\.alpha\(0\.5f\)[^\n]*\{\n\s+Chip\(/,
    )
    expect(messages(kotlin).length).toBe(2)
  })

  it.runIf(hasSwift)('generates Swift that the compiler takes', { timeout: 60_000 }, () => {
    const { dir, swift } = both(app(SHOWN))
    expect(messages(swift)).toEqual([])
    expect(check(dir, swift)).toBe('')
  })

  it('refuses what a component cannot take yet, each where it is written', () => {
    const ROW = `    <View style={styles.screen}><Row label="One" /></View>`
    const refused = (before: string, body: string) => messages(both(app(body, before)).swift)
    expect(
      refused(
        `
function Row({ label, ...rest }: { label: string; testID?: string }) {
  return <Text {...rest}>{label}</Text>
}
`,
        ROW,
      ),
    ).toEqual([
      'Name each prop that the component takes: the props that are left over cannot be handed on yet',
    ])
    expect(
      refused(
        `
function Row({ children }: { children: (count: number) => ReactNode }) {
  return <View>{children(1)}</View>
}
`,
        `    <View style={styles.screen}><Row>{(count) => <Text>{count}</Text>}</Row></View>`,
      ),
    ).toEqual([
      'children takes views, as ReactNode says: give text and functions in props of their own',
    ])
    expect(
      refused(
        `
function Row({ label, labelStyle }: { label: string; labelStyle?: StyleProp<ViewStyle> }) {
  return (
    <View>
      <View style={[styles.chip, labelStyle]}><Text>{label}</Text></View>
    </View>
  )
}
`,
        ROW,
      ),
    ).toEqual([
      'labelStyle is the style that whoever shows the component gives its root: only the view that the component returns takes it, for now',
    ])
    expect(
      refused(
        CHIP,
        `    <View style={styles.screen}>
      <Chip label="Tinted" style={{ backgroundColor: 'tomato', marginTop: 4 }} />
      <Text>Loose</Text>
    </View>`,
      ),
    ).toEqual([
      'backgroundColor is set in Chip for now: the style that a component is given moves it and sizes it, with margins, a width and a height, flex, alignSelf, position and opacity',
    ])
  })
})
