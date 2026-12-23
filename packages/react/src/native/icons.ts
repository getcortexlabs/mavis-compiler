import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element, Node } from '@getcortexlabs/mavis-compiler-ui'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import ts from 'typescript'
import { access, Props, type JsxReader } from './elements.js'
import { readStyle } from './styles.js'

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement

const CODE = 'unsupported-icon'
const UNSCOPED = 'react-native-vector-icons'
const SCOPED = '@react-native-vector-icons/'
const EXPO = '@expo/vector-icons'
/** Where Expo keeps the fonts and the glyph maps it takes from react-native-vector-icons. */
const EXPO_VENDOR = join('build', 'vendor', UNSCOPED)

/** One font of a set, and the character of it that each of its names stands for. */
interface Face {
  /** What the font is known by, which is its file without the extension. */
  family: string
  file: string
  glyphs: ReadonlyMap<string, number>
}

/** The icons of a package: one font, or one for each style, as FontAwesome has. */
interface IconSet {
  name: string
  faces: ReadonlyMap<string, Face>
  /** Whether a name that its style has not is looked for in every style, and not only in regular. */
  looksEverywhere: boolean
}

/** What an icon comes to: one glyph of one font, or one of two as a condition holds. */
type Drawn =
  { face: Face; glyph: ir.Expression } | { condition: ir.Expression; then: Drawn; else: Drawn }

const STRING = { kind: 'string' } as const

/** Whether a module is a package of icon fonts that is read. */
export function isIconModule(from: string): boolean {
  return (
    from.startsWith(`${UNSCOPED}/`) ||
    (from.startsWith(SCOPED) && from !== `${SCOPED}common`) ||
    from === EXPO ||
    from.startsWith(`${EXPO}/`)
  )
}

/** The module an element is imported from and the name it has there, `default` for the default. */
function origin(
  tag: ts.JsxTagNameExpression,
  checker: ts.TypeChecker,
): { from: string; name: string } | undefined {
  if (!ts.isIdentifier(tag)) return undefined
  const declared = checker.getSymbolAtLocation(tag)?.declarations?.[0]
  if (!declared) return undefined
  const statement = ts.isImportClause(declared)
    ? declared.parent
    : ts.isImportSpecifier(declared)
      ? declared.parent.parent.parent
      : undefined
  if (!statement || !ts.isStringLiteral(statement.moduleSpecifier)) return undefined
  return {
    from: statement.moduleSpecifier.text,
    name: ts.isImportSpecifier(declared)
      ? (declared.propertyName ?? declared.name).text
      : 'default',
  }
}

function packageFolder(name: string, from: string): string | undefined {
  for (let dir = dirname(from); ; dir = dirname(dir)) {
    const found = join(dir, 'node_modules', name)
    if (existsSync(join(found, 'package.json'))) return found
    if (dirname(dir) === dir) return undefined
  }
}

const sets = new Map<string, IconSet | undefined>()

function glyphsOf(file: string): Map<string, number> | undefined {
  if (!existsSync(file)) return undefined
  const read = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  return new Map(
    Object.entries(read).flatMap(([name, code]) =>
      typeof code === 'number' ? [[name, code] as [string, number]] : [],
    ),
  )
}

/** The fonts and the glyphs of a set, from the folders a package keeps them in. */
function readSet(name: string, fonts: string, maps: string, looksEverywhere: boolean) {
  const key = `${fonts}\n${name}`
  if (sets.has(key)) return sets.get(key)
  const faces = new Map<string, Face>()
  const face = (style: string, file: string, glyphs: ReadonlyMap<string, number>) => {
    const font = join(fonts, file)
    if (existsSync(font))
      faces.set(style, { family: file.replace(/\.ttf$/, ''), file: font, glyphs })
  }
  const metadata = [`${name}_meta.json`, `${name}Free_meta.json`]
    .map((file) => join(maps, file))
    .find((file) => existsSync(file))
  if (metadata) {
    const all = glyphsOf(join(maps, `${name}Free.json`)) ?? glyphsOf(join(maps, `${name}.json`))
    const styles = JSON.parse(readFileSync(metadata, 'utf8')) as Record<string, unknown>
    for (const [written, names] of Object.entries(styles)) {
      const style = written === 'brands' ? 'brand' : written
      const own = glyphsOf(join(maps, `${name}_${style}.json`))
      const listed = new Set(Array.isArray(names) ? names.map(String) : [])
      const glyphs = own ?? new Map([...(all ?? [])].filter(([glyph]) => listed.has(glyph)))
      const title = style === 'brand' ? 'Brands' : style.charAt(0).toUpperCase() + style.slice(1)
      face(style, `${name}_${title}.ttf`, glyphs)
    }
  } else {
    const glyphs = glyphsOf(join(maps, `${name}.json`))
    if (glyphs) face('regular', `${name}.ttf`, glyphs)
  }
  const set = faces.size > 0 ? { name, faces, looksEverywhere } : undefined
  sets.set(key, set)
  return set
}

