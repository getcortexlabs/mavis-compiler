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

const app = (view: string, before = '') => `import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
${before}
export default function App() {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [name, setName] = useState('')
  return (
${view}
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  dialog: { width: 280, padding: 20, gap: 16, backgroundColor: '#FFFFFF' },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24 },
  close: { position: 'absolute', top: 16, right: 16 },
})
`

const both = (view: string, before = '') => {
  const dir = project({ 'src/App.tsx': app(view, before) })
  const swift = build(dir, 'src/App.tsx', 'swiftui')
  const kotlin = build(dir, 'src/App.tsx', 'compose')
  return { dir, swift, kotlin, ios: file(swift, 'App.swift'), android: file(kotlin, 'App.kt') }
}

const refused = (view: string, before = '') => messages(both(view, before).swift)

const screen = (inside: string) => `    <View style={styles.screen}>
      <Pressable onPress={() => setOpen(true)}><Text>Open</Text></Pressable>
${inside}
    </View>`

describe('the Modal of React Native', { timeout: 30_000 }, () => {
  it('shows what it holds over the whole screen while it is visible, and takes no room where it is written', () => {
    const { swift, kotlin, ios, android } = both(
      screen(`      <Modal visible={open} onRequestClose={() => setOpen(false)}>
        <View style={styles.screen}><Text>Inside</Text></View>
      </Modal>`),
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toMatch(/\.overlay \{\n\s+MvCover\(open: `open`\) \{\n\s+VStack\(spacing: 0\) \{/)
    expect(ios).toContain('Text(verbatim: "Inside")')
    expect(file(swift, 'MvCover.swift')).toContain('fullScreenCover(isPresented: presented')
    expect(android).toMatch(
      /MvCover\(__mvState\.open, clear = false, arrives = "none", dismiss = mvDismiss@\{\n\s+__mvState\.open = false\n\s+\}\) \{\n\s+Column\(Modifier\.fillMaxSize\(\)/,
    )
    expect(file(kotlin, 'Cover.kt')).toContain('internal fun MvCover(')
    expect(file(kotlin, 'Cover.kt')).toContain('FLAG_DIM_BEHIND')
  })

  it('lets what is under it show where it is transparent, and comes and goes as its animationType says', () => {
    const { swift, kotlin, ios, android } = both(
      screen(`      <Modal visible={open} transparent animationType="fade">
        <View style={styles.backdrop}><Text>Sure?</Text></View>
      </Modal>
      <Modal visible={picked !== null} animationType="slide" statusBarTranslucent>
        <Text>Picked</Text>
      </Modal>`),
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toContain('MvCover(open: `open`, clear: true, arrives: .fade) {')
    expect(ios).toContain('MvCover(open: (picked != nil), arrives: .slide) {')
    expect(android).toContain('MvCover(__mvState.open, clear = true, arrives = "fade", dismiss')
    expect(android).toContain(
      'MvCover((__mvState.picked != null), clear = false, arrives = "slide", dismiss',
    )
  })

  it('is open for as long as it is written when it has no visible, as one that a condition shows', () => {
    const { swift, kotlin, ios, android } = both(
      screen(`      {picked !== null && (
        <Modal transparent onRequestClose={() => setPicked(null)}>
          <Pressable style={styles.backdrop} onPress={() => setPicked(null)}>
            <Text>{picked}</Text>
          </Pressable>
        </Modal>
      )}`),
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toMatch(/if \(picked != nil\) \{\n\s+MvCover\(open: true, clear: true\) \{/)
    expect(android).toMatch(/MvCover\(true, clear = true, arrives = "none", dismiss = mvDismiss@\{/)
  })

  it('lays its children as a column that fills the screen, with what is absolute over it', () => {
    const { swift, kotlin, ios, android } = both(
      screen(`      <Modal visible={open}>
        <Text>One</Text>
        <Text>Two</Text>
        <Pressable style={styles.close} onPress={() => setOpen(false)}><Text>X</Text></Pressable>
      </Modal>`),
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toMatch(
      /Text\(verbatim: "Two"\)\n(?:\s+\.[^\n]+\n)+\s+\}\n\s+\.frame\(maxWidth: \.infinity, maxHeight: \.infinity, alignment: \.top\)\n\s+\.overlay \{\n\s+MvPinned\(top: MvInset\(points: 16\), trailing: MvInset\(points: 16\)\) \{/,
    )
    expect(android).toContain(
      'MvPinned(MvPin(top = MvInset(points = (16).dp), end = MvInset(points = (16).dp)))',
    )
  })

  it('is the root of a component, whatever room the component is shown in', () => {
    const { swift, kotlin, ios } = both(
      `    <View style={styles.screen}>
      <Ask shown={open} onClose={() => setOpen(false)} />
      <View style={styles.row}>
        <Text>Row</Text>
        <Ask shown={picked !== null} onClose={() => setPicked(null)} />
      </View>
    </View>`,
      `function Ask({ shown, onClose }: { shown: boolean; onClose: () => void }) {
  return (
    <Modal visible={shown} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text>Sure?</Text>
          <View style={styles.row}>
            <Pressable onPress={onClose}><Text>No</Text></Pressable>
            <Pressable onPress={onClose}><Text>Yes</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}
`,
    )
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(file(swift, 'Ask.swift')).toContain(
      'MvCover(open: shown, clear: true, arrives: .fade) {',
    )
    expect(file(kotlin, 'Ask.kt')).toContain(
      'dismiss = mvDismiss@{\n        __mvState.onClose()\n    }) {',
    )
    expect(ios).toMatch(/\.overlay \{\n\s+Ask\(\n\s+shown: `open`,/)
  })

  it('keeps a row of buttons as tall as the tallest of them in a box that is only as tall as what it holds', () => {
    const { ios, android } = both(
      screen(`      <Modal visible={open} transparent>
        <View style={styles.backdrop}>
          <View style={styles.dialog}>
            <Text>Sure?</Text>
            <View style={styles.row}>
              <Pressable onPress={() => setOpen(false)}><Text>No</Text></Pressable>
              <Pressable onPress={() => setOpen(false)}><Text>Yes</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>`),
    )
    expect(ios).toMatch(
      /\.buttonStyle\(MvPressStyle\(\)\)\n\s+\}\n\s+\.fixedSize\(horizontal: false, vertical: true\)\n\s+\.frame\(maxWidth: \.infinity, alignment: \.trailing\)/,
    )
    expect(android).toContain('Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), ')
    expect(android).toContain('MvPressable(Modifier.fillMaxHeight(), ')
  })

  it('takes Modals written beside the View that a component returns', () => {
    const { swift, kotlin, ios } = both(`    <>
      <View style={styles.screen}><Text>Home</Text></View>
      <Modal visible={open}><Text>One</Text></Modal>
      {picked !== null && <Modal transparent><Text>Two</Text></Modal>}
    </>`)
    expect(messages(swift)).toEqual([])
    expect(messages(kotlin)).toEqual([])
    expect(ios).toMatch(/\.overlay \{\n\s+MvCover\(open: `open`\) \{/)
    expect(ios).toMatch(/if \(picked != nil\) \{\n\s+MvCover\(open: true, clear: true\) \{/)
    expect(
      refused(
        `    <>
      <Home />
      <Modal visible={open}><Text>One</Text></Modal>
    </>`,
        'function Home() {\n  return <Text>Home</Text>\n}\n',
      ),
    ).toContain(
      'A component returns one root view: a Modal can be written beside it when it is a View',
    )
  })

  it('refuses a sheet, what it does not tell and what is not written out', () => {
    expect(
      refused(
        screen(`      <Modal visible={open} presentationStyle="pageSheet"><Text>A</Text></Modal>`),
      ),
    ).toEqual([
      'presentationStyle="pageSheet" is not supported yet: a Modal is shown over the whole screen',
    ])
    expect(
      refused(
        screen(
          `      <Modal visible={open} onShow={() => {}} onDismiss={() => {}}><Text>A</Text></Modal>`,
        ),
      ),
    ).toEqual(['onShow is not supported on Modal yet', 'onDismiss is not supported on Modal yet'])
    expect(
      refused(
        screen(`      <Modal visible={open} transparent={name === ''}><Text>A</Text></Modal>`),
      ),
    ).toEqual(['transparent has to be written out for now'])
    expect(
      refused(
        screen(
          `      <Modal visible={open} animationType={open ? 'fade' : 'none'}><Text>A</Text></Modal>`,
        ),
      ),
    ).toEqual(['animationType has to be written out for now'])
  })

  it.runIf(hasSwift)(
    'generates Swift that the compiler takes, for a phone and for a Mac',
    { timeout: 120_000 },
    () => {
      const { dir, swift } = both(
        screen(`      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.dialog}>
            <TextInput value={name} onChangeText={setName} placeholder="Name" />
            <Pressable onPress={() => setOpen(false)}><Text>Done</Text></Pressable>
          </View>
        </View>
      </Modal>
      {picked !== null && <Modal animationType="slide"><Text>{picked}</Text></Modal>}`),
      )
      expect(messages(swift)).toEqual([])
      expect(check(dir, swift)).toBe('')
      const mac = build(dir, 'src/App.tsx', 'swiftui', 'desktop')
      expect(messages(mac)).toEqual([])
      expect(check(dir, mac, 'desktop')).toBe('')
    },
  )
})
