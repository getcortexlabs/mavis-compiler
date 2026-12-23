import type * as ir from '@getcortexlabs/mavis-compiler-ir'

/**
 * What a template says, before any of its tags is given a meaning. A tag that names another
 * component already has one.
 */
export type Node = Element | Instance | Slot | When | Each

export interface Element {
  kind: 'element'
  history?: ir.Button['history']
  menu?: ir.Pressable['menu']
  preparation?: ir.Pressable['preparation']
  pageScroll?: string
  zoomRoute?: ir.Expression
  /** Placed as React Native places its views, by the flexbox of what holds it. */
  flexes?: true
  tag: string
  /** The tag as it was written, when it is the element of another vocabulary, as `<StackLayout>`. */
  written?: string
  attributes: Attribute[]
  events: Event[]
  /** What `v-model` keeps the element's value in. */
  model: Model | undefined
  children: Node[]
  span: ir.Span
}

/**
 * A component shown here. Its attributes are the ones its component has no prop for, which only
 * a layout around it can have a use for.
 */
export interface Instance {
  kind: 'instance'
  shown: ir.Instance
  attributes: Attribute[]
  /** What it is given for its slots, laid out in the room that each slot has in its component. */
  slots?: Given[]
  span: ir.Span
}

/** What a template gives one slot of a component that it shows. */
export interface Given {
  slot: string
  /** The locals it gives the values that a scoped slot hands it. */
  values?: ir.SlotValue[]
  children: Node[]
  span: ir.Span
}

export type Slot = Omit<ir.Slot, 'fallback'> & { fallback: Node[] }

export interface Model {
  /** Missing when it was refused, so the element is not told that it has no `v-model`. */
  place: ir.ControlValue | undefined
  span: ir.Span
}

export type When = Omit<ir.When, 'then' | 'else'> & { then: Node[]; else: Node[] }

export type Each = Omit<ir.Each, 'children'> & { children: Node[] }

export interface Attribute {
  name: string
  value: ir.Expression
  span: ir.Span
  /** The name it was written with, when that is the name of another vocabulary, as `hint`. */
  written?: string
}

export interface Event {
  name: string
  parameters?: string[]
  action: ir.Statement[]
  span: ir.Span
}

/** Parameters delivered by native HTTP events in declaration order. */
export function requestParameters(event: string): string[] {
  if (event === 'error') return ['message']
  if (event === 'fieldError') return ['field', 'message']
  return []
}

/**
 * The elements whose events give texts: a request's error, a socket's message, and the action
 * chosen on the row of a list.
 */
export const SENDING = new Set(['Request', 'Socket', 'ListItem', 'Menu'])

/** The texts the event of a Request, a Socket or a ListItem gives, in their order. */
export function eventParameters(tag: string, event: string): string[] {
  if (tag === 'Socket') return event === 'message' ? ['text'] : event === 'error' ? ['message'] : []
  if (tag === 'ListItem' || tag === 'Menu') return event === 'action' ? ['name'] : []
  return requestParameters(event)
}

/** Elements whose children may form a single interpolated label. */
export function acceptsTextChildren(tag: string): boolean {
  return tag === 'Text' || tag === 'Button' || tag === 'Label'
}
