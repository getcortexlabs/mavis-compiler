import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, refuse, type Holder, type Site } from '../site.js'
import { handlerName, identifier, typeName, viewName } from '../swift.js'
import { expression } from './expression.js'

/** A slot as the view takes it: a view built where the view is shown, of a type it is generic over. */
export interface SlotParameter {
  slot: ir.SlotDeclaration
  /** The property that holds it. */
  name: string
  type: string
}

/** Types that a view writes by name, which a type the view is generic over would hide. */
const WRITTEN = new Set([
  'Binding',
  'Color',
  'EdgeInsets',
  'EmptyView',
  'GlassGroup',
  'Image',
  'Label',
  'NavigationStack',
  'Optional',
  'Rectangle',
  'ScrollView',
  'ViewBuilder',
  'ZStack',
])

/** The property a slot is kept in: `content` for the default one, as in SwiftUI's own containers. */
export function slotMember(slot: string): string {
  return identifier(word(slot))
}

function word(slot: string): string {
  if (slot === ir.DEFAULT_SLOT) return 'content'
  return slot.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
}

/** The slots of a component, the default one first so that it can be the trailing closure. */
export function slotParameters(node: ir.Component, site: Site): SlotParameter[] {
  const declared = node.slots ?? []
  const ordered = [
    ...declared.filter(({ name }) => name === ir.DEFAULT_SLOT),
    ...declared.filter(({ name }) => name !== ir.DEFAULT_SLOT),
  ]
  const { props, state, computed, functions, events } = node
  const taken = new Set([...props, ...state, ...computed, ...functions].map(({ name }) => name))
  for (const { name } of events) taken.add(handlerName(name))
  const types = new Set([...site.models.keys(), ...site.components.keys()])
  for (const { name } of node.models) types.add(name)
  return ordered.map((slot) => {
    const here = at(site, slot.span)
    const name = slotMember(slot.name)
    const type = word(slot.name).charAt(0).toUpperCase() + word(slot.name).slice(1)
    if (taken.has(name) || name === 'body') {
      refuse(
        here,
        'reserved-name',
        `The ${slot.name} slot is ${name} in the view, which is already the name of something else`,
      )
    } else if (types.has(type) || WRITTEN.has(type) || /^(Mv|Mavis)/.test(type)) {
      refuse(
        here,
        'reserved-name',
        `The ${slot.name} slot would be a type named ${type}, which is taken`,
      )
    } else {
      viewName(type, here)
    }
    taken.add(name)
    types.add(type)
    return { slot, name, type }
  })
}

/** `<Content: View, Footer: View>`. */
export function generics(parameters: SlotParameter[]): string {
  if (parameters.length === 0) return ''
  return `<${parameters.map(({ type }) => `${type}: View`).join(', ')}>`
}

/** What holds a slot that is left out with a fallback is nothing, so that the fallback shows. */
export function stored({ slot, name, type }: SlotParameter): string {
  if (slot.parameters?.length) {
    const built = `(${handed(slot)}) -> ${type}`
    return `let ${name}: ${slot.fallback ? `(${built})?` : built}`
  }
  return `let ${name}: ${type}${slot.fallback ? '?' : ''}`
}

/** The types of the values a scoped slot hands to what it is given. */
function handed(slot: ir.SlotDeclaration): string {
  return (slot.parameters ?? []).map(({ type }) => typeName(type)).join(', ')
}

/** What a scoped slot hands, in the order its declaration takes them. */
export function slotArguments(
  slot: ir.Slot,
  declared: ir.SlotDeclaration | undefined,
  written: (value: ir.Expression) => string,
): string {
  if (!declared?.parameters?.length) return ''
  const values = declared.parameters.map(({ name }) => {
    const argument = slot.arguments?.find((each) => each.name === name)
    return argument ? written(argument.value) : ''
  })
  return `(${values.join(', ')})`
}

/** `{ item, _ in`, the start of what is given to a scoped slot, or `{`. */
export function slotOpening(
  declared: ir.SlotDeclaration | undefined,
  content: ir.SlotContent,
  local: (name: string) => string,
): string {
  if (!declared?.parameters?.length) return '{'
  const names = declared.parameters.map(({ name }) => {
    const taken = content.values?.find((value) => value.name === name)
    return taken ? local(taken.local) : '_'
  })
  return `{ ${names.join(', ')} in`
}

