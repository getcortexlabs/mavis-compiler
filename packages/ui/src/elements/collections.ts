import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Each } from '../element.js'
import type { ElementReader } from './reader.js'

export function nativeList(element: ElementReader): ir.NativeList | undefined {
  const nodes = element.nodes()
  const [written] = nodes
  const item = written?.kind === 'each' ? listItem(element, written) : undefined
  const loop = item ? item.loop : written
  const style = element.box()
  if (style.height === undefined)
    element.refuse(
      'unsupported-layout',
      'A List needs a bounded height from its parent or its own height',
    )
  if (nodes.length !== 1 || loop?.kind !== 'each' || !loop.key || loop.children.length !== 1) {
    element.refuse(
      'unsupported-layout',
      'A List takes one keyed repetition with one row component or layout per item',
    )
    return
  }
  if (loop.key.type.kind !== 'string' && !ir.isNumeric(loop.key.type)) {
    element.refuse('unsupported-layout', 'A list row key must be a string or number')
    return
  }
  let identity = loop.key
  while (identity.kind === 'member') identity = identity.of
  if (identity.kind !== 'local' || identity.name !== loop.item) {
    element.refuse(
      'unsupported-key',
      'Use the item or one of its fields as the stable identity of a List row',
    )
    return
  }
  const placed = element.place(loop, { width: 'room', height: 'content' })
  const rows =
    placed?.kind === 'each' && item?.wrap
      ? { ...placed, children: placed.children.map(item.wrap) }
      : placed
  const initialAnchor = element.constant('initialAnchor', ['start', 'end'])
  const followEnd = element.boolean('followEnd')
  const scrollTo = element.attribute('scrollTo')
  const scrollAlign = element.constant('scrollAlign', ['start', 'center', 'end'])
  const scrollTrigger = element.attribute('scrollTrigger')
  if (
    scrollTo &&
    scrollTo.type.kind !== loop.key.type.kind &&
    !(ir.isNumeric(scrollTo.type) && ir.isNumeric(loop.key.type))
  )
    element.refuse('unsupported-key', 'scrollTo must have the same type as the list key')
  if ((scrollAlign || scrollTrigger) && !scrollTo)
    element.refuse('unsupported-layout', 'scrollAlign and scrollTrigger require scrollTo')
  if (scrollTrigger && !ir.isNumeric(scrollTrigger.type))
    element.refuse('unsupported-value', 'scrollTrigger needs a number')
  const reorder = element.boolean('reorder')
  const plain = element.flexes ? unadorned(element) : undefined
  const endReached = element.event('endReached')
  const anchored = initialAnchor || followEnd || scrollTo
  if (anchored && (reorder || item?.deletes))
    element.refuse(
      'unsupported-layout',
      'A List that keeps its place with initialAnchor, followEnd or scrollTo does not reorder or delete its rows yet',
    )
  const moved = loop.items
  if (reorder && !isPlace(moved))
    element.refuse(
      'unsupported-layout',
      'A List reorders the rows of an array it can change: a state, a field of one, or a prop bound with v-model',
    )
  if (reorder && item?.acts)
    element.refuse(
      'unsupported-layout',
      'Holding a row either moves it or opens its actions: a List with reorder has no actions on its rows',
    )
  const position = {
    ...(initialAnchor && { initialAnchor }),
    ...(followEnd && { followEnd: true as const }),
    ...(scrollTo && { scrollTo }),
    ...(scrollAlign && { scrollAlign }),
    ...(scrollTrigger && { scrollTrigger }),
    ...(reorder && isPlace(moved) && { reorder: moved }),
    ...(endReached && { endReached }),
  }
  return rows?.kind === 'each'
    ? { kind: 'list', rows, ...(plain && { plain }), ...position, style, span: element.span }
    : undefined
}

/** The rows of a FlatList, which has nothing of its own around them but the padding it is given. */
function unadorned(element: ElementReader): NonNullable<ir.NativeList['plain']> {
  const points = (name: string) => Number(element.written(name) ?? '0')
  const padding = {
    top: points('contentTop'),
    trailing: points('contentRight'),
    bottom: points('contentBottom'),
    leading: points('contentLeft'),
  }
  return {
    spacing: points('contentGap'),
    ...(Object.values(padding).some(Boolean) && { padding }),
  }
}

const isPlace = (value: ir.Expression): value is ir.Place =>
  value.kind === 'state' || value.kind === 'member' || value.kind === 'prop'

/**
 * The row of a List written as a ListItem: what its parts say, and the repetition of what it
 * holds, which each row of the list is put back in.
 */
