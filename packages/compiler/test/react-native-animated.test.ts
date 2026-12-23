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

const app = (
  hooks: string,
  view: string,
  before = '',
) => `import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text, View, useAnimatedValue } from 'react-native'
${before}
export default function App() {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
${hooks}
  return (
    <View>
${view}
      <Pressable onPress={() => setOpen(!open)}><Text>Toggle {count}</Text></Pressable>
    </View>
  )
}
`

const both = (hooks: string, view: string, before = '') => {
  const dir = project({ 'src/App.tsx': app(hooks, view, before) })
  const swift = build(dir, 'src/App.tsx', 'swiftui')
  const kotlin = build(dir, 'src/App.tsx', 'compose')
  return { dir, swift, kotlin, ios: file(swift, 'App.swift'), android: file(kotlin, 'App.kt') }
}

const taken = (hooks: string, view: string, before = '') => {
  const made = both(hooks, view, before)
  expect(messages(made.swift)).toEqual([])
  expect(messages(made.kotlin)).toEqual([])
  return made
}

const refused = (hooks: string, view: string, before = '') =>
  messages(both(hooks, view, before).swift)

const A = '  const a = useRef(new Animated.Value(0)).current'
const AB = `${A}\n  const b = useRef(new Animated.Value(0)).current`
const SHOWN = '      <Animated.View style={{ opacity: a }} />'
const timing = (value: string, config = '') =>
  `Animated.timing(${value}, { toValue: 1, ${config}useNativeDriver: true })`
const spring = (config = '') => `Animated.spring(a, { toValue: 1, ${config}useNativeDriver: true })`
const press = (name: string) =>
  `      <Pressable onPress={${name}}><Text>${name}</Text></Pressable>`
const EASE = 'MvEasing(.bezier(0.42, 0, 1, 1), .both)'
const EASE_KT = 'MvEasing.inOut(MvEasing.bezier(0.42, 0.0, 1.0, 1.0))'

/** The lines of a function that was generated, without what they are indented by. */
const body = (source: string, name: string) => {
  const lines = source.split('\n')
  const at = lines.findIndex((line) => new RegExp(`\\bfunc? ${name}\\(`).test(line))
  const indent = lines[at]!.search(/\S/)
  const length = lines
    .slice(at + 1)
    .findIndex((line) => line.search(/\S/) === indent && line.trim() === '}')
  return lines.slice(at + 1, at + 1 + length).map((line) => line.trim())
}

