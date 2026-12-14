import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import type { Attribute, Element } from '../element.js'
import { PROPERTIES, type Declared, type Property } from './declared.js'
import { CODE, COLORS, substitute, type Sheet } from './sheet.js'

const PROPERTY_NAMES = {
  backgroundColor: 'background-color',
  color: 'color',
  tintColor: 'tint-color',
} as const

export interface Cascaded {
  declared: Declared
  /** What it is declared as while a condition holds, each case over the ones before it. */
  cases: Case[]
  /** The attributes that were styles, which the element has nothing more to do with. */
  read: Attribute[]
}

export interface Case {
  condition: ir.Expression
  declared: Declared
  span: ir.Span
}

/** A value written out, and what has to hold for it to be the one there is. */
interface Choice {
  condition?: ir.Expression
  value: string
}

const BOOLEAN = { kind: 'boolean' } as const

function and(left: ir.Expression | undefined, right: ir.Expression | undefined): ir.Expression {
  if (!left || !right) return (left ?? right)!
  return { kind: 'logical', operator: '&&', left, right, type: BOOLEAN }
}

function or(left: ir.Expression, right: ir.Expression): ir.Expression {
  return { kind: 'logical', operator: '||', left, right, type: BOOLEAN }
}

function not(operand: ir.Expression): ir.Expression {
  return { kind: 'not', operand, type: BOOLEAN }
}

/**
 * The values written out that an attribute comes to, the last that holds over the others.
 * Undefined when one of them is worked out some other way.
 */
function choices(value: ir.Expression, under?: ir.Expression): Choice[] | undefined {
  if (value.kind === 'literal') {
    if (typeof value.value === 'boolean') return undefined
    return [{ condition: under, value: String(value.value) }]
  }
  if (value.kind === 'nothing') return []
  if (value.kind === 'conditional') {
    const otherwise = choices(value.else, under)
    const then = choices(value.then, and(under, value.condition))
    return otherwise && then && [...otherwise, ...then]
  }
  return undefined
}

/**
 * The names a class attribute gives, each with what has to hold for it to be there. Names are
 * apart from one another, so what is put together has spaces where its parts meet.
 */
function classNames(value: ir.Expression): Choice[] | 'joined' | undefined {
  if (value.kind === 'literal') {
    if (typeof value.value !== 'string') return undefined
    return value.value
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => ({ value: name }))
  }
  if (value.kind === 'nothing') return []
  if (value.kind === 'conditional') {
    const then = classNames(value.then)
    const otherwise = classNames(value.else)
    if (then === 'joined' || otherwise === 'joined') return 'joined'
    if (!then || !otherwise) return undefined
    const plain = (names: Choice[]) =>
      new Set(names.filter(({ condition }) => !condition).map(({ value }) => value))
    const elsewhere = plain(otherwise)
    const always = new Set([...plain(then)].filter((name) => elsewhere.has(name)))
    const under = (names: Choice[], condition: ir.Expression) =>
      names
        .filter((name) => name.condition || !always.has(name.value))
        .map((name) => ({ value: name.value, condition: and(condition, name.condition) }))
    return [
      ...[...always].map((name) => ({ value: name })),
      ...under(then, value.condition),
      ...under(otherwise, not(value.condition)),
    ]
  }
  if (value.kind === 'interpolation') {
    const { parts } = value
    const text = (part: ir.Expression | undefined) =>
      part?.kind === 'literal' && typeof part.value === 'string' ? part.value : undefined
    for (let at = 0; at + 1 < parts.length; at++) {
      const before = text(parts[at])
      const after = text(parts[at + 1])
      const apart =
        (before !== undefined && /\s$/.test(before)) || (after !== undefined && /^\s/.test(after))
      if (!apart) return 'joined'
    }
    const names: Choice[] = []
    for (const part of parts) {
      const found = classNames(part)
      if (found === undefined || found === 'joined') return found
      names.push(...found)
    }
    return names
  }
  return undefined
}

/** The dark shade of each color, kept in the color, where the dark one is another. */
function shaded(
  declared: Declared,
  dark: Declared,
  missing: (key: (typeof COLORS)[number]) => void,
): Declared {
  let result = declared
  for (const key of COLORS) {
    const shade = dark[key]
    const color = result[key]
    if (!shade || JSON.stringify(shade) === JSON.stringify(color)) continue
    if (!color) {
      missing(key)
      continue
    }
    const { red, green, blue, alpha } = shade
    result = { ...result, [key]: { ...color, dark: { red, green, blue, alpha } } }
  }
  return result
}

/**
 * The styles of an element: the rules for its tag, then the rules for its classes, then its own
 * attributes, each over the ones before it. A class that is there only while a condition holds,
 * and an attribute that is one value or another, make cases over what is always there.
 */
