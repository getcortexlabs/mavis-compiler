import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element } from '../element.js'
import { PROPERTIES, type Declared, type Property } from './declared.js'
import { CODE, COLORS, substitute, type Rule, type Sheet } from './sheet.js'

const PROPERTY_NAMES = {
  backgroundColor: 'background-color',
  color: 'color',
  tintColor: 'tint-color',
  tabTextColor: 'tab-text-color',
  selectedTabTextColor: 'selected-tab-text-color',
  tabBackgroundColor: 'tab-background-color',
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

/** An element that holds another in the template of a component, as a rule for it sees it. */
export interface Ancestor {
  tag: string
  written?: string
  /** Its classes, each with what has to hold for it to be there, where something has to. */
  classes: { name: string; condition?: ir.Expression }[]
}

/** The classes an element is given, for the rules of what it holds: none where they cannot be read. */
export function ancestor(element: Element): Ancestor {
  const classes = element.attributes
    .filter(({ name }) => name === 'class')
    .flatMap(({ value }) => {
      const names = classNames(value)
      return names === undefined || names === 'joined' ? [] : names
    })
    .map(({ value, condition }) => ({ name: value, ...(condition && { condition }) }))
  return { tag: element.tag, ...(element.written && { written: element.written }), classes }
}

/** What has to hold: always, never, or while a condition does. */
type Holds = true | false | ir.Expression

function both(left: Holds, right: Holds): Holds {
  if (left === false || right === false) return false
  if (left === true) return right
  if (right === true) return left
  return and(left, right)
}

function either(left: Holds, right: Holds): Holds {
  if (left === true || right === true) return true
  if (left === false) return right
  if (right === false) return left
  return or(left, right)
}

/** A rule for one class or one element, which the cascade puts in their order. */
function isPlain({ selector, ancestors }: Rule): boolean {
  return !ancestors && /^\.?[^.]+$/.test(selector)
}

/** Whether a rule names a class anywhere in its selector. */
function mentions({ selector, ancestors = [] }: Rule, name: string): boolean {
  return [...ancestors, selector].some((part) => part.split('.').slice(1).includes(name))
}

/**
 * What has to hold for an element to be what a selector without spaces names: its element, as
 * `Image`, and each of its classes, as `.date-choice.selected`.
 */
function names(selector: string, { tag, written, classes }: Ancestor): Holds {
  const [element, ...wanted] = selector.split('.')
  const isElement = !element || element === tag || element === written
  return wanted.reduce<Holds>(
    (found, name) =>
      both(
        found,
        classes
          .filter((given) => given.name === name)
          .reduce<Holds>((one, { condition }) => either(one, condition ?? true), false),
      ),
    isElement,
  )
}

/**
 * What has to hold for the ancestors of an element, from the outermost, to be inside one another
 * as the parts of a selector are, however deep each is in the one before it.
 */
function inside(parts: readonly string[], ancestors: readonly Ancestor[]): Holds {
  const last = parts.at(-1)
  if (last === undefined) return true
  let found: Holds = false
  for (let at = ancestors.length - 1; at >= 0 && found !== true; at--) {
    const here = names(last, ancestors[at]!)
    if (here === false) continue
    found = either(found, both(here, inside(parts.slice(0, -1), ancestors.slice(0, at))))
  }
  return found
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

const key = (condition: ir.Expression) => JSON.stringify(condition)

/** The cases under one condition as one, where none between them says the same of the element. */
function joined(cases: readonly Case[]): Case[] {
  const found: Case[] = []
  for (const each of cases) {
    const at = found.findIndex(({ condition }) => key(condition) === key(each.condition))
    const fields = Object.keys(each.declared)
    const isApart = found
      .slice(at + 1)
      .some(({ declared }) => fields.some((one) => one in declared))
    const first = found[at]
    if (!first || isApart) found.push(each)
    else found[at] = { ...first, declared: { ...first.declared, ...each.declared } }
  }
  return found
}

/** The properties of one side each, which a target is given together. */
const TOGETHER = [/^border.+(?:Width|Color)$/, /^margin/, /^padding/]

/** The conditions that have to hold together, each on its own. */
function terms(condition: ir.Expression): ir.Expression[] {
  return condition.kind === 'logical' && condition.operator === '&&'
    ? [...terms(condition.left), ...terms(condition.right)]
    : [condition]
}

/** Whether two conditions never hold at once, one asking for what the other asks not to be. */
function exclude(left: ir.Expression, right: ir.Expression): boolean {
  const denied = new Set(terms(right).map((term) => key(not(term))))
  const given = new Set(terms(right).map(key))
  return terms(left).some((term) => denied.has(key(term)) || given.has(key(not(term))))
}

/**
 * Two cases that change sides of the same border, margin or padding, and what they come to while
 * both hold: a target takes the sides together, so the last case alone would undo the other.
 */
function combined(cases: readonly Case[]): Case[] {
  const seen = TOGETHER.map((): Case[] => [])
  return cases.flatMap((each) => {
    const both = TOGETHER.flatMap((names, at) => {
      const own = Object.entries(each.declared).filter(([field]) => names.test(field))
      if (own.length === 0) return []
      const declared = Object.fromEntries(own) as Declared
      const found = seen[at]!.filter(({ condition }) => !exclude(condition, each.condition))
        .filter((before) => Object.keys(before.declared).some((field) => !(field in declared)))
        .map((before) => ({
          condition: and(before.condition, each.condition),
          declared: { ...before.declared, ...declared },
          span: each.span,
        }))
      seen[at]!.push({ ...each, declared }, ...found)
      return found
    })
    return [each, ...both]
  })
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
    if ('stops' in shade || 'stops' in color) {
      if (
        'stops' in color &&
        'stops' in shade &&
        color.direction === shade.direction &&
        color.stops.length === shade.stops.length &&
        color.stops.every((stop, i) => stop.location === shade.stops[i]!.location)
      ) {
        result = {
          ...result,
          [key]: {
            ...color,
            stops: color.stops.map((stop, i) => ({
              ...stop,
              color: { ...stop.color, dark: shade.stops[i]!.color },
            })),
          },
        }
      } else missing(key)
      continue
    }
    const { red, green, blue, alpha } = shade
    result = { ...result, [key]: { ...color, dark: { red, green, blue, alpha } } }
  }
  return result
}

/**
 * The styles of an element: the rules for its tag, then the rules for its classes, then the rules
 * for it inside other elements, as `.card Image`, each in the order they are written, and then its
 * own attributes, each over the ones before it. A class that is there only while a condition
 * holds, and an attribute that is one value or another, make cases over what is always there.
 */
export function cascade(
  element: Element,
  sheet: Sheet,
  diagnostics: ir.Diagnostic[],
  ancestors: readonly Ancestor[] = [],
): Cascaded {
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
      // NativeScript allows marker classes on pages, including selectors used only by a host theme.
      if (!element.written && !sheet.rules.some((rule) => mentions(rule, name.value))) {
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
  const simple = sheet.rules.filter(isPlain)
  const tagged = simple.filter(
    ({ selector }) => selector === element.tag || selector === element.written,
  )
  const classed = simple.filter(
    ({ selector }) => selector.startsWith('.') && always.has(selector.slice(1)),
  )
  const own: Ancestor = {
    tag: element.tag,
    ...(element.written && { written: element.written }),
    classes: given.map(({ value, condition }) => ({
      name: value,
      ...(condition && { condition }),
    })),
  }
  const nested = sheet.rules.flatMap((rule) => {
    if (isPlain(rule)) return []
    const holds = both(names(rule.selector, own), inside(rule.ancestors ?? [], ancestors))
    return holds === false ? [] : [{ rule, holds }]
  })
  const held = nested.filter(({ holds }) => holds === true).map(({ rule }) => rule)
  for (const rule of [...tagged, ...classed, ...held]) {
    if (!rule.onlyDark) declared = { ...declared, ...rule.declared }
    dark = { ...dark, ...(rule.dark ?? rule.declared) }
  }

  const cases: Case[] = []
  const first = (name: string) => simple.findIndex(({ selector }) => selector === `.${name}`)
  const ordered = [...sometimes].sort(([one], [other]) => first(one) - first(other))
  for (const [name, { condition, span }] of ordered) {
    let light: Declared = {}
    let darkly: Declared = {}
    for (const rule of simple.filter(({ selector }) => selector === `.${name}`)) {
      if (!rule.onlyDark) light = { ...light, ...rule.declared }
      darkly = { ...darkly, ...(rule.dark ?? rule.declared) }
    }
    cases.push({ condition, declared: shaded(light, darkly, onlyDark(span)), span })
  }
  const span = element.attributes.find(({ name }) => name === 'class')?.span ?? element.span
  for (const { rule, holds } of nested) {
    if (holds === true) continue
    const light = rule.onlyDark ? {} : rule.declared
    const shades = shaded(light, rule.dark ?? rule.declared, onlyDark(span))
    cases.push({ condition: holds, declared: shades, span })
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
    if (
      !values &&
      element.written &&
      ['width', 'height', 'marginTop', 'paddingBottom'].includes(attribute.name) &&
      (attribute.value.type.kind === 'integer' ||
        attribute.value.type.kind === 'double' ||
        (attribute.name === 'width' &&
          attribute.value.type.kind === 'optional' &&
          attribute.value.type.of.kind === 'double'))
    ) {
      read.pop()
      continue
    }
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
    cases: combined(joined([...overridden, ...written])),
    read,
  }
}