describe('the numbers that Animated of React Native moves', () => {
  it('keeps an Animated.Value as a number of its component, in each way it is kept', () => {
    const { swift, kotlin, ios, android } = taken(
      `${A}
  const b = useRef(new Animated.Value(1))
  const [c] = useState(new Animated.Value(2))
  const [d] = useState(() => new Animated.Value(3))
  const e = useMemo(() => new Animated.Value(4), [])
  const f = useAnimatedValue(5)
  const go = () =>
    Animated.parallel([${[`a`, `b.current`, `c`, `d`, `e`, `f`].map((each) => timing(each)).join(', ')}]).start()`,
      `      <Animated.View style={{ opacity: a, height: f, transform: [{ translateX: b.current }, { translateY: c }, { scaleX: d }, { scaleY: e }] }} />
${press('go')}`,
    )
    for (const [name, initial] of Object.entries({ a: 0, b: 1, c: 2, d: 3, e: 4, f: 5 })) {
      expect(ios).toContain(`@State private var __mvMotion_${name} = MvMotion(${initial}.0)`)
      expect(ios).toContain(`get { __mvMotion_${name}.value }`)
      expect(android).toContain(`val __mvMotion_${name} = MvMotion(${initial}.0)`)
    }
    expect(ios).toContain('.mvPose { MvPose(opacity: a, x: b, y: c, scaleX: d, scaleY: e) }')
    expect(ios).toContain('.frame(height: CGFloat(max(0, f)), alignment: .top)')
    expect(ios).toContain('.mvMotions(__mvMotions)')
    expect(android).toContain(
      '.mvPose { MvPose(opacity = __mvState.a, x = __mvState.b, y = __mvState.c, scaleX = __mvState.d, scaleY = __mvState.e) }',
    )
    expect(android).toContain('val __mvScope: kotlinx.coroutines.CoroutineScope')
    expect(file(swift, 'MvMotion.swift')).toContain('final class MvMotion {')
    expect(file(kotlin, 'Motion.kt')).toContain('class MvMotion(initial: Double) {')
  })

  it('takes Animated.View, Animated.Text, Animated.Image and Animated.ScrollView as what they are', () => {
    const { ios, android } = taken(
      `${A}
  const go = () => ${timing('a')}.start()`,
      `      <Animated.ScrollView style={{ height: 200 }}>
        <Animated.Text style={{ opacity: a }} onPress={go}>Hello</Animated.Text>
        <Animated.Image source={{ uri: 'https://example.com/a.png' }} style={{ width: 40, height: 40, opacity: a }} />
      </Animated.ScrollView>`,
    )
    expect(ios).toContain('ScrollView {')
    expect(ios).toContain('Text(verbatim: "Hello")')
    expect(ios.match(/\.mvPose \{ MvPose\(opacity: a\) \}/g)).toHaveLength(2)
    expect(android).toContain('BasicText("Hello"')
    expect(android).toMatch(
      /MvPicture\("https:\/\/example\.com\/a\.png".*\.mvPose \{ MvPose\(opacity = __mvState\.a\) \}/,
    )
  })

  it('keeps a number that nothing moves as a plain one, which setValue changes', () => {
    const { ios, android } = taken(
      `${A}
  const half = () => a.setValue(0.5)`,
      `${SHOWN}\n${press('half')}`,
    )
    expect(ios).toContain('@State private var a: Double = 0.0')
    expect(ios).not.toContain('MvMotion')
    expect(ios).toContain('.mvPose { MvPose(opacity: a) }')
    expect(body(ios, 'half')).toEqual(['a = 0.5'])
    expect(android).toContain('var a: Double by mutableStateOf(0.0)')
    expect(body(android, 'half')).toEqual(['this.a = 0.5'])
  })

  it('reads what a custom hook keeps and starts', () => {
    const { ios, android } = taken(
      '  const { fade, show } = useFade()',
      `      <Animated.View style={{ opacity: fade }} />\n${press('show')}`,
      `function useFade() {
  const fade = useRef(new Animated.Value(0)).current
  const show = () => ${timing('fade')}.start()
  return { fade, show }
}`,
    )
    expect(ios).toContain('@State private var __mvMotion_fade = MvMotion(0.0)')
    expect(body(ios, 'show')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      `try await __mvMotion_fade.move(to: 1.0, .tween(500, ${EASE}))`,
      '}',
    ])
    expect(android).toContain(`this.__mvMotion_fade.move(1.0, MvTween(500.0, ${EASE_KT}))`)
  })
})

