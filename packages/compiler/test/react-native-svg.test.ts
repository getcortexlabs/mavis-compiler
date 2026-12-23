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

/** react-native-svg, as small as it goes: the types of what an app draws with. */
const PACKAGE: Record<string, string> = {
  'node_modules/react-native-svg/package.json':
    '{ "name": "react-native-svg", "types": "index.d.ts" }',
  'node_modules/react-native-svg/index.d.ts': `import type { ReactElement, ReactNode } from 'react'
type N = number | string
interface Paint {
  fill?: string
  stroke?: string
  strokeWidth?: N
  strokeLinecap?: 'butt' | 'round' | 'square'
  strokeLinejoin?: 'miter' | 'round' | 'bevel'
  strokeDasharray?: string | number[]
  fillOpacity?: N
  strokeOpacity?: N
  fillRule?: 'evenodd' | 'nonzero'
  opacity?: N
  color?: string
  transform?: string
  children?: ReactNode
  onPress?: () => void
}
interface Held { children?: ReactNode }
interface Units { gradientUnits?: 'userSpaceOnUse' | 'objectBoundingBox' }
export interface SvgProps extends Paint {
  width?: N
  height?: N
  viewBox?: string
  preserveAspectRatio?: string
  style?: unknown
  accessibilityLabel?: string
}
export default function Svg(props: SvgProps): ReactElement
export function Path(props: Paint & { d: string }): ReactElement
export function Rect(props: Paint & { x?: N; y?: N; width?: N; height?: N; rx?: N; ry?: N }): ReactElement
export function Circle(props: Paint & { cx?: N; cy?: N; r?: N }): ReactElement
export function Ellipse(props: Paint & { cx?: N; cy?: N; rx?: N; ry?: N }): ReactElement
export function Line(props: Paint & { x1?: N; y1?: N; x2?: N; y2?: N }): ReactElement
export function Polygon(props: Paint & { points: string }): ReactElement
export function Polyline(props: Paint & { points: string }): ReactElement
export function G(props: Paint & { x?: N; y?: N; scale?: N; rotation?: N; origin?: N }): ReactElement
export function Defs(props: Held): ReactElement
export function LinearGradient(props: Held & Units & { id: string; x1?: N; y1?: N; x2?: N; y2?: N }): ReactElement
export function RadialGradient(props: Held & Units & { id: string; cx?: N; cy?: N; r?: N; fx?: N }): ReactElement
export function Stop(props: { offset?: N; stopColor?: string; stopOpacity?: N }): ReactElement
export function Text(props: Paint & { x?: N; y?: N; children?: ReactNode }): ReactElement
`,
}

const IMPORTS = `import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, Polyline, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
`

interface Written {
  /** What the component declares before it returns its JSX. */
  body?: string
  /** What the file declares before the component. */
  before?: string
  files?: Record<string, string>
}

const app = (jsx: string, { body = '', before = '', files = {} }: Written = {}) => ({
  ...PACKAGE,
  ...files,
  'App.tsx': `${IMPORTS}${before}
export default function App() {
  ${body}
  return (
    ${jsx}
  )
}
`,
})

function swift(jsx: string, written?: Written) {
  const dir = project(app(jsx, written))
  const result = build(dir, 'App.tsx', 'swiftui')
  expect(messages(result)).toEqual([])
  return { dir, result, view: file(result, 'App.swift') }
}

function kotlin(jsx: string, written?: Written) {
  const result = build(project(app(jsx, written)), 'App.tsx', 'compose')
  expect(messages(result)).toEqual([])
  return { result, view: file(result, 'App.kt') }
}

const refused = (jsx: string, written?: Written) =>
  messages(build(project(app(jsx, written)), 'App.tsx', 'swiftui'))

const ICON = `<Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M4 12h16" stroke="#336699" strokeWidth={2} strokeLinecap="round" fill="none" />
      <Circle cx={12} cy={12} r={10} />
    </Svg>`

