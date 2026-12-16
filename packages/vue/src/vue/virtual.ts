import {
  MappedText,
  type AuthoredFile,
  type Origin,
  type Range,
} from '@rafaelaugusto/mavis-compiler-typescript'
import ts from 'typescript'
import { eventParameters, SENDING } from '@rafaelaugusto/mavis-compiler-ui'
import { installedVue } from './imports.js'
import type { Outline } from './outline.js'
import type { TemplateElement, TemplateNode } from './template-tree.js'

const CONTEXT = '__mavis'
const GIVEN = '__mavisProps'
const EACH = '__mavisEach'
const GIVE = '__mavisGive'
const ON = '__mavisOn'
const DO = '__mavisDo'
const TEMPLATE = '__mavisTemplate'
const NEVER = '__mavisNever'
const ROWS = '__mavisRows'
const ROW = '__mavisRow'

/** What a template of NativeScript-Vue goes from page to page with, as a component does. */
const NAVIGATION = [
  ['$navigateTo', '<C extends { props: object }>(page: C, options?: { props?: C["props"] }): void'],
  ['$navigateBack', '(): void'],
] as const

/**
 * `any` where a name is not one the component declares, so that it is refused as unknown and
 * not for the type of whatever was written for it.
 */
const PRELUDE = `
declare function ${EACH}<T>(source: readonly T[]): [T, number][]
declare function ${EACH}(source: number): [number, number][]
declare function ${EACH}<T>(source: Readonly<Record<string, T>>): [T, string][]
declare function ${EACH}(source: unknown): [unknown, number][]
type __MavisProp<C, K> = C extends { props: infer P }
  ? [Extract<keyof P, K>] extends [never] ? any : P[Extract<keyof P, K>]
  : any
type __MavisEvent<C, K> = C extends { events: infer E }
  ? [Extract<keyof E, K>] extends [never] ? any[]
    : E[Extract<keyof E, K>] extends infer V extends unknown[] ? V : any[]
  : any[]
type __MavisFirst<T> = T extends [infer F, ...unknown[]] ? F : T extends [] ? undefined : any
type __MavisDefaulted<P, D extends PropertyKey> = Omit<P, D> & Required<Pick<P, Extract<keyof P, D>>>
declare function ${GIVE}<T>(value: T): void
declare function ${ON}<T extends unknown[]>(handler: (...values: T) => unknown): void
declare function ${DO}<T>(handler: ($event: __MavisFirst<T>) => unknown): void
declare const ${NEVER}: boolean
declare function ${ROWS}<T>(items: readonly T[]): { item: T; index: number }[]
declare function ${ROWS}(items: unknown): { item: unknown; index: number }[]
type __MavisSlotKeys<R> = R extends unknown ? keyof R : never
type __MavisSlots<R> = { [K in __MavisSlotKeys<R>]: R extends { [P in K]: infer V } ? V : never }
type __MavisSlot<C, K extends string> = C extends { slots: infer S }
  ? K extends keyof S ? S[K] : any
  : any
`

/** What a component that could not be read stands for, so that those that show it still type. */
export const UNREADABLE = 'export default null! as { props: any; events: any }\n'

export interface VirtualModule {
  text: string
  origin: Origin
  scriptEnd: number
  /** Where each range that the template was written in is in `text`. */
  embedded: Map<Range, Range>
}

/**
 * One TypeScript module per component, so the checker types the template too: the script as
 * written, then every template expression inside a function that sees the script's names the way
 * a template does, with refs unwrapped, and a `v-for` as the loop that binds its names. What the
 * module exports is what another component has to know to show this one.
 */
