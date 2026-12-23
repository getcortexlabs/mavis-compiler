import { afterEach, describe, expect, it } from 'vitest'
import { fontDirectory } from '../../../test/support/fonts.js'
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

const ICON = `import type { ReactElement } from 'react'
interface IconProps { name: string; size?: number; color?: string; style?: unknown; allowFontScaling?: boolean; accessibilityLabel?: string; onPress?: () => void }
`

/** The packages of icons, as small as they go: the types, the glyph maps and the fonts. */
const PACKAGES: Record<string, string | Buffer> = {
  'node_modules/react-native-vector-icons/package.json': '{ "name": "react-native-vector-icons" }',
  'node_modules/react-native-vector-icons/Ionicons.d.ts': `${ICON}export default function Ionicons(props: IconProps): ReactElement\n`,
  'node_modules/react-native-vector-icons/glyphmaps/Ionicons.json': JSON.stringify({
    add: 0xea04,
    heart: 0xec6b,
    'heart-outline': 0xec78,
    home: 0xf101,
  }),
  'node_modules/react-native-vector-icons/Fonts/Ionicons.ttf': fontDirectory('Ionicons', 400),
  'node_modules/react-native-vector-icons/FontAwesome5.d.ts': `${ICON}export default function FontAwesome5(props: IconProps & { solid?: boolean; brand?: boolean }): ReactElement\n`,
  'node_modules/react-native-vector-icons/glyphmaps/FontAwesome5Free.json': JSON.stringify({
    user: 0xf007,
    github: 0xf09b,
    house: 0xf015,
  }),
  'node_modules/react-native-vector-icons/glyphmaps/FontAwesome5Free_meta.json': JSON.stringify({
    brands: ['github'],
    regular: ['user'],
    solid: ['user', 'house'],
  }),
  'node_modules/react-native-vector-icons/Fonts/FontAwesome5_Brands.ttf': fontDirectory(
    'FontAwesome5 Brands',
    400,
  ),
  'node_modules/react-native-vector-icons/Fonts/FontAwesome5_Regular.ttf': fontDirectory(
    'FontAwesome5 Regular',
    400,
  ),
  'node_modules/react-native-vector-icons/Fonts/FontAwesome5_Solid.ttf': fontDirectory(
    'FontAwesome5 Solid',
    900,
  ),
  'node_modules/@react-native-vector-icons/fontawesome6/package.json':
    '{ "name": "@react-native-vector-icons/fontawesome6", "types": "index.d.ts" }',
  'node_modules/@react-native-vector-icons/fontawesome6/index.d.ts': `${ICON}export declare function FontAwesome6(props: IconProps & { iconStyle?: 'regular' | 'solid' | 'brand' }): ReactElement\nexport default FontAwesome6\n`,
  'node_modules/@react-native-vector-icons/fontawesome6/glyphmaps/FontAwesome6.json':
    JSON.stringify({ bell: 0xf0f3, house: 0xf015 }),
  'node_modules/@react-native-vector-icons/fontawesome6/glyphmaps/FontAwesome6_meta.json':
    JSON.stringify({ brand: [], regular: ['bell'], solid: ['bell', 'house'] }),
  'node_modules/@react-native-vector-icons/fontawesome6/glyphmaps/FontAwesome6_regular.json':
    JSON.stringify({ bell: 0xf0f3 }),
  'node_modules/@react-native-vector-icons/fontawesome6/glyphmaps/FontAwesome6_solid.json':
    JSON.stringify({ bell: 0xf0f3, house: 0xf015 }),
  'node_modules/@react-native-vector-icons/fontawesome6/fonts/FontAwesome6_Regular.ttf':
    fontDirectory('FontAwesome6 Regular', 400),
  'node_modules/@react-native-vector-icons/fontawesome6/fonts/FontAwesome6_Solid.ttf':
    fontDirectory('FontAwesome6 Solid', 900),
  'node_modules/@expo/vector-icons/package.json':
    '{ "name": "@expo/vector-icons", "types": "index.d.ts" }',
  'node_modules/@expo/vector-icons/index.d.ts': `${ICON}export declare function Feather(props: IconProps): ReactElement\n`,
  'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Feather.json':
    JSON.stringify({ check: 0xf12b }),
  'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf':
    fontDirectory('Feather', 400),
}