/** The set of icons that an element draws one of, when its tag is one of a package of them. */
function iconSet(from: string, name: string, file: string): IconSet | undefined {
  if (from.startsWith(`${UNSCOPED}/`)) {
    const folder = name === 'default' ? packageFolder(UNSCOPED, file) : undefined
    if (!folder) return undefined
    return readSet(basename(from), join(folder, 'Fonts'), join(folder, 'glyphmaps'), true)
  }
  if (from === EXPO || from.startsWith(`${EXPO}/`)) {
    const folder = packageFolder(EXPO, file)
    const set = from === EXPO ? name : name === 'default' ? basename(from) : undefined
    const vendor = folder && join(folder, EXPO_VENDOR)
    return vendor && set
      ? readSet(set, join(vendor, 'Fonts'), join(vendor, 'glyphmaps'), true)
      : undefined
  }
  if (!from.startsWith(SCOPED)) return undefined
  const folder = packageFolder(from, file)
  if (!folder) return undefined
  const maps = join(folder, 'glyphmaps')
  const only = existsSync(maps)
    ? readdirSync(maps).find((map) => /^[A-Za-z0-9]+\.json$/.test(map))
    : undefined
  const set = name === 'default' ? only?.replace(/\.json$/, '') : name
  return set ? readSet(set, join(folder, 'fonts'), maps, false) : undefined
}

/** Whether a tag is an icon of a package, so that the element is read here. */
export function isIcon(tag: ts.JsxTagNameExpression, checker: ts.TypeChecker): boolean {
  const from = origin(tag, checker)?.from
  return from !== undefined && isIconModule(from)
}

const written = new WeakMap<ts.Program, ReadonlySet<string>>()

/** Every text that the files of the app write out, which is where the name of an icon comes from. */
function writtenTexts(program: ts.Program): ReadonlySet<string> {
  const known = written.get(program)
  if (known) return known
  const texts = new Set<string>()
  const look = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) texts.add(node.text)
    ts.forEachChild(node, look)
  }
  for (const source of program.getSourceFiles())
    if (!source.isDeclarationFile && !source.fileName.includes('/node_modules/')) look(source)
  written.set(program, texts)
  return texts
}

/** The names a value may be, where its type says each of them. */
function namesOf(type: ts.Type): string[] | undefined {
  const parts = type.isUnion() ? type.types : [type]
  const names = parts.flatMap((part) => (part.isStringLiteral() ? [part.value] : []))
  return names.length === parts.length ? names : undefined
}

const glyph = (code: number): ir.Expression => ir.text(String.fromCodePoint(code))