export function buildVirtualModule(
  file: AuthoredFile,
  path: string,
  script: Range | undefined,
  template: TemplateNode,
  outline: Outline,
  nativeScript = false,
  guarded = false,
): VirtualModule {
  const text = new MappedText(file)
  const scriptEnd = script ? text.copy(script).end : 0
  const { names, props, events, models, natives } = outline
  const needsVue = props || events || models.length || natives.length
  const vue = outline.vue ?? (needsVue ? installedVue(path) : undefined)
  const exposed = `{ ${names.map((name) => `${name}: typeof ${name}`).join('; ')} }`
  const unwrapped = vue ? `import('${vue}').ShallowUnwrapRef<${exposed}>` : exposed
  text.add(`\ndeclare const ${CONTEXT}: ${unwrapped}`)
  // Make the guard's imported ref visible to the checker even if no page imports the router.
  if (guarded) text.add("\nimport './router'\n")
  text.add(PRELUDE)
  if (nativeScript) {
    for (const [name, declared] of NAVIGATION)
      if (!names.includes(name)) text.add(`declare function ${name}${declared}\n`)
  }
  text.add('type __MavisProps = ')
  if (props) text.copy(props.type)
  else text.add('{}')
  text.add('\ntype __MavisEvents = ')
  if (events) text.copy(events.type)
  else text.add('{}')
  text.add('\ntype __MavisModels = {')
  for (const model of models) {
    text.add(` ${JSON.stringify(model.name)}: `)
    text.copy(model.type)
    text.add(';')
  }
  text.add(' }\ntype __MavisUpdates = {')
  for (const model of models)
    text.add(
      ` ${JSON.stringify(`update:${model.name}`)}: [value: __MavisModels[${JSON.stringify(model.name)}]];`,
    )
  const defaulted = outline.defaults.map((name) => JSON.stringify(name)).join(' | ') || 'never'
  text.add(` }\ntype __MavisGiven = __MavisDefaulted<__MavisProps, ${defaulted}>`)
  text.add(`\ndeclare const ${GIVEN}: Readonly<__MavisGiven>\n`)
  text.add(
    `export default null! as { props: __MavisGiven & __MavisModels; events: __MavisEvents & __MavisUpdates; slots: __MavisSlots<ReturnType<typeof ${TEMPLATE}>> }\n`,
  )
  text.add(`const ${TEMPLATE} = () => {\nlet { ${names.join(', ')} } = ${CONTEXT}\n`)
  text.add(`const { ${props?.names.join(', ') ?? ''} } = ${GIVEN}\n`)

  const embedded = new Map<Range, Range>()
  const embed = (before: string, written: Range, after: string) => {
    text.add(before)
    embedded.set(written, text.copy(written))
    text.add(after)
  }

  /** What is given to a component is typed as that component declares it. */
  const shown = (node: TemplateElement, component: string) => {
    for (const prop of node.props) {
      if (prop.kind === 'static') continue
      const named = spellings(prop.name)
        .map((name) => JSON.stringify(name))
        .join(' | ')
      if (prop.kind === 'bound') {
        embed(`;${GIVE}<__MavisProp<typeof ${component}, ${named}>>(`, prop.written, '\n)\n')
      } else if (prop.kind === 'model') {
        embed(';[', prop.written, `\n] = [null! as __MavisProp<typeof ${component}, ${named}>]\n`)
      } else {
        const values = `<__MavisEvent<typeof ${component}, ${named}>>`
        if (isFunction(file.text.slice(prop.written.start, prop.written.end))) {
          embed(`;${ON}${values}(`, prop.written, '\n)\n')
        } else {
          embed(`;${DO}${values}(($event) => {`, prop.written, '\n})\n')
        }
      }
    }
  }

  /**
   * `<ListView :items="expenses">` of NativeScript, whose template is given `{ item, index }` for
   * each item, as is what answers `@itemTap` in `$event`.
   */
  const listView = (node: TemplateElement) => {
    const written = node.props.flatMap((prop) => (prop.kind === 'static' ? [] : [prop]))
    const items = written.find((prop) => prop.kind === 'bound' && prop.name === 'items')
    const tap = written.find((prop) => prop.kind === 'event' && camelize(prop.name) === 'itemTap')
    for (const prop of node.props) {
      if (prop === items || prop === tap || prop.kind === 'static') continue
      if (prop.kind === 'event') embed(';(() => {', prop.written, '\n})\n')
      else embed(';(', prop.written, ')\n')
    }
    const content = node.slots?.find(({ slot }) => slot === 'default')
    const scope = content ? content.scope : node.scope
    const body = [...node.children, ...(node.slots ?? []).flatMap((each) => each.body)]
    if (items) embed(`for (const ${ROW} of ${ROWS}(`, items.written, ')) {\n')
    else text.add(`for (const ${ROW} of ${ROWS}(null)) {\n`)
    if (scope) embed('const ', scope, ` = ${ROW}\n`)
    if (tap && isFunction(file.text.slice(tap.written.start, tap.written.end)))
      embed(`;${ON}<any[]>(`, tap.written, '\n)\n')
    else if (tap) embed(`;${DO}<[typeof ${ROW}]>(($event) => {`, tap.written, '\n})\n')
    body.forEach(write)
    text.add('}\n')
  }

  const write = (node: TemplateNode): void => {
    if (node.kind === 'element' && nativeScript && node.tag === 'ListView') listView(node)
    else if (node.kind === 'element') {
      for (const part of node.caption ?? []) {
        if (typeof part !== 'string') embed(';(', part, ')\n')
      }
      const component = componentNamed(node.tag, outline)
      if (component === undefined) {
        for (const prop of node.props) {
          if (prop.kind === 'event' && SENDING.has(node.tag)) {
            const args = eventParameters(node.tag, camelize(prop.name))
              .map(() => 'string')
              .join(', ')
            const values = `<[${args}]>`
            if (isFunction(file.text.slice(prop.written.start, prop.written.end)))
              embed(`;${ON}${values}(`, prop.written, '\n)\n')
            else embed(`;${DO}${values}(($event) => {`, prop.written, '\n})\n')
          } else if (prop.kind === 'event') embed(';(() => {', prop.written, '\n})\n')
          else if (prop.kind !== 'static') embed(';(', prop.written, ')\n')
        }
      } else {
        shown(node, component)
      }
      const given = (slot: string, scope: Range | undefined, body: TemplateNode[]) => {
        if (!scope || component === undefined) {
          body.forEach(write)
          return
        }
        embed(
          '{\nconst ',
          scope,
          ` = null! as __MavisSlot<typeof ${component}, ${JSON.stringify(slot)}>\n`,
        )
        body.forEach(write)
        text.add('}\n')
      }
      given('default', node.scope, node.children)
      for (const content of node.slots ?? []) given(content.slot, content.scope, content.body)
    } else if (node.kind === 'slot') {
      if (node.values) {
        text.add(`;if (${NEVER}) return { ${JSON.stringify(node.name)}: {`)
        for (const value of node.values)
          embed(` ${JSON.stringify(value.name)}: (`, value.written, '\n),')
        text.add(' } }\n')
      }
      node.fallback.forEach(write)
    } else if (node.kind === 'condition') {
      node.branches.forEach((branch, position) => {
        const opening = position === 0 ? ';if (' : 'else if ('
        if (branch.condition) embed(opening, branch.condition, ') {\n')
        else text.add('else {\n')
        branch.body.forEach(write)
        text.add('}\n')
      })
    } else {
      embed('for (const [', node.item, '')
      if (node.index) embed(', ', node.index, '')
      embed(`] of ${EACH}(`, node.source, ')) {\n')
      if (node.key) embed(';(', node.key, ')\n')
      node.body.forEach(write)
      text.add('}\n')
    }
  }

  write(template)
  text.add('}\n')
  return { ...text.finish(), scriptEnd, embedded }
}