function listItem(element: ElementReader, loop: Each) {
  const [row, ...others] = loop.children
  if (row?.kind !== 'element' || row.tag !== 'ListItem' || others.length > 0) return undefined
  const item = element.part(row)
  const deletes = item.event('delete')
  const names = item.attribute('actions')
  const chosen = item.handler('action')
  const content = item.nodes()
  item.finish()
  if (content.length !== 1) {
    item.refuse('unsupported-layout', 'A ListItem holds one row component or layout')
    return undefined
  }
  if (names && (names.type.kind !== 'array' || names.type.element.kind !== 'string'))
    item.refuse('unsupported-value', 'The actions of a ListItem are an array of their names')
  if (!names !== !chosen)
    item.refuse(
      'unsupported-layout',
      'A ListItem with actions runs one function with the name chosen: give it both actions and action',
    )
  const acts =
    names && chosen
      ? { names, parameter: chosen.parameters[0] ?? 'action', body: chosen.body }
      : undefined
  const wrap = (content: ir.View): ir.View => ({
    kind: 'listItem',
    content,
    ...(deletes && { delete: deletes }),
    ...(acts && { actions: acts }),
    span: row.span,
  })
  return { loop: { ...loop, children: content }, wrap, deletes, acts }
}

/** A ListItem is the row of a List, which has it as its one keyed repetition. */
export function misplacedListItem(element: ElementReader): undefined {
  element.nodes()
  element.refuse(
    'unsupported-layout',
    'A ListItem is the row of a List: write it as the one keyed repetition the List holds',
  )
  return undefined
}

export function picker(element: ElementReader): ir.Picker | undefined {
  const selection = element.model('string')
  const options = element.attribute('options')
  const label = element.attribute('label')
  const style = element.box()
  if (options?.type.kind !== 'array' || options.type.element.kind !== 'string') {
    element.refuse('unsupported-value', 'Picker options must be a list of distinct strings')
    return
  }
  if (
    options.kind === 'array' &&
    options.elements.every((item) => item.kind === 'literal') &&
    new Set(options.elements.map((item) => item.kind === 'literal' && item.value)).size !==
      options.elements.length
  ) {
    element.refuse('unsupported-value', 'Picker options must be distinct')
    return
  }
  if (!label || label.type.kind !== 'string') {
    element.refuse('unsupported-value', 'A Picker needs a text label')
    return
  }
  return selection && { kind: 'picker', selection, options, label, style, span: element.span }
}

export function datePicker(element: ElementReader): ir.DatePicker | undefined {
  const value = element.model('string')
  const label = element.string('label')
  const style = element.box()
  const time = element.tag === 'TimePicker' ? { time: true as const } : {}
  return value && label && { kind: 'datePicker', value, label, ...time, style, span: element.span }
}

export function slider(element: ElementReader): ir.Slider | undefined {
  const value = element.model('number')
  const min = element.attribute('min') ?? literal(0)
  const max = element.attribute('max') ?? literal(1)
  const step = element.attribute('step')
  for (const [name, given] of [
    ['min', min],
    ['max', max],
    ['step', step],
  ] as const)
    if (given && !ir.isNumeric(given.type))
      element.refuse('unsupported-value', `The ${name} of a Slider is a number`)
  const style = element.box()
  return (
    value && {
      kind: 'slider',
      value,
      min,
      max,
      ...(step && { step }),
      style,
      span: element.span,
    }
  )
}

const literal = (value: number): ir.Expression => ({
  kind: 'literal',
  value,
  type: { kind: 'integer' },
})

export function menu(element: ElementReader): ir.Menu | undefined {
  const label = element.string('label')
  const names = element.attribute('actions')
  const chosen = element.handler('action')
  const style = element.box()
  if (!names || !chosen) {
    element.refuse(
      'unsupported-layout',
      'A Menu has the names of its actions, and runs one function with the name chosen: give it both actions and action',
    )
    return undefined
  }
  if (names.type.kind !== 'array' || names.type.element.kind !== 'string') {
    element.refuse('unsupported-value', 'The actions of a Menu are an array of their names')
    return undefined
  }
  const actions = { names, parameter: chosen.parameters[0] ?? 'action', body: chosen.body }
  return label && { kind: 'menu', label, actions, style, span: element.span }
}

/** A web page or a video, from the address in `src`. */
export function media(
  element: ElementReader,
  kind: 'web' | 'video',
): ir.WebPage | ir.Video | undefined {
  const source = element.string('src')
  const style = element.box()
  return source && { kind, source, style, span: element.span }
}

export function mapView(element: ElementReader): ir.MapView | undefined {
  const latitude = element.attribute('latitude')
  const longitude = element.attribute('longitude')
  const zoom = element.attribute('zoom')
  const title = element.string('title')
  const style = element.box()
  if (!latitude || !longitude) {
    element.refuse('unsupported-value', 'A Map shows the place at its latitude and longitude')
    return undefined
  }
  for (const [name, given] of [
    ['latitude', latitude],
    ['longitude', longitude],
    ['zoom', zoom],
  ] as const)
    if (given && !ir.isNumeric(given.type))
      element.refuse('unsupported-value', `The ${name} of a Map is a number`)
  return {
    kind: 'map',
    latitude,
    longitude,
    ...(zoom && { zoom }),
    ...(title && { title }),
    style,
    span: element.span,
  }
}
