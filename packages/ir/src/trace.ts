import type * as ir from './index.js'
import { holdsObjects } from './type.js'
import { operands } from './visit.js'

/** What running some statements reads and changes, through the functions that they call. */
export interface Trace {
  /** What to watch so as to know when anything that was read has changed. */
  reads: ir.Expression[]
  /** Something that is both read and changed, when there is any. */
  own: string | undefined
  /** Why what is read cannot all be known before running, when it cannot. */
  unknown: string | undefined
  /** An event that running them raises, when they raise any. */
  raised: string | undefined
}

/** Where a value is: a state, a computed value, a prop, or what is reached from one of them. */
interface Located {
  path: string
  root: ir.StateReference | ir.ComputedReference | ir.PropReference
  /** The value as the statements read it, and how the view reads the same from outside them. */
  value: ir.Expression
  outside(value: ir.Expression): ir.Expression
}

/** The locals that stand for an object which state holds. */
type Names = ReadonlyMap<string, Located>

const NONE: Names = new Map()

const fieldOf = (model: string, name: string) => `${model}.${name}`

export function trace(body: ir.Statement[], component: ir.Component): Trace {
  const watched = new Map<string, ir.Expression>()
  const read = new Set<string>()
  const changed = new Map<string, string>()
  const entered = new Set<string>()
  let unknown: string | undefined
  let raised: string | undefined

  /** A computed value is read with all that it is made of. */
  const follow = ({ kind, name }: Located['root']) => {
    if (read.has(name)) return
    read.add(name)
    const computed =
      kind === 'computed'
        ? component.computed.find((candidate) => candidate.name === name)
        : undefined
    if (computed) reading(computed.value, NONE, false)
  }

  /** A field is read on whichever object has it, since two names may be for one object. */
  const fields = (node: ir.Expression) => {
    for (let at = node; at.kind === 'member'; at = at.of) {
      if (at.of.type.kind === 'object') read.add(fieldOf(at.of.type.name, at.name))
    }
  }

  const reading = (node: ir.Expression, names: Names, isWatched: boolean): void => {
    if (node.kind === 'local') return
    if (node.kind === 'invoke') enter(node.function, isWatched)
    if (
      node.kind === 'traverse' ||
      node.kind === 'fold' ||
      node.kind === 'find' ||
      node.kind === 'sorted'
    ) {
      return traversing(node, names, isWatched)
    }
    fields(node)
    const located = locate(node, names)
    if (located) {
      follow(located.root)
      if (isWatched) watched.set(located.path, located.outside(located.value))
      return
    }
    if (node.kind === 'member' && isWatched) {
      unknown ??= 'it reads an object that it only gets as it runs'
    }
    for (const operand of operands(node)) reading(operand, names, isWatched)
  }

  /** The element stands for all of them, when they are objects of an array that state holds. */
  const traversing = (
    node: ir.Traversal | ir.Fold | ir.Find | ir.Sorted,
    names: Names,
    isWatched: boolean,
  ) => {
    reading(node.of, names, isWatched)
    if (node.kind === 'fold') reading(node.initial, names, isWatched)
    if (node.kind === 'find' && node.fallback) reading(node.fallback, names, isWatched)
    if (node.kind === 'sorted') {
      if (node.compare) comparing(node.of, node.compare, names, isWatched)
      return
    }
    const others = node.kind === 'fold' ? node.total : node.index
    const inside = itemsOf(node.of, [node.item], names)
    if (others !== undefined) inside.delete(others)
    reading(node.body, inside, isWatched)
  }

  /** Both elements that a comparator is given stand for all of them. */
  const comparing = (of: ir.Expression, compare: ir.Comparator, names: Names, isWatched: boolean) =>
    reading(compare.body, itemsOf(of, [compare.first, compare.second], names), isWatched)

  const change = (place: ir.Place, names: Names, isWatched: boolean) => {
    if (place.kind === 'local') return
    if (place.kind === 'state' || place.kind === 'prop') {
      changed.set(place.name, place.name)
      return
    }
    const model = place.of.type.kind === 'object' ? place.of.type.name : ''
    const shown = locate(place, names)?.path ?? `the ${place.name} of a ${model}`
    changed.set(fieldOf(model, place.name), shown)
    reading(place.of, names, isWatched)
  }

  const enter = (name: string, isWatched: boolean) => {
    const key = `${name} ${isWatched}`
    if (entered.has(key)) return
    entered.add(key)
    const declared = component.functions.find((candidate) => candidate.name === name)
    if (!declared) return
    if (isWatched && declared.parameters.some((parameter) => holdsObjects(parameter.type))) {
      unknown ??= `it calls ${name}, which is handed an object`
    }
    run(declared.body, NONE, isWatched)
  }

  const run = (statements: ir.Statement[], names: Names, isWatched: boolean) => {
    let inside = names
    for (const node of statements) {
      const reads = (value: ir.Expression) => reading(value, inside, isWatched)
      switch (node.kind) {
        case 'let': {
          reads(node.value)
          const held = node.mutable ? undefined : locate(node.value, inside)
          const next = new Map(inside)
          if (held && node.type.kind === 'object') next.set(node.name, held)
          else next.delete(node.name)
          inside = next
          break
        }
        case 'assign':
          if (node.operator !== '=') reads(node.target)
          change(node.target, inside, isWatched)
          reads(node.value)
          break
        case 'append':
          reads(node.target)
          change(node.target, inside, isWatched)
          reads(node.value)
          break
        case 'remove':
          reads(node.target)
          change(node.target, inside, isWatched)
          reads(node.start)
          reads(node.count)
          break
        case 'put':
          reads(node.target)
          change(node.target, inside, isWatched)
          reads(node.key)
          reads(node.value)
          break
        case 'delete':
          reads(node.target)
          change(node.target, inside, isWatched)
          reads(node.key)
          break
        case 'together':
          run(node.tasks, inside, isWatched)
          break
        case 'http':
          reads(node.url)
          if (node.query) reads(node.query)
          if (node.body) reads(node.body)
          if (node.headers) reads(node.headers)
          for (const h of node.handlers) run(h.body, inside, h.event === 'start' && isWatched)
          break
        case 'call':
          node.arguments.forEach(reads)
          enter(node.function, isWatched)
          break
        case 'emit':
          node.arguments.forEach(reads)
          raised ??= node.event
          break
        case 'sort':
          reads(node.target)
          change(node.target, inside, isWatched)
          if (node.compare) comparing(node.target, node.compare, inside, isWatched)
          break
        case 'iterate': {
          reads(node.of)
          const nested = itemsOf(node.of, [node.item], inside)
          if (node.index !== undefined) nested.delete(node.index)
          run(node.body, nested, isWatched)
          break
        }
        case 'while':
          reading(node.condition, inside, isWatched)
          run(node.body, inside, isWatched)
          break
        case 'try':
          run(node.body, inside, isWatched)
          if (node.recover) run(node.recover.body, inside, isWatched)
          if (node.always) run(node.always, inside, isWatched)
          break
        case 'throw':
          reads(node.message)
          break
        case 'log':
          reads(node.message)
          break
        case 'startTimer':
        case 'sleep':
          reads(node.delay)
          break
        case 'stopTimer':
          reads(node.id)
          break
        case 'motion':
          run(node.body, inside, isWatched)
          if (node.ended) run(node.ended.body, inside, isWatched)
          break
        case 'animate':
          change(node.target, inside, isWatched)
          reads(node.to)
          if (node.curve.kind === 'tween') reads(node.curve.duration)
          break
        case 'atOnce':
          for (const body of node.bodies) run(body, inside, isWatched)
          break
        case 'still':
          break
        case 'send':
          reads(node.url)
          if (node.query) reads(node.query)
          if (node.body) reads(node.body)
          if (node.headers) reads(node.headers)
          if (node.files) reads(node.files)
          break
        case 'loop': {
          reads(node.variable.value)
          const nested = new Map(inside)
          nested.delete(node.variable.name)
          reading(node.condition, nested, isWatched)
          run([...node.body, node.step], nested, isWatched)
          break
        }
        case 'if':
          reads(node.condition)
          run(node.then, inside, isWatched)
          run(node.else, inside, isWatched)
          break
        case 'return':
          if (node.value) reads(node.value)
          break
      }
    }
  }

  run(body, NONE, true)
  const own = [...changed].find(([key]) => read.has(key))?.[1]
  return { reads: [...watched.values()], own, unknown, raised }
}