export function iconElement(
  node: Tag,
  attributes: readonly ts.JsxAttribute[],
  jsx: JsxReader,
): Node[] {
  const { context: c } = jsx
  const span = c.span(node)
  const from = origin(node.tagName, c.checker)!
  const set = iconSet(from.from, from.name, node.getSourceFile().fileName)
  if (!set)
    return jsx.fail(
      node.tagName,
      `${node.tagName.getText()} is not a set of icons of ${from.from} that is installed: import the set, as in import Ionicons from 'react-native-vector-icons/Ionicons'`,
      CODE,
    )
  const props = new Props(set.name, attributes, jsx)
  const named = props.take('name')
  if (!named) return jsx.fail(node, `${set.name} needs the name of an icon`, CODE)

  const regular = set.faces.get('regular') ?? [...set.faces.values()][0]!
  const styleOf = (style: string): Face => {
    const face = set.faces.get(style === 'brands' ? 'brand' : style)
    if (!face)
      return jsx.fail(
        node,
        `${set.name} has no ${style} style installed: it has ${[...set.faces.keys()].join(', ')}`,
        CODE,
      )
    return face
  }
  const flags = [...set.faces.keys()].filter((style) => props.literal(style) === true)
  const told = props.take('iconStyle')

  const one = (name: string, chosen: Face): Drawn => {
    const others = set.looksEverywhere ? [...set.faces.values()] : [regular]
    const face = [chosen, ...others].find(({ glyphs }) => glyphs.has(name))
    if (!face) return jsx.fail(named, `${set.name} has no icon named ${name}`, CODE)
    return { face, glyph: glyph(face.glyphs.get(name)!) }
  }
  const join = (condition: ir.Expression, then: Drawn, otherwise: Drawn): Drawn =>
    'face' in then && 'face' in otherwise && then.face === otherwise.face
      ? {
          face: then.face,
          glyph: {
            kind: 'conditional',
            condition,
            then: then.glyph,
            else: otherwise.glyph,
            type: STRING,
          },
        }
      : { condition, then, else: otherwise }
  const drawn = (name: ir.Expression, chosen: Face): Drawn => {
    if (name.kind === 'literal') return one(String(name.value), chosen)
    if (name.kind === 'conditional')
      return join(name.condition, drawn(name.then, chosen), drawn(name.else, chosen))
    const given = jsx.given(named)
    const typed = given && namesOf(c.checker.getTypeAtLocation(given))
    const names = (typed ?? [...writtenTexts(c.program)])
      .filter((each) => chosen.glyphs.has(each))
      .sort()
    if (names.length === 0)
      return jsx.fail(
        named,
        `The name of an icon is written out in the app, where the icon is or where its name comes from: no text of the app names an icon of ${set.name}`,
        CODE,
      )
    const table: ir.Expression = {
      kind: 'record',
      entries: names.map((each) => ({
        key: ir.text(each),
        value: glyph(chosen.glyphs.get(each)!),
      })),
      type: { kind: 'map', value: STRING },
    }
    return {
      face: chosen,
      glyph: {
        kind: 'coalesce',
        value: {
          kind: 'lookup',
          of: table,
          key: name.type.kind === 'optional' ? coalesced(name) : name,
          type: { kind: 'optional', of: STRING },
        },
        fallback: ir.text(''),
        type: STRING,
      },
    }
  }
  const styled = (style: ir.Expression | undefined): Drawn => {
    if (!style) return drawn(jsx.value(named), flags[0] ? styleOf(flags[0]) : regular)
    if (style.kind === 'literal') return drawn(jsx.value(named), styleOf(String(style.value)))
    if (style.kind === 'conditional')
      return join(style.condition, styled(style.then), styled(style.else))
    return jsx.fail(told!, 'iconStyle is written out, or is one of two as a condition holds', CODE)
  }
  const result = styled(told && jsx.value(told))

  const scales = props.literal('allowFontScaling') === true
  const size = props.expression('size')
  const color = props.expression('color')
  const style = props.expression('style')
  const said = access(props, jsx)
  const isRead = said.some(({ name }) => name === 'accessibilityLabel')
  props.finish()

  const element = ({ face, glyph: text }: Extract<Drawn, { face: Face }>): Element => ({
    kind: 'element',
    flexes: true,
    tag: 'Text',
    written: set.name,
    attributes: [
      ...readStyle(
        [style],
        c,
        node,
        { fontSize: 12, color: '#000000', textWrap: false },
        { fontSize: size, color },
      ).filter(({ name }) => name !== 'fontFamily' && name !== 'fontWeight'),
      { name: 'fontFamily', value: ir.text(face.family), span },
      { name: 'fontFile', value: ir.text(fileFrom(node, face.file)), span },
      ...(scales ? [] : [{ name: 'textSizeAdjust', value: ir.text('none'), span }]),
      { name: 'text', value: text, span },
      ...said,
      ...(isRead ? [] : [{ name: 'accessibilityHidden', value: ir.text('true'), span }]),
    ] satisfies Attribute[],
    events: [],
    model: undefined,
    children: [],
    span,
  })
  const nodes = (each: Drawn): Node[] =>
    'face' in each
      ? [element(each)]
      : [
          {
            kind: 'when',
            condition: each.condition,
            then: nodes(each.then),
            else: nodes(each.else),
            span,
          },
        ]
  return nodes(result)
}

function coalesced(name: ir.Expression): ir.Expression {
  return { kind: 'coalesce', value: name, fallback: ir.text(''), type: STRING }
}

/** The file of a font from the folder of the file that draws an icon of it. */
function fileFrom(node: ts.Node, font: string): string {
  return relative(dirname(node.getSourceFile().fileName), font).split(sep).join('/')
}