export function cascade(element: Element, sheet: Sheet, diagnostics: ir.Diagnostic[]): Cascaded {
  const read: Attribute[] = []
  const refuse = (message: string, { span }: { span: ir.Span }) => {
    diagnostics.push({ code: CODE, message, span })
  }
  const onlyDark = (span: ir.Span) => (key: (typeof COLORS)[number]) =>
    refuse(
      `${element.tag} has a ${PROPERTY_NAMES[key]} only when the system is dark: give it one outside prefers-color-scheme too`,
      { span },
    )

  const given: (Choice & { span: ir.Span })[] = []
  for (const attribute of element.attributes.filter(({ name }) => name === 'class')) {
    read.push(attribute)
    const names = classNames(attribute.value)
    if (names === 'joined') {
      refuse(
        'class is names with spaces between them, and this puts a name together from parts: write each name out whole',
        attribute,
      )
      continue
    }
    if (!names) {
      refuse(
        `class is names written out, each there always or while a condition holds, as in { active: isActive } or isActive ? 'tab active' : 'tab'`,
        attribute,
      )
      continue
    }
    for (const name of names) {
      if (!sheet.rules.some(({ selector }) => selector === `.${name.value}`)) {
        refuse(
          `There is no .${name.value} in the styles of this component, and the styles of other files are not read yet`,
          attribute,
        )
      } else given.push({ ...name, span: attribute.span })
    }
  }
  const always = new Set(given.filter(({ condition }) => !condition).map(({ value }) => value))
  const sometimes = new Map<string, { condition: ir.Expression; span: ir.Span }>()
  for (const { value, condition, span } of given) {
    if (!condition || always.has(value)) continue
    const before = sometimes.get(value)
    sometimes.set(value, { condition: before ? or(before.condition, condition) : condition, span })
  }

  let declared: Declared = {}
  let dark: Declared = {}
  const tagged = sheet.rules.filter(
    ({ selector }) => selector === element.tag || selector === element.written,
  )
  const classed = sheet.rules.filter(
    ({ selector }) => selector.startsWith('.') && always.has(selector.slice(1)),
  )
  for (const rule of [...tagged, ...classed]) {
    if (!rule.onlyDark) declared = { ...declared, ...rule.declared }
    dark = { ...dark, ...(rule.dark ?? rule.declared) }
  }

  const cases: Case[] = []
  const first = (name: string) => sheet.rules.findIndex(({ selector }) => selector === `.${name}`)
  const ordered = [...sometimes].sort(([one], [other]) => first(one) - first(other))
  for (const [name, { condition, span }] of ordered) {
    let light: Declared = {}
    let darkly: Declared = {}
    for (const rule of sheet.rules.filter(({ selector }) => selector === `.${name}`)) {
      if (!rule.onlyDark) light = { ...light, ...rule.declared }
      darkly = { ...darkly, ...(rule.dark ?? rule.declared) }
    }
    cases.push({ condition, declared: shaded(light, darkly, onlyDark(span)), span })
  }

  const variables = sheet.variables
  const resolve = (property: Property, attribute: Attribute, value: string) => {
    const light = variables ? substitute(value.trim(), (name) => variables.light.get(name)) : value
    const darkly = variables
      ? substitute(value.trim(), (name) => variables.dark.get(name) ?? variables.light.get(name))
      : value
    if (light === undefined || darkly === undefined) {
      refuse(
        `${value.trim()} reads a custom property that no :root declares: declare it in the styles of the component, or in the theme of mavis.json`,
        attribute,
      )
      return undefined
    }
    const found = property.read(light.trim())
    if (!found) {
      refuse(`${attribute.name} takes ${property.takes}`, attribute)
      return undefined
    }
    return { light: found, dark: property.read(darkly.trim()) ?? found }
  }
  const written: Case[] = []
  const fixed = new Set<string>()
  for (const attribute of element.attributes) {
    const property = PROPERTIES.find((candidate) => candidate.attribute === attribute.name)
    if (!property) continue
    read.push(attribute)
    const values = choices(attribute.value)
    if (!values) {
      refuse(
        `${attribute.name} is one value or another that is written out, as in done ? 'gray' : '#336699'`,
        attribute,
      )
      continue
    }
    for (const { condition, value } of values) {
      const found = resolve(property, attribute, value)
      if (!found) continue
      if (condition) {
        written.push({
          condition,
          declared: shaded(found.light, found.dark, onlyDark(attribute.span)),
          span: attribute.span,
        })
      } else {
        declared = { ...declared, ...found.light }
        dark = { ...dark, ...found.dark }
        for (const field of Object.keys(found.light)) fixed.add(field)
      }
    }
  }

  const overridden = cases
    .map((each) => ({
      ...each,
      declared: Object.fromEntries(
        Object.entries(each.declared).filter(([field]) => !fixed.has(field)),
      ) as Declared,
    }))
    .filter((each) => Object.keys(each.declared).length > 0)
  return {
    declared: shaded(declared, dark, onlyDark(element.span)),
    cases: [...overridden, ...written],
    read,
  }
}