/**
 * The initializers of a view with slots: one that is given every slot, built from closures as
 * SwiftUI's own containers are, and one for each set of slots that is left out where the view is
 * shown, in an extension where those are `EmptyView`. A view that nothing shows is given none.
 */
export function initializers(
  node: ir.Component,
  parameters: SlotParameter[],
  site: Site,
): { given: string[]; extensions: string[][] } {
  const write = (omitted: ReadonlySet<string>) => {
    const signature = [
      ...node.props.map(
        (prop) =>
          `${identifier(prop.name)}: ${typeName(prop.type)}${prop.default && !prop.bound ? ` = ${expression(prop.default, site)}` : ''}`,
      ),
      ...node.events.map((event) => {
        const values = event.parameters.map(({ type }) => typeName(type))
        const ignored = values.length > 0 ? `{ ${values.map(() => '_').join(', ')} in }` : '{}'
        return `${handlerName(event.name)}: @escaping (${values.join(', ')}) -> Void = ${ignored}`
      }),
      ...parameters
        .filter(({ slot }) => !omitted.has(slot.name))
        .map(({ slot, name, type }) =>
          slot.parameters?.length
            ? `@ViewBuilder ${name}: @escaping (${handed(slot)}) -> ${type}`
            : `@ViewBuilder ${name}: () -> ${type}`,
        ),
    ]
    const assigned = [
      ...node.props.map(({ name }) => identifier(name)),
      ...node.events.map(({ name }) => handlerName(name)),
    ].map((name) => `self.${name} = ${name}`)
    for (const { slot, name } of parameters) {
      const values = slot.parameters ?? []
      const empty = values.length
        ? `{ ${values.map(() => '_').join(', ')} in EmptyView() }`
        : 'EmptyView()'
      const left = slot.fallback ? 'nil' : empty
      const kept = values.length ? name : `${name}()`
      assigned.push(`self.${name} = ${omitted.has(slot.name) ? left : kept}`)
    }
    const oneLine = `init(${signature.join(', ')}) {`
    const opening =
      oneLine.length <= 96
        ? [oneLine]
        : [
            'init(',
            ...signature.map((line, i) => `    ${line}${i < signature.length - 1 ? ',' : ''}`),
            ') {',
          ]
    return [...opening, ...assigned.map((line) => `    ${line}`), '}']
  }
  const extensions = omissions(node, parameters, site).map((omitted) => {
    const types = parameters
      .filter(({ slot }) => omitted.has(slot.name))
      .map(({ type }) => `${type} == EmptyView`)
    return [
      `extension ${identifier(node.name)} where ${types.join(', ')} {`,
      ...write(omitted).map((line) => `    ${line}`),
      '}',
    ]
  })
  return { given: write(new Set()), extensions }
}

/** The sets of slots that are left out where the component is shown, all of them if nowhere. */
function omissions(
  node: ir.Component,
  parameters: SlotParameter[],
  site: Site,
): ReadonlySet<string>[] {
  const found = new Map<string, Set<string>>()
  let isShown = false
  for (const shower of site.components.values()) {
    ir.visitViews([shower.view], {
      view(view) {
        if (view.kind !== 'instance' || view.component !== node.name) return
        isShown = true
        const omitted = parameters
          .map(({ slot }) => slot.name)
          .filter((name) => !view.slots?.some(({ slot }) => slot === name))
        if (omitted.length > 0) found.set(omitted.join(' '), new Set(omitted))
      },
    })
  }
  if (!isShown) return [new Set(parameters.map(({ slot }) => slot.name))]
  return [...found.values()]
}

/** What holds a slot of a component, for what it does with the views it is given. */
export function slotHolder(component: string, slot: string, site: Site): Holder | undefined {
  const holders = ir.slotHolders(site.components, component, slot).map(holderOf)
  const [first] = holders
  if (holders.some((holder) => holder !== first)) {
    refuse(
      site,
      'unsupported-slot',
      `The ${slot} slot of ${component} is in places that lay out what it is given in different ways`,
    )
  }
  return first
}

function holderOf(view: ir.View): Holder | undefined {
  if (view.kind === 'stack') return view.axis
  if (view.kind === 'layers') return 'layers'
  return view.kind === 'pressable' ? 'vertical' : undefined
}