describe('Animated.timing', () => {
  it('moves a number over half a second, eased in and out, unless its config says otherwise', () => {
    const { ios, android } = taken(
      `${A}
  const plain = () => ${timing('a')}.start()
  const timed = () => ${timing('a', 'duration: count * 100, ')}.start()
  const late = () => ${timing('a', 'duration: 300, delay: 120, isInteraction: false, ')}.start()`,
      `${SHOWN}\n${press('plain')}\n      <Pressable onPress={timed}><Text>timed</Text></Pressable>\n${press('late')}`,
    )
    expect(body(ios, 'plain')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      `try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))`,
      '}',
    ])
    expect(body(ios, 'timed')[1]).toBe(
      `try await __mvMotion_a.move(to: 1.0, .tween(Double(render_count * 100), ${EASE}))`,
    )
    expect(body(ios, 'late').slice(1, 3)).toEqual([
      'try await __mvMotion_a.move(to: a, .tween(120, MvEasing(.linear)))',
      `try await __mvMotion_a.move(to: 1.0, .tween(300, ${EASE}))`,
    ])
    expect(body(android, 'plain')).toEqual([
      'MvMotion.run(',
      'this.__mvScope,',
      'work = {',
      `this.__mvMotion_a.move(1.0, MvTween(500.0, ${EASE_KT}))`,
      '},',
      ')',
    ])
    expect(body(android, 'late').slice(3, 5)).toEqual([
      'this.__mvMotion_a.move(this.a, MvTween(120.0, MvEasing.linear))',
      `this.__mvMotion_a.move(1.0, MvTween(300.0, ${EASE_KT}))`,
    ])
  })

  it.each([
    ['Easing.linear', 'MvEasing(.linear)', 'MvEasing.linear'],
    ['Easing.ease', 'MvEasing(.bezier(0.42, 0, 1, 1))', 'MvEasing.bezier(0.42, 0.0, 1.0, 1.0)'],
    ['Easing.quad', 'MvEasing(.power(2))', 'MvEasing.power(2.0)'],
    ['Easing.cubic', 'MvEasing(.power(3))', 'MvEasing.power(3.0)'],
    ['Easing.poly(4)', 'MvEasing(.power(4))', 'MvEasing.power(4.0)'],
    ['Easing.sin', 'MvEasing(.sine)', 'MvEasing.sine'],
    ['Easing.circle', 'MvEasing(.circle)', 'MvEasing.circle'],
    ['Easing.exp', 'MvEasing(.exponential)', 'MvEasing.exponential'],
    ['Easing.bounce', 'MvEasing(.bounce)', 'MvEasing.bounce'],
    ['Easing.elastic(2)', 'MvEasing(.elastic(2))', 'MvEasing.elastic(2.0)'],
    ['Easing.back(1.5)', 'MvEasing(.back(1.5))', 'MvEasing.back(1.5)'],
    [
      'Easing.bezier(0.2, 0, 0, 1)',
      'MvEasing(.bezier(0.2, 0, 0, 1))',
      'MvEasing.bezier(0.2, 0.0, 0.0, 1.0)',
    ],
    ['Easing.in(Easing.quad)', 'MvEasing(.power(2))', 'MvEasing.power(2.0)'],
    [
      'Easing.out(Easing.cubic)',
      'MvEasing(.power(3), .backward)',
      'MvEasing.out(MvEasing.power(3.0))',
    ],
    ['Easing.inOut(Easing.sin)', 'MvEasing(.sine, .both)', 'MvEasing.inOut(MvEasing.sine)'],
    [
      'Easing.out(Easing.back(2))',
      'MvEasing(.back(2), .backward)',
      'MvEasing.out(MvEasing.back(2.0))',
    ],
  ])('eases as %s says', (easing, swift, kotlin) => {
    const { ios, android } = taken(
      `${A}\n  const go = () => ${timing('a', `easing: ${easing}, `)}.start()`,
      `${SHOWN}\n${press('go')}`,
    )
    expect(ios).toContain(`.move(to: 1.0, .tween(500, ${swift}))`)
    expect(android).toContain(`.move(1.0, MvTween(500.0, ${kotlin}))`)
  })
})