const app = (view: string, before = '') => ({
  ...PACKAGES,
  'App.tsx': `import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Ionicons from 'react-native-vector-icons/Ionicons'
import FontAwesome5 from 'react-native-vector-icons/FontAwesome5'
import { FontAwesome6 } from '@react-native-vector-icons/fontawesome6'
import { Feather } from '@expo/vector-icons'
${before}
export function App() {
  const [liked, setLiked] = useState(false)
  return (
    <View>
      ${view}
      <Pressable onPress={() => setLiked(!liked)}>
        <Text>Like</Text>
      </Pressable>
    </View>
  )
}
`,
})

const swift = (view: string, before?: string) => {
  const result = build(project(app(view, before)), 'App.tsx', 'swiftui')
  expect(result.diagnostics).toEqual([])
  return { result, view: file(result, 'App.swift') }
}
const refused = (view: string) => messages(build(project(app(view)), 'App.tsx', 'swiftui'))
const fonts = (result: ReturnType<typeof build>) =>
  result.files.filter(({ path }) => path.endsWith('.ttf'))

describe('the icons of a React Native app', () => {
  it('draws an icon as the glyph of its name in the font of its package', () => {
    const { result, view } = swift('<Ionicons name="add" size={24} color="#336699" />')
    expect(view).toContain('Text(verbatim: "\\u{EA04}")')
    expect(view).toContain('size: 24')
    expect(view).toContain('Color(red: 51 / 255, green: 102 / 255, blue: 153 / 255)')
    expect(view).toContain('.accessibilityHidden(true)')
    const [font, ...others] = fonts(result)
    expect(others).toEqual([])
    expect(view).toContain(`MvBundledFont.font("${font!.path.split('/').at(-1)}"`)
    expect(Buffer.from(font!.contents, 'base64')).toEqual(fontDirectory('Ionicons', 400))
  })

  it('writes the glyph as Kotlin reads it, and gives the font to Compose', () => {
    const result = build(
      project(app('<Ionicons name="add" size={24} color="#336699" />')),
      'App.tsx',
      'compose',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'App.kt')).toContain('BasicText("\\uEA04"')
    expect(file(result, 'App.kt')).toContain('fontFamily = mvBundledFont("mv_')
    expect(fonts(result)).toHaveLength(1)
  })

  it('is 12 points and black unless it is told, and does not grow with the text of the system', () => {
    const { view } = swift('<Ionicons name="home" />')
    expect(view).toContain('size: 12')
    expect(view).toContain('.foregroundStyle(.black)')
    expect(view).toContain('.dynamicTypeSize(.large)')
    expect(swift('<Ionicons name="home" allowFontScaling />').view).not.toContain(
      '.dynamicTypeSize',
    )
  })

  it('takes one name or another, and a color and a size that change with a condition', () => {
    const { view } = swift(
      `<Ionicons name={liked ? 'heart' : 'heart-outline'} size={liked ? 28 : 20} color={liked ? 'red' : 'gray'} />`,
    )
    expect(view).toContain('Text(verbatim: liked ? "\\u{EC6B}" : "\\u{EC78}")')
    expect(view).toContain('Color(red: 1, green: 0, blue: 0)')
    expect(view).toContain('28')
  })

  it('looks up a name that is given as the app runs among the names the app writes', () => {
    const { result, view } = swift(
      '<Named icon="home" />',
      `const TABS = ['home', 'heart', 'settings']
function Named({ icon }: { icon: string }) {
  return <Ionicons name={icon} size={22} />
}`,
    )
    expect(view).toContain('Named(icon: "home")')
    expect(file(result, 'Named.swift')).toContain(
      'MvMap<String>([("heart", "\\u{EC6B}"), ("home", "\\u{F101}")])[icon] ?? ""',
    )
  })

  it('looks up a name whose type says what it may be among those names only', () => {
    const result = build(
      project(
        app(
          '<Named icon="add" />',
          `const TABS = ['home', 'heart']
function Named({ icon }: { icon: 'add' | 'heart' }) {
  return <Ionicons name={icon} />
}`,
        ),
      ),
      'App.tsx',
      'swiftui',
    )
    expect(result.diagnostics).toEqual([])
    expect(file(result, 'Named.swift')).toContain('[("add", "\\u{EA04}"), ("heart", "\\u{EC6B}")]')
  })

  it('draws FontAwesome in the font of its style', () => {
    const { result, view } = swift(
      `<FontAwesome6 name="house" iconStyle="solid" />
      <FontAwesome6 name="bell" />
      <FontAwesome5 name="user" solid />
      <FontAwesome5 name="github" />`,
    )
    const named = (family: string) =>
      fonts(result)
        .find(({ contents }) =>
          Buffer.from(contents, 'base64').equals(
            fontDirectory(family, family.endsWith('Solid') ? 900 : 400),
          ),
        )
        ?.path.split('/')
        .at(-1)
    const drawn = [
      ...view.matchAll(/verbatim: "(\\u\{\w+\})"\)\n\s+\.font\(MvBundledFont\.font\("([^"]+)"/g),
    ]
    expect(drawn.map(([, glyph, font]) => [glyph, font])).toEqual([
      ['\\u{F015}', named('FontAwesome6 Solid')],
      ['\\u{F0F3}', named('FontAwesome6 Regular')],
      ['\\u{F007}', named('FontAwesome5 Solid')],
      ['\\u{F09B}', named('FontAwesome5 Brands')],
    ])
  })

  it('draws one style or another as a condition holds', () => {
    const { view } = swift(`<FontAwesome6 name="bell" iconStyle={liked ? 'solid' : 'regular'} />`)
    expect(view).toMatch(/if liked \{\s+Text\(verbatim: "\\u\{F0F3\}"\)/)
    expect(view.match(/MvBundledFont\.font\("([^"]+)"/g)).toHaveLength(2)
  })

  it('reads the sets that Expo brings, and what is said of an icon to who cannot see it', () => {
    const { view } = swift('<Feather name="check" accessibilityLabel="Done" />')
    expect(view).toContain('Text(verbatim: "\\u{F12B}")')
    expect(view).toContain('.accessibilityLabel(Text(verbatim: "Done"))')
    expect(view).not.toContain('.accessibilityHidden')
  })

  it.runIf(hasSwift)('type-checks in Swift', { timeout: 60_000 }, () => {
    const dir = project(
      app(
        `<Ionicons name={liked ? 'heart' : 'heart-outline'} size={28} color={liked ? 'red' : 'gray'} />
      <FontAwesome6 name="bell" iconStyle={liked ? 'solid' : 'regular'} />
      <Named icon="home" />`,
        `function Named({ icon }: { icon: string }) {
  return <Ionicons name={icon} size={22} />
}`,
      ),
    )
    expect(check(dir, build(dir, 'App.tsx', 'swiftui'))).toBe('')
  })

  it('refuses a name that the set has not, a style that is not installed and what it does not read', () => {
    expect(refused('<Ionicons name="rocket" />')).toEqual(['Ionicons has no icon named rocket'])
    expect(refused('<FontAwesome6 name="bell" iconStyle="brand" />')).toEqual([
      'FontAwesome6 has no brand style installed: it has regular, solid',
    ])
    expect(refused('<Ionicons name="add" onPress={() => setLiked(true)} />')).toEqual([
      'onPress is not supported on Ionicons yet',
    ])
  })
})