/** The name a script gave the component that a tag means: `TodoRow` for `<todo-row>` too. */
export function componentNamed(tag: string, { components, natives }: Outline): string | undefined {
  const camel = camelize(tag)
  const pascal = camel.charAt(0).toUpperCase() + camel.slice(1)
  const names = [
    ...components.map(({ name }) => name),
    ...natives.filter((name) => /^[A-Z]/.test(name)),
  ]
  return names.find((name) => name === tag || name === pascal)
}

/** `item-removed` as a script spells it, `itemRemoved`. */
export function camelize(name: string): string {
  return name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
}

/** The ways Vue takes one name to be written: as it is, as a script would and as a tag would. */
function spellings(name: string): string[] {
  const hyphenated = name.replace(/\B([A-Z])/g, '-$1').toLowerCase()
  return [...new Set([name, camelize(name), hyphenated])]
}

/**
 * Whether a handler is a function to call with what the event hands over, and not statements to
 * run. Vue tells the two apart by how the handler is written, before anything is typed.
 */
function isFunction(handler: string): boolean {
  const source = ts.createSourceFile('handler.ts', `(${handler}\n)`, ts.ScriptTarget.ES2022)
  const [only] = source.statements
  if (!only || source.statements.length > 1 || !ts.isExpressionStatement(only)) return false
  if (!ts.isParenthesizedExpression(only.expression) || only.end < source.end) return false
  const written = only.expression.expression
  return (
    ts.isArrowFunction(written) ||
    ts.isFunctionExpression(written) ||
    ts.isIdentifier(written) ||
    ts.isPropertyAccessExpression(written)
  )
}