describe('Animated.spring', () => {
  it.each([
    ['', 230.2, 22, 1],
    ['tension: 100, friction: 10, ', 447.4, 31, 1],
    ['stiffness: 180, damping: 12, mass: 2, ', 180, 12, 2],
    ['bounciness: 0, speed: 20, ', 512.0276470588235, 45.00969325582765, 1],
    ['bounciness: 12, speed: 8, ', 257.1370588235294, 16.85903567538169, 1],
  ])(
    'gives the spring of { %s} its stiffness, damping and mass',
    (config, stiffness, damping, mass) => {
      const { ios, android } = taken(
        `${A}\n  const go = () => ${spring(config)}.start()`,
        `${SHOWN}\n${press('go')}`,
      )
      expect(ios).toContain(
        `.move(to: 1.0, .spring(stiffness: ${stiffness}, damping: ${damping}, mass: ${mass}, velocity: 0, clamped: false))`,
      )
      const decimal = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`)
      expect(android).toContain(
        `.move(1.0, MvSpring(${decimal(stiffness)}, ${decimal(damping)}, ${decimal(mass)}, 0.0, false))`,
      )
    },
  )

  it('starts at a velocity, stops where it would overshoot, and waits for its delay', () => {
    const { ios, android } = taken(
      `${A}
  const go = () =>
    Animated.spring(a, { toValue: count, velocity: 3, overshootClamping: true, delay: 80, useNativeDriver: true }).start()`,
      `${SHOWN}\n      <Pressable onPress={go}><Text>go</Text></Pressable>`,
    )
    expect(body(ios, 'go').slice(1, 3)).toEqual([
      'try await __mvMotion_a.move(to: a, .tween(80, MvEasing(.linear)))',
      'try await __mvMotion_a.move(to: Double(render_count), .spring(stiffness: 230.2, damping: 22, mass: 1, velocity: 3, clamped: true))',
    ])
    expect(android).toContain(
      'this.__mvMotion_a.move(render_count.toDouble(), MvSpring(230.2, 22.0, 1.0, 3.0, true))',
    )
  })
})

describe('what a view shows of a number that is moved', () => {
  const moved = (hooks: string, view: string, before = '') =>
    taken(
      `${A}\n${hooks}\n  const go = () => ${timing('a')}.start()`,
      `${view}\n${press('go')}`,
      before,
    )

  it('maps it with interpolate, line by line between the numbers it is given', () => {
    const { ios, android } = moved(
      `  const up = a.interpolate({ inputRange: [0, 1], outputRange: [20, 0] })
  const held = a.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0], extrapolate: 'clamp' })
  const left = a.interpolate({ inputRange: [0, 1], outputRange: [0, 100], extrapolateLeft: 'clamp' })
  const same = a.interpolate({ inputRange: [0, 1], outputRange: [0, 10], extrapolateRight: 'identity' })`,
      `      <Animated.View style={{ opacity: held, height: left, transform: [{ translateY: up }, { translateX: same }] }} />`,
    )
    expect(ios).toContain(
      '.mvPose { MvPose(opacity: a < 0.0 ? 0.0 : (a > 1.0 ? 0.0 : (a <= 0.5 ? a * 2.0 : 1.0 + (a - 0.5) * -2.0)), x: a > 1.0 ? a : a * 10.0, y: 20.0 + a * -20.0) }',
    )
    expect(ios).toContain(
      '.frame(height: CGFloat(max(0, a < 0.0 ? 0.0 : a * 100.0)), alignment: .top)',
    )
    expect(android).toContain('y = (20.0 + (__mvState.a * -20.0))')
    expect(android).toContain(
      'x = (if ((__mvState.a > 1.0)) __mvState.a else (__mvState.a * 10.0))',
    )
  })

  it('turns a view by the angles that interpolate gives, in degrees or in radians', () => {
    const { ios, android } = moved(
      `  const turn = a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  const half = a.interpolate({ inputRange: [0, 1], outputRange: ['0rad', '3.141592653589793rad'] })`,
      `      <Animated.View style={{ transform: [{ rotate: turn }] }} />
      <Animated.View style={{ transform: [{ rotateZ: half }, { scale: Animated.add(1, Animated.multiply(a, 0.5)) }] }} />
      <Animated.View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />`,
    )
    expect(ios).toContain('.mvPose { MvPose(rotation: a * 360.0) }')
    expect(ios).toContain(
      '.mvPose { MvPose(scaleX: 1.0 + a * 0.5, scaleY: 1.0 + a * 0.5, rotation: a * 180.0) }',
    )
    expect(ios).toContain('.mvPose { MvPose(rotation: Double(`open` ? 90 : 0)) }')
    expect(android).toContain('.mvPose { MvPose(rotation = (__mvState.a * 360.0)) }')
  })

  it('works out Animated.add, subtract, multiply, divide and modulo where they are read', () => {
    const { ios } = moved(
      '',
      `      <Animated.View style={{ opacity: Animated.subtract(1, a), transform: [{ translateX: Animated.divide(a, 2) }, { translateY: Animated.modulo(Animated.multiply(a, 10), 3) }] }} />`,
    )
    expect(ios).toMatch(/MvPose\(opacity: 1\.0 - a, x: a \/ 2\.0, y: .*a \* 10\.0.*3\.0.*\) \}/)
  })

  it('scales, then turns, then moves a view, whatever a later style of it says', () => {
    const { ios, android } = moved(
      '',
      `      <Animated.View style={[styles.box, { opacity: a, transform: [{ translateY: a }, { rotate: '45deg' }, { scale: 2 }] }, open && { transform: [{ scale: 1.5 }] }]} />
      <View style={styles.small} />`,
      'const styles = StyleSheet.create({ box: { width: 40, height: 40 }, small: { transform: [{ scale: 0.5 }] } })',
    )
    expect(ios).toContain(
      '.mvPose { MvPose(opacity: a, y: `open` ? 0.0 : a, scaleX: `open` ? 1.5 : 2.0, scaleY: `open` ? 1.5 : 2.0, rotation: Double(`open` ? 0 : 45)) }',
    )
    expect(ios).toContain('.scaleEffect(x: 0.5, y: 0.5)')
    expect(android).toContain('opacity = __mvState.a')
  })
})

describe('the animations that Animated composes', () => {
  it('runs a sequence in order, a parallel at once, a stagger a while apart, and waits in a delay', () => {
    const { ios, android } = taken(
      `${AB}
  const go = () =>
    Animated.sequence([
      Animated.parallel([${timing('a')}, ${timing('b')}]),
      Animated.delay(400),
      Animated.stagger(60, [${timing('a', 'duration: 100, ')}, ${timing('b', 'duration: 100, ')}]),
    ]).start()`,
      `      <Animated.View style={{ opacity: a, transform: [{ scale: b }] }} />\n${press('go')}`,
    )
    expect(body(ios, 'go')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      'try await MvMotion.atOnce([',
      '{',
      `try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))`,
      '},',
      '{',
      `try await __mvMotion_b.move(to: 1.0, .tween(500, ${EASE}))`,
      '},',
      '])',
      'try await MvMotion.wait(400, heeding: [__mvMotion_a])',
      'try await MvMotion.atOnce([',
      '{',
      `try await __mvMotion_a.move(to: 1.0, .tween(100, ${EASE}))`,
      '},',
      '{',
      'try await MvMotion.wait(60, heeding: [__mvMotion_b])',
      `try await __mvMotion_b.move(to: 1.0, .tween(100, ${EASE}))`,
      '},',
      '])',
      '}',
    ])
    expect(body(android, 'go')).toEqual([
      'MvMotion.run(',
      'this.__mvScope,',
      'work = {',
      'MvMotion.atOnce(',
      '{',
      `this.__mvMotion_a.move(1.0, MvTween(500.0, ${EASE_KT}))`,
      '},',
      '{',
      `this.__mvMotion_b.move(1.0, MvTween(500.0, ${EASE_KT}))`,
      '},',
      ')',
      'MvMotion.wait(400.0, this.__mvMotion_a)',
      'MvMotion.atOnce(',
      '{',
      `this.__mvMotion_a.move(1.0, MvTween(100.0, ${EASE_KT}))`,
      '},',
      '{',
      'MvMotion.wait(60.0, this.__mvMotion_b)',
      `this.__mvMotion_b.move(1.0, MvTween(100.0, ${EASE_KT}))`,
      '},',
      ')',
      '},',
      ')',
    ])
  })

  it('goes round a loop for ever or as often as it says, from where its numbers started', () => {
    const { ios, android } = taken(
      `${AB}
  const pulse = Animated.loop(${timing('b', 'duration: 700, ')})
  const start = () => pulse.start()
  const thrice = () => {
    const turns = Animated.loop(Animated.sequence([${timing('a')}, Animated.delay(100)]), { iterations: 3 })
    turns.start()
  }
  const once = () => Animated.loop(${timing('a')}, { iterations: 2, resetBeforeIteration: false }).start()`,
      `      <Animated.View style={{ opacity: a, transform: [{ scale: b }] }} />\n${press('start')}\n${press('thrice')}\n${press('once')}`,
    )
    expect(body(ios, 'start')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      'while true {',
      '__mvMotion_b.still()',
      'b = 0.0',
      `try await __mvMotion_b.move(to: 1.0, .tween(700, ${EASE}))`,
      '}',
      '}',
    ])
    expect(body(ios, 'thrice')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      'do {',
      'var mvTurn = 0',
      'while mvTurn < 3 {',
      '__mvMotion_a.still()',
      'a = 0.0',
      `try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))`,
      'try await MvMotion.wait(100, heeding: [__mvMotion_a])',
      'mvTurn += 1',
      '}',
      '}',
      '}',
    ])
    expect(body(ios, 'once')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      'do {',
      'var mvTurn = 0',
      'while mvTurn < 2 {',
      `try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))`,
      'mvTurn += 1',
      '}',
      '}',
      '}',
    ])
    expect(body(android, 'start')).toEqual([
      'MvMotion.run(',
      'this.__mvScope,',
      'work = {',
      'while (true) {',
      'this.__mvMotion_b.still()',
      'this.b = 0.0',
      `this.__mvMotion_b.move(1.0, MvTween(700.0, ${EASE_KT}))`,
      '}',
      '},',
      ')',
    ])
  })

  it('tells what start is given whether the animation got to its end', () => {
    const { ios, android } = taken(
      `${A}
  const done = () => setOpen(false)
  const told = () => ${timing('a')}.start(({ finished }) => {
    if (finished) setCount(count + 1)
  })
  const plain = () => ${timing('a')}.start(() => setOpen(true))
  const named = () => ${timing('a')}.start(done)`,
      `${SHOWN}\n      <Pressable onPress={told}><Text>told</Text></Pressable>\n${press('plain')}\n${press('named')}`,
    )
    expect(body(ios, 'told')).toEqual([
      'MvMotion.run(in: __mvMotions) {',
      `try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))`,
      '} ended: { finished in',
      'if finished {',
      'count = render_count + 1',
      '}',
      '}',
    ])
    expect(body(ios, 'plain').slice(2)).toEqual(['} ended: { _ in', '`open` = true', '}'])
    expect(body(ios, 'named').slice(2)).toEqual(['} ended: { _ in', 'done()', '}'])
    expect(body(android, 'told').slice(4)).toEqual([
      '},',
      'ended = mvEnded@{ finished ->',
      'if (finished) {',
      'this.count = (render_count + 1L)',
      '}',
      '},',
      ')',
    ])
  })

  it('stills the numbers of what is stopped, and puts a number where setValue and the resets say', () => {
    const { ios, android } = taken(
      `${AB}
  const pulse = Animated.loop(Animated.parallel([${timing('a')}, ${timing('b')}]))
  const start = () => pulse.start()
  const stop = () => pulse.stop()
  const put = () => a.setValue(0.5)
  const halt = () => b.stopAnimation()
  const back = () => a.resetAnimation()
  const again = () => pulse.reset()`,
      `      <Animated.View style={{ opacity: a, transform: [{ scale: b }] }} />\n${['start', 'stop', 'put', 'halt', 'back', 'again'].map(press).join('\n')}`,
    )
    expect(body(ios, 'stop')).toEqual(['__mvMotion_a.still()', '__mvMotion_b.still()'])
    expect(body(ios, 'put')).toEqual(['__mvMotion_a.still()', 'a = 0.5'])
    expect(body(ios, 'halt')).toEqual(['__mvMotion_b.still()'])
    expect(body(ios, 'back')).toEqual(['__mvMotion_a.still()', 'a = 0.0'])
    expect(body(ios, 'again')).toEqual([
      '__mvMotion_a.still()',
      '__mvMotion_b.still()',
      'a = 0.0',
      'b = 0.0',
    ])
    expect(body(android, 'stop')).toEqual([
      'this.__mvMotion_a.still()',
      'this.__mvMotion_b.still()',
    ])
    expect(body(android, 'put')).toEqual(['this.__mvMotion_a.still()', 'this.a = 0.5'])
  })
})

describe('the effects that start animations', () => {
  it('starts one as its component is shown, and ends it as the component leaves', () => {
    const { ios, android } = taken(
      `${A}
  useEffect(() => {
    const loop = Animated.loop(${timing('a')})
    loop.start()
    return () => loop.stop()
  }, [])`,
      SHOWN,
    )
    expect(ios).toContain(`        .mvMotions(__mvMotions)
        .onChange(of: [true] as [AnyHashable], initial: true) {
            MvMotion.run(in: __mvMotions) {
                while true {
                    __mvMotion_a.still()
                    a = 0.0
                    try await __mvMotion_a.move(to: 1.0, .tween(500, ${EASE}))
                }
            }
        }`)
    expect(android).toContain(`    LaunchedEffect(__mvWatch0_0) {
        __mvState.__mvWatch0()
    }`)
    expect(body(android, '__mvWatch0').slice(3, 7)).toEqual([
      'while (true) {',
      'this.__mvMotion_a.still()',
      'this.a = 0.0',
      `this.__mvMotion_a.move(1.0, MvTween(500.0, ${EASE_KT}))`,
    ])
  })

  it('stops what an effect cleans up before the effect runs again', () => {
    const { ios, android } = taken(
      `${AB}
  useEffect(() => {
    const move = Animated.spring(b, { toValue: open ? 1 : 0, useNativeDriver: true })
    move.start()
    return () => move.stop()
  }, [open, b])
  useEffect(() => {
    ${timing('a', 'duration: 200, ')}.start()
    return () => {
      a.stopAnimation()
    }
  }, [count])`,
      `      <Animated.View style={{ opacity: a, transform: [{ translateX: b }] }} />`,
    )
    expect(ios).toContain(`        .onChange(of: [\`open\`] as [AnyHashable], initial: true) {
            __mvMotion_b.still()
            MvMotion.run(in: __mvMotions) {
                try await __mvMotion_b.move(to: Double(render_open ? 1 : 0), .spring(stiffness: 230.2, damping: 22, mass: 1, velocity: 0, clamped: false))
            }
        }
        .onChange(of: [count] as [AnyHashable], initial: true) {
            __mvMotion_a.still()
            MvMotion.run(in: __mvMotions) {
                try await __mvMotion_a.move(to: 1.0, .tween(200, ${EASE}))
            }
        }`)
    expect(body(android, '__mvWatch0')[0]).toBe('this.__mvMotion_b.still()')
    expect(body(android, '__mvWatch1')[0]).toBe('this.__mvMotion_a.still()')
  })

  it('refuses a cleanup that does anything else', () => {
    expect(
      refused(
        `${A}
  useEffect(() => {
    ${timing('a')}.start()
    return () => setCount(0)
  }, [open])`,
        SHOWN,
      ),
    ).toEqual([
      'An effect cleans up by stopping its animations, or its timers in an effect that runs once: [] as its dependencies. Other cleanups are not supported yet.',
    ])
  })
})

