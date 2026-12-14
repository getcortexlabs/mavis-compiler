import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import postcss, {
  CssSyntaxError,
  type ChildNode,
  type Declaration,
  type Rule as CssRule,
} from 'postcss'
import { PROPERTIES, type Declared } from './declared.js'

/** A `<style>` block, with where its text starts in the file. */
export interface StyleBlock {
  text: string
  offset: number
}

/** The rules of a component, in the order they were written, and the custom properties it reads. */
export interface Sheet {
  rules: Rule[]
  variables?: Variables
}

export type Variables = ir.ThemeVariables

export interface Rule {
  /** A class has a dot before its name and an element has none. */
  selector: string
  /**
   * What the element has to be inside, from the outermost: `.card Image` is an Image inside an
   * element of the class card, however deep.
   */
  ancestors?: string[]
  declared: Declared
  /** What it declares when the system is dark, where a custom property it reads is another. */
  dark?: Declared
  /** A rule of `@media (prefers-color-scheme: dark)`, which holds only when the system is dark. */
  onlyDark?: true
}

/** An element, its classes, or both, with no space between them: `Image`, `.card.selected`. */
const COMPOUND = /^(?:[A-Za-z_][\w-]*)?(?:\.[A-Za-z_][\w-]*)*$/

/** The simple selectors of a selector, from the outermost, or undefined when one is not simple. */
function chain(selector: string): string[] | undefined {
  const parts = selector.trim().split(/\s+/)
  return parts.every((part) => part && COMPOUND.test(part)) ? parts : undefined
}
const DARK = /^\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/

export const CODE = 'unsupported-style'

/** The fields of what is declared that are colors, which are all that changes in dark mode. */
export const COLORS = [
  'backgroundColor',
  'color',
  'tintColor',
  'tabTextColor',
  'selectedTabTextColor',
  'tabBackgroundColor',
] as const

/**
 * A value with each `var(--name)` in it replaced by what the custom property is, or else by the
 * fallback after its comma. Undefined when a property is not declared and has no fallback.
 */
export function substitute(
  value: string,
  lookup: (name: string) => string | undefined,
  seen: ReadonlySet<string> = new Set(),
): string | undefined {
  let result = ''
  let rest = value
  for (;;) {
    const start = rest.indexOf('var(')
    if (start < 0) return result + rest
    let depth = 0
    let end = start + 3
    for (; end < rest.length; end++) {
      if (rest[end] === '(') depth++
      else if (rest[end] === ')' && --depth === 0) break
    }
    if (end >= rest.length) return undefined
    const inside = rest.slice(start + 4, end)
    const comma = inside.indexOf(',')
    const name = (comma < 0 ? inside : inside.slice(0, comma)).trim()
    const fallback = comma < 0 ? undefined : inside.slice(comma + 1).trim()
    const found = seen.has(name) ? undefined : lookup(name)
    const given =
      found === undefined
        ? fallback === undefined
          ? undefined
          : substitute(fallback, lookup, seen)
        : substitute(found, lookup, new Set(seen).add(name))
    if (given === undefined) return undefined
    result += rest.slice(0, start) + given
    rest = rest.slice(end + 1)
  }
}