function locate(node: ir.Expression, names: Names): Located | undefined {
  if (node.kind === 'state' || node.kind === 'computed' || node.kind === 'prop') {
    return { path: node.name, root: node, value: node, outside: (value) => value }
  }
  if (node.kind === 'local') return names.get(node.name)
  const holder = node.kind === 'member' ? locate(node.of, names) : undefined
  return holder && node.kind === 'member'
    ? {
        ...holder,
        path: `${holder.path}.${node.name}`,
        value: { ...node, of: holder.value },
      }
    : undefined
}

/**
 * The array whose elements a traversal goes through. Filtering, slicing or sorting one leaves
 * elements of its own.
 */
function elements(node: ir.Expression, names: Names): Located | undefined {
  const isOwn =
    (node.kind === 'traverse' && node.method === 'filter') ||
    node.kind === 'slice' ||
    node.kind === 'sorted'
  return isOwn ? elements(node.of, names) : locate(node, names)
}

/** The names in reach inside a function given elements of an array, each standing for them all. */
function itemsOf(of: ir.Expression, items: string[], names: Names): Map<string, Located> {
  const inside = new Map(names)
  const array = elements(of, names)
  const type = of.type.kind === 'array' ? of.type.element : undefined
  for (const item of items) {
    inside.delete(item)
    if (array && type?.kind === 'object') inside.set(item, element(array, item, type))
  }
  return inside
}

/** From outside, what is read on each element is read on every one of them. */
function element(array: Located, item: string, type: ir.Type): Located {
  return {
    path: `${array.path}[]`,
    root: array.root,
    value: { kind: 'local', name: item, type },
    outside: (value) =>
      array.outside({
        kind: 'traverse',
        method: 'map',
        of: array.value,
        item,
        index: undefined,
        body: value,
        type: { kind: 'array', element: value.type },
      }),
  }
}