describe('what Animated is refused for', () => {
  const go = (animation: string) => `${A}\n  const go = () => ${animation}.start()`
  const shown = `${SHOWN}\n${press('go')}`

  it.each([
    [
      'an Animated.Value that is not kept',
      '  const a = new Animated.Value(0)',
      SHOWN,
      'Keep an Animated.Value for as long as its component is shown, as useRef(new Animated.Value(0)).current',
    ],
    [
      'a list of them',
      '  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current',
      '      <Animated.View style={{ opacity: dots[0] }} />',
      'Keep each Animated.Value by itself, as useRef(new Animated.Value(0)).current: a list or an object of them is not supported yet',
    ],
    [
      'a number that is moved where it is not shown',
      `${A}\n  const go = () => {\n    if (a) setOpen(true)\n  }`,
      `${SHOWN}\n${press('go')}`,
      'A number that Animated moves is read in the style of the view it moves, for now',
    ],
    [
      'Animated.ValueXY',
      `${A}\n  const pan = useRef(new Animated.ValueXY()).current`,
      SHOWN,
      'Animated.ValueXY is not supported yet: move each number with an Animated.Value of its own',
    ],
    [
      'Animated.event',
      `${A}\n  const follow = Animated.event([{ nativeEvent: { contentOffset: { y: a } } }], { useNativeDriver: true })`,
      SHOWN,
      'Animated.event is not supported yet: a number follows an animation for now, not a scroll or a gesture',
    ],
    [
      'Animated.decay',
      go('Animated.decay(a, { velocity: 1, useNativeDriver: true })'),
      shown,
      'Animated.decay is not supported yet',
    ],
    [
      'a number that follows another',
      `${AB}\n  const go = () => Animated.spring(a, { toValue: b, useNativeDriver: true }).start()`,
      shown,
      'toValue is a number: following another Animated.Value is not supported yet',
    ],
    [
      'animations that are not written out',
      go(
        `Animated.parallel([1, 2].map((to) => Animated.timing(a, { toValue: to, useNativeDriver: true })))`,
      ),
      shown,
      'Animated.parallel takes its animations written out in an array, as [first, second]',
    ],
    [
      'animations that do not stop together',
      go(`Animated.parallel([${timing('a')}], { stopTogether: false })`),
      shown,
      'The animations of Animated.parallel stop together, for now',
    ],
    [
      'Easing.step0',
      go(timing('a', 'easing: Easing.step0, ')),
      shown,
      'Easing.step0 is not supported yet',
    ],
    [
      'an easing of its own',
      go(timing('a', 'easing: (t) => t * t, ')),
      shown,
      'easing takes what Easing gives, as Easing.out(Easing.cubic)',
    ],
    [
      'the thresholds of a spring',
      go(spring('restSpeedThreshold: 1, ')),
      shown,
      'restSpeedThreshold is not supported in Animated.spring yet',
    ],
    [
      'a listener',
      `${A}\n  useEffect(() => {\n    a.addListener(({ value }) => setOpen(value > 0.5))\n  }, [])`,
      SHOWN,
      'addListener is not supported yet: a number that is moved is read where a view shows it',
    ],
    [
      'colours from interpolate',
      `${A}\n  const tint = a.interpolate({ inputRange: [0, 1], outputRange: ['#ff0000', '#00ff00'] })`,
      '      <Animated.View style={{ backgroundColor: tint }} />',
      `interpolate gives numbers and angles for now, as 100 and '45deg', and "#ff0000" is neither`,
    ],
    [
      'a turn in depth',
      A,
      `      <Animated.View style={{ opacity: a, transform: [{ rotateX: '45deg' }] }} />`,
      'transform takes translateX, translateY, scale, scaleX, scaleY and rotate for now, and rotateX is none of them',
    ],
    [
      'a move after a turn',
      A,
      `      <Animated.View style={{ transform: [{ rotate: '45deg' }, { translateX: a }] }} />`,
      'translateX comes before rotate in a transform, for now',
    ],
    [
      'a turn after a scale along one side',
      A,
      `      <Animated.View style={{ transform: [{ scaleX: a }, { rotate: '45deg' }] }} />`,
      'rotate comes before scaleX and scaleY in a transform, for now',
    ],
    [
      'a number that starts at what is not known beforehand',
      '  const a = useRef(new Animated.Value(open ? 1 : 0)).current',
      SHOWN,
      'Initial state needs a constant value',
    ],
  ])('refuses %s', (_, hooks, view, message) => {
    expect(refused(hooks, view)).toEqual([message])
  })

  it('refuses Animated.createAnimatedComponent where a file calls it', () => {
    expect(refused(A, SHOWN, 'const Bouncy = Animated.createAnimatedComponent(Pressable)')).toEqual(
      [
        'Animated.createAnimatedComponent is not supported yet: Animated.View, Animated.Text, Animated.Image, Animated.ScrollView and Animated.FlatList take the numbers that are moved',
      ],
    )
  })

  it('refuses a loop that waits for nothing', () => {
    expect(refused(go('Animated.loop(Animated.sequence([]))'), shown)).toHaveLength(1)
  })
})