export function readSheet(
  blocks: StyleBlock[],
  file: { span(start: number, end: number): ir.Span },
  diagnostics: ir.Diagnostic[],
  theme?: Variables,
): Sheet {
  const rules: Rule[] = []
  const light = new Map(theme?.light)
  const dark = new Map(theme?.dark)
  const parsed = blocks.map((block) => {
    const refuse = (message: string, start: number, end = start) => {
      diagnostics.push({
        code: CODE,
        message,
        span: file.span(block.offset + start, block.offset + end),
      })
    }
    return { refuse, nodes: parse(block.text, refuse) }
  })
  const starts = (node: ChildNode) => node.source?.start?.offset ?? 0
  const ends = (node: ChildNode) => node.source?.end?.offset ?? starts(node)
  const isRoot = (node: ChildNode): boolean =>
    node.type === 'rule' && node.selectors.length === 1 && node.selector.trim() === ':root'
  const isDark = (node: ChildNode) =>
    node.type === 'atrule' && node.name === 'media' && DARK.test(node.params.trim())

  for (const { refuse, nodes } of parsed) {
    const variables = (rule: CssRule, into: Map<string, string>) => {
      for (const child of rule.nodes) {
        if (child.type === 'comment') continue
        if (child.type === 'decl' && child.prop.startsWith('--'))
          into.set(child.prop, child.value.trim())
        else
          refuse(':root holds custom properties, as --accent: #2563a8', starts(child), ends(child))
      }
    }
    for (const node of nodes) {
      if (isRoot(node)) variables(node as CssRule, light)
      if (isDark(node) && node.type === 'atrule')
        for (const child of node.nodes ?? []) if (isRoot(child)) variables(child as CssRule, dark)
    }
  }
  const lookups = {
    light: (name: string) => light.get(name),
    dark: (name: string) => dark.get(name) ?? light.get(name),
  }

  for (const { refuse, nodes } of parsed) {
    const declare = (node: Declaration, mode: 'light' | 'dark'): Declared => {
      if (node.prop.startsWith('--')) {
        refuse('A custom property is declared in :root', starts(node), ends(node))
        return {}
      }
      const property = PROPERTIES.find(({ css }) => css === node.prop.toLowerCase())
      if (!property) {
        refuse(`${node.prop} is not supported yet`, starts(node), ends(node))
        return {}
      }
      if (node.important) {
        refuse('!important is not supported yet', starts(node), ends(node))
        return {}
      }
      const value = substitute(node.value.trim(), lookups[mode])
      if (value === undefined) {
        refuse(
          `${node.value.trim()} reads a custom property that no :root declares: declare it in the styles of the component, or in the theme of mavis.json`,
          starts(node),
          ends(node),
        )
        return {}
      }
      const declared = property.read(value)
      if (!declared) refuse(`${property.css} takes ${property.takes}`, starts(node), ends(node))
      return declared ?? {}
    }
    const read = (node: CssRule, onlyDark: boolean) => {
      const at = (selector: string) => starts(node) + node.selector.indexOf(selector)
      let declared: Declared = {}
      let darkly: Declared = {}
      for (const child of node.nodes) {
        if (child.type === 'decl') {
          const one = declare(child, onlyDark ? 'dark' : 'light')
          declared = { ...declared, ...one }
          if (!onlyDark && child.value.includes('var(')) {
            const before = diagnostics.length
            darkly = { ...darkly, ...declare(child, 'dark') }
            diagnostics.length = before
          } else darkly = { ...darkly, ...one }
        } else if (child.type !== 'comment') {
          refuse('A rule inside a rule is not supported yet', starts(child), ends(child))
        }
      }
      const changed = (Object.keys(darkly) as (keyof Declared)[]).filter(
        (key) => JSON.stringify(darkly[key]) !== JSON.stringify(declared[key]),
      )
      const notColor = (onlyDark ? Object.keys(declared) : changed).find(
        (key) => !(COLORS as readonly string[]).includes(key),
      )
      if (notColor)
        refuse(
          'Only colors change when the system is dark: give other properties one value',
          starts(node),
          ends(node),
        )
      for (const selector of node.selectors) {
        const parts = chain(selector)
        const last = parts?.at(-1)
        if (parts && last) {
          rules.push({
            selector: last,
            ...(parts.length > 1 && { ancestors: parts.slice(0, -1) }),
            declared,
            ...(!onlyDark && changed.length > 0 && { dark: { ...declared, ...darkly } }),
            ...(onlyDark && { onlyDark: true as const }),
          })
        } else {
          refuse(
            `${selector.trim()} is not supported: a selector is a class or an element, or those inside one another, as .card Image, for now`,
            at(selector),
            at(selector) + selector.length,
          )
        }
      }
    }
    for (const node of nodes) {
      if (node.type === 'comment' || isRoot(node)) continue
      if (isDark(node) && node.type === 'atrule') {
        for (const child of node.nodes ?? []) {
          if (child.type === 'comment' || isRoot(child)) continue
          if (child.type === 'rule') read(child, true)
          else refuse('This is not supported in a media query yet', starts(child), ends(child))
        }
        continue
      }
      if (node.type !== 'rule') {
        const name = node.type === 'atrule' ? `@${node.name}` : 'This'
        const media = node.type === 'atrule' && node.name === 'media'
        refuse(
          media
            ? '@media is supported for prefers-color-scheme: dark'
            : `${name} is not supported in a stylesheet yet`,
          starts(node),
          ends(node),
        )
        continue
      }
      read(node, false)
    }
  }
  return light.size > 0 || dark.size > 0 ? { rules, variables: { light, dark } } : { rules }
}

/**
 * The custom properties of an app's theme, which every stylesheet of the app reads: the `:root`
 * of a CSS file, and the one of `@media (prefers-color-scheme: dark)`.
 */
export function readTheme(
  text: string,
  file: { span(start: number, end: number): ir.Span },
  diagnostics: ir.Diagnostic[],
): Variables {
  const sheet = readSheet([{ text, offset: 0 }], file, diagnostics)
  if (sheet.rules.length > 0)
    diagnostics.push({
      code: CODE,
      message: `A theme holds the custom properties of :root, and ${sheet.rules[0]!.selector} is styled in the styles of a component`,
      span: file.span(0, 0),
    })
  return sheet.variables ?? { light: new Map(), dark: new Map() }
}

function parse(text: string, refuse: (message: string, start: number) => void): ChildNode[] {
  try {
    return postcss.parse(text).nodes
  } catch (error) {
    if (!(error instanceof CssSyntaxError)) throw error
    const lines = text.split('\n').slice(0, (error.line ?? 1) - 1)
    const before = lines.reduce((length, line) => length + line.length + 1, 0)
    refuse(error.reason, before + (error.column ?? 1) - 1)
    return []
  }
}