describe('the drawings of a React Native app', { timeout: 30_000 }, () => {
  it('draws the shapes of an Svg in the units of its viewBox', () => {
    const { result, view } = swift(ICON)
    expect(view).toContain(
      'MvVector(box: CGRect(x: 0, y: 0, width: 24, height: 24), fit: .meet) { mvPen in',
    )
    expect(view).toContain(
      'mvPen.path("M4 12h16", MvPaint(stroke: .color(Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255)), width: 2, cap: .round))',
    )
    expect(view).toContain('mvPen.circle(cx: 12, cy: 12, r: 10, MvPaint(fill: .color(.black)))')
    expect(view).toContain('.frame(width: 24, height: 24)')
    expect(file(result, 'MvVector.swift')).toContain('"white": "#ffffff"')
  })

  it('draws them in Compose with what reads their paths and their colors', () => {
    const { result, view } = kotlin(ICON)
    expect(view).toContain(
      '.width(24.dp).height(24.dp), box = mvBox(0f, 0f, 24f, 24f), fit = MvVectorFit.Meet) {',
    )
    expect(view).toContain(
      'path("M4 12h16", MvPaint(stroke = MvInk.Solid(Color(0xFF336699)), width = 2f, cap = androidx.compose.ui.graphics.StrokeCap.Round))',
    )
    expect(view).toContain(
      'circle(cx = 12f, cy = 12f, r = 10f, paint = MvPaint(fill = MvInk.Solid(Color(0xFF000000))))',
    )
    expect(file(result, 'Vector.kt')).toContain('"white" to "#ffffff"')
    expect(file(result, 'Vector.kt')).toContain('package com.example.sample.designsystem')
  })

  it('gives every shape what the drawing and its groups say of them, unless the shape says it', () => {
    const { view } =
      swift(`<Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" color="#336699" strokeWidth={2}>
      <Path d="M1 1" />
      <G strokeLinejoin="round" fill="#ff0000">
        <Path d="M2 2" stroke="none" />
        <Path d="M3 3" fill="none" strokeLinejoin="miter" strokeDasharray="4 2" />
      </G>
    </Svg>`)
    const blue = 'Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255)'
    const red = 'Color(red: 1, green: 0, blue: 0)'
    expect(view).toContain(`mvPen.path("M1 1", MvPaint(stroke: .color(${blue}), width: 2))`)
    expect(view).toContain(
      `mvPen.path("M2 2", MvPaint(fill: .color(${red}), width: 2, join: .round))`,
    )
    expect(view).toContain(
      `mvPen.path("M3 3", MvPaint(stroke: .color(${blue}), width: 2, dash: [4, 2]))`,
    )
    expect(view).not.toContain('mvPen.group')
  })

  it('spreads on a shape the props of a constant, which is no value of the component', () => {
    const { view } = swift(
      `<Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} {...line} />
      <Path d="M7 12l4 4" {...line} strokeWidth={1} />
      <Line x1={0} y1={0} x2={24} y2={24} {...rule} />
    </Svg>`,
      {
        body: `const [size] = useState(24)\n  const [tint] = useState('#336699')\n  const line = { stroke: tint, strokeWidth: size * 0.1, strokeLinecap: 'round' as const, fill: 'none' }`,
        before: `import { rule } from './theme'\n`,
        files: {
          'theme.ts': `export const colors = { muted: '#94A3B8' }\nexport const rule = { stroke: colors.muted, strokeWidth: 1, fill: 'none' }\n`,
        },
      },
    )
    expect(view).toContain(
      'mvPen.circle(cx: 12, cy: 12, r: 10, MvPaint(stroke: .text(tint), width: CGFloat(Double(size) * 0.1), cap: .round))',
    )
    expect(view).toContain(
      'mvPen.path("M7 12l4 4", MvPaint(stroke: .text(tint), width: 1, cap: .round))',
    )
    expect(view).toContain(
      'mvPen.line(x1: 0, y1: 0, x2: 24, y2: 24, MvPaint(stroke: .color(Color(red: 148 / 255, green: 163 / 255, blue: 184 / 255)), width: 1))',
    )
    expect(view).not.toContain('var line')
  })

  it('draws what a list and a condition give, in a box that is worked out as the app runs', () => {
    const jsx = `<Svg width={width} height={120} viewBox={\`0 0 \${width} 120\`}>
      {values.map((value, index) => (
        <Rect key={index} x={index * 20} y={120 - value} width={16} height={value} rx={4} fill={tint} />
      ))}
      {values.length > 3 ? <Circle cx={8} cy={8} r={4} fill="red" /> : <Line x1={0} y1={0} x2={8} y2={8} stroke="red" />}
    </Svg>`
    const written = {
      body: `const [values] = useState<number[]>([10, 40])\n  const [tint] = useState('#336699')\n  const [width] = useState(240)`,
    }
    const { view } = swift(jsx, written)
    expect(view).toContain(
      'MvVector(box: CGRect(x: 0, y: 0, width: CGFloat(width), height: 120), fit: .meet) { mvPen in',
    )
    expect(view).toContain('for (index, value) in (values).enumerated() {')
    expect(view).toContain(
      'mvPen.rect(x: CGFloat(index * 20), y: CGFloat(120 - value), width: 16, height: CGFloat(value), rx: 4, MvPaint(fill: .text(tint)))',
    )
    expect(view).toContain('if values.count > 3 {')
    expect(view).toContain('} else {')
    const compose = kotlin(jsx, written).view
    expect(compose).toContain('.forEachIndexed { __mvIndex, value ->')
    expect(compose).toContain('val index = __mvIndex.toLong()')
    expect(compose).toContain('MvPaint(fill = MvInk.Written(')
  })

  it('fills a shape with a gradient of the drawing, alone or as a condition holds', () => {
    const jsx = `<Svg width={200} height={100}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#336699" />
          <Stop offset="100%" stopColor={tint} stopOpacity={0.5} />
        </LinearGradient>
        <RadialGradient id="sun" cx={100} cy={50} r={40} gradientUnits="userSpaceOnUse">
          <Stop offset={0} stopColor="white" />
          <Stop offset={1} stopColor="white" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#sky)" />
      <Circle cx="50%" cy={50} r={40} fill={on ? 'url(#sun)' : 'none'} stroke={on ? 'white' : tint} />
    </Svg>`
    const written = {
      body: `const [tint] = useState('#336699')\n  const [on] = useState(false)`,
    }
    const { view } = swift(jsx, written)
    const sky =
      '.linear(x1: 0, y1: 0, x2: 0, y2: 1, stops: [MvStop(offset: 0, color: .color(Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255))), MvStop(offset: 1, color: .text(tint), opacity: 0.5)], inShape: true)'
    const sun =
      '.radial(cx: 100, cy: 50, r: 40, stops: [MvStop(offset: 0, color: .color(.white)), MvStop(offset: 1, color: .color(.white), opacity: 0)], inShape: false)'
    expect(view).toContain('MvVector(fit: .meet) { mvPen in')
    expect(view).toContain(
      `mvPen.rect(x: 0, y: 0, width: (1 * mvPen.box.width), height: (1 * mvPen.box.height), MvPaint(fill: ${sky}))`,
    )
    expect(view).toContain(
      `mvPen.circle(cx: (0.5 * mvPen.box.width), cy: 50, r: 40, MvPaint(fill: (on ? ${sun} : nil), stroke: (on ? .color(.white) : .text(tint))))`,
    )
    const compose = kotlin(jsx, written).view
    expect(compose).toContain(
      'MvInk.Linear(0f, 0f, 0f, 1f, listOf(MvStop(0f, MvInk.Solid(Color(0xFF336699))), MvStop(1f, MvInk.Written(',
    )
    expect(compose).toContain('width = (1f * box.width), height = (1f * box.height)')
    expect(compose).toContain(
      'fill = (if (__mvState.on) MvInk.Radial(100f, 50f, 40f, listOf(MvStop(0f, MvInk.Solid(Color(0xFFFFFFFF))), MvStop(1f, MvInk.Solid(Color(0xFFFFFFFF)), 0f)), false) else null)',
    )
  })

  it('fills the room it is given when it is told no size, and stretches or covers when told to', () => {
    const { view } = swift(`<View style={{ flex: 1 }}>
      <Svg preserveAspectRatio="none"><Rect width="100%" height="100%" fill="#336699" /></Svg>
      <Svg width={80} height={40} viewBox="0 0 10 10" preserveAspectRatio="xMidYMid slice" opacity={0.5}><Circle cx={5} cy={5} r={5} /></Svg>
    </View>`)
    expect(view).toContain('MvVector(fit: .stretch) { mvPen in')
    expect(view).toContain(
      'MvVector(box: CGRect(x: 0, y: 0, width: 10, height: 10), fit: .slice) { mvPen in',
    )
    expect(view).toContain('.frame(maxWidth: .infinity, maxHeight: .infinity)')
    expect(view).toContain('.opacity(0.5)')
  })

  it('draws a polygon and a line of points as paths, and moves and turns a group as one', () => {
    const { view } = swift(
      `<Svg width={48} height={48} viewBox="0 0 48 48">
      <G x={24} y={24} rotation={turned ? 45 : 0} origin="2, 3" scale={2} opacity={0.5}>
        <Polygon points="0,-18 6,-4 -6,-4" fillRule="evenodd" />
        <Polyline points={points} fill="none" stroke="black" strokeLinejoin="bevel" strokeLinecap="square" />
        <Ellipse cx={0} cy={0} rx={20} ry={10} fillOpacity={0.2} strokeOpacity={0.4} opacity={0.6} />
      </G>
    </Svg>`,
      {
        body: `const [turned] = useState(false)\n  const [points] = useState('0,0 4,4')`,
      },
    )
    expect(view).toContain(
      'mvPen.group(opacity: 0.5, x: 24, y: 24, scale: 2, rotation: Double(turned ? 45 : 0), originX: 2, originY: 3) { mvPen in',
    )
    expect(view).toContain(
      'mvPen.path("M0,-18 6,-4 -6,-4Z", MvPaint(fill: .color(.black), evenOdd: true))',
    )
    expect(view).toContain(
      'mvPen.path("M\\(points)", MvPaint(stroke: .color(.black), cap: .square, join: .bevel))',
    )
    expect(view).toContain(
      'mvPen.ellipse(cx: 0, cy: 0, rx: 20, ry: 10, MvPaint(fill: .color(.black), opacity: 0.6, fillOpacity: 0.2, strokeOpacity: 0.4))',
    )
  })

  it('says what a drawing is to who cannot see it', () => {
    const { view } = swift(
      '<Svg width={24} height={24} accessibilityLabel="Done"><Circle cx={12} cy={12} r={10} /></Svg>',
    )
    expect(view).toContain('.accessibilityLabel(Text(verbatim: "Done"))')
  })

  it.runIf(hasSwift)('generates Swift that the compiler takes', { timeout: 60_000 }, () => {
    const { dir, result } = swift(
      `<View>
      <Svg width={size} height={size} viewBox={\`0 0 \${size} \${size}\`} fill="none" stroke={tint} strokeWidth={size * 0.1}>
        <Defs>
          <LinearGradient id="a" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={tint} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={on ? 1 : 0.2} />
          </LinearGradient>
          <RadialGradient id="b"><Stop offset="0" stopColor="red" /></RadialGradient>
        </Defs>
        <G x={size / 2} y={size / 2} rotation={on ? 90 : 0} scale={on ? 1 : 0.5} opacity={on ? 1 : 0.4}>
          {values.map((value, index) => (
            <Rect key={index} x={index * 4} y={value} width="10%" height={value} rx={1} fill={value > 3 ? 'url(#a)' : tint} {...line} />
          ))}
          {values.map((value) => (
            <Circle key={value} cx={value} cy={value} r={2} fill="url(#b)" />
          ))}
          {on ? <Ellipse cx={1} cy={1} rx={size} ry={2} /> : null}
          <Line x1={0} y1={0} x2={size} y2={size} strokeDasharray={[4, 2]} />
          <Polyline points={path} />
          <Path d={path} fill={on ? tint : 'none'} fillOpacity={on ? 1 : 0.5} />
        </G>
      </Svg>
      <Pressable onPress={() => setOn(!on)}><Text>Turn</Text></Pressable>
    </View>`,
      {
        body: `const [size] = useState(48)\n  const [tint] = useState('#336699')\n  const [values] = useState<number[]>([1, 5])\n  const [path] = useState('M0 0L4 4')\n  const [on, setOn] = useState(false)\n  const line = { strokeLinecap: 'round' as const, strokeOpacity: on ? 1 : 0.5 }`,
      },
    )
    expect(check(dir, result)).toBe('')
  })

  it('refuses what a drawing does not draw yet, each where it is written', () => {
    expect(
      refused(`<Svg width={24} height={24} viewBox="0 0 24">
      <SvgText x={1} y={2}>A</SvgText>
    </Svg>`),
    ).toEqual([
      'viewBox is four numbers, written out or in a template, as `0 0 ${width} ${height}`',
    ])
    expect(
      refused(`<Svg width={24} height={24}>
      <SvgText x={1} y={2} />
      <G transform="rotate(45)" onPress={() => {}}><Path d="M0 0" fill="url(#none)" /></G>
      <Circle cx={1} cy={1} fill="tomato" />
      <Defs><Path d="M0 0" /></Defs>
      <Text>A</Text>
    </Svg>`),
    ).toEqual([
      '<Text> of react-native-svg is not supported yet',
      'transform is not supported on G yet',
      'onPress is not supported on G yet: a drawing takes no touches',
      'No gradient of the drawing has the id none',
      'Circle needs r',
      'tomato is not a color that fill reads',
      '<Path> is not supported in the Defs of a drawing yet',
      '<Text> is not supported in a drawing yet',
    ])
    expect(refused('<View><Path d="M0 0" /></View>')).toEqual([
      '<Path> is a part of a drawing: write it in the drawing that shows it',
    ])
    expect(
      refused('<Svg width={24} height={24}><Path d="M0 0" {...(on ? a : b)} /></Svg>', {
        body: 'const [on] = useState(false)',
        before: `const a = { fill: 'red' }\nconst b = { fill: 'blue' }\n`,
      }),
    ).toEqual([
      'A shape is given the props of an object that is a constant, written out in the component or at the top of a file',
    ])
    expect(
      refused(
        '<Svg width={24} height={24} preserveAspectRatio="xMinYMin meet"><Path d="M0 0" /></Svg>',
      ),
    ).toEqual([
      'preserveAspectRatio is none, xMidYMid meet or xMidYMid slice: a drawing stands in the middle of its view',
    ])
  })
})