describe('the code that Animated generates', () => {
  it.runIf(hasSwift)(
    'is Swift that the compiler takes, for a phone and for a Mac',
    { timeout: 180_000 },
    () => {
      const { dir, swift } = taken(
        `${AB}
  const turn = a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  const pulse = Animated.loop(Animated.sequence([${timing('b', 'easing: Easing.out(Easing.back(1.5)), ')}, Animated.delay(200)]), { iterations: 3 })
  useEffect(() => {
    const loop = Animated.loop(${timing('a', 'duration: 900, easing: Easing.linear, ')})
    loop.start()
    return () => loop.stop()
  }, [])
  const go = () =>
    Animated.stagger(80, [
      Animated.spring(b, { toValue: open ? 0 : 1, bounciness: 12, useNativeDriver: true }),
      Animated.parallel([${timing('b', 'delay: 50, ')}]),
    ]).start(({ finished }) => {
      if (finished) setCount(count + 1)
    })
  const stop = () => {
    pulse.stop()
    a.setValue(0)
  }
  const start = () => pulse.start(() => setOpen(false))`,
        `      <Animated.View style={[styles.box, { opacity: b, transform: [{ translateY: Animated.multiply(b, 12) }, { rotate: turn }, { scale: b }] }]} />
      <Animated.Text style={{ opacity: a }}>Hello</Animated.Text>
${['go', 'stop', 'start'].map(press).join('\n')}`,
        "const styles = StyleSheet.create({ box: { width: 40, height: 40, backgroundColor: '#222222' } })",
      )
      expect(check(dir, swift)).toBe('')
      const mac = build(dir, 'src/App.tsx', 'swiftui', 'desktop')
      expect(messages(mac)).toEqual([])
      expect(check(dir, mac, 'desktop')).toBe('')
    },
  )
})
