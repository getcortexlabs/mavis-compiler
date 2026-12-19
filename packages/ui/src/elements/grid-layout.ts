import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Node } from '../element.js'
import type { ElementReader } from './reader.js'
import type { Offer, Room } from './room.js'

type Track = { kind: 'auto' } | { kind: 'star'; weight: number } | { kind: 'fixed'; points: number }

const CODE = 'unsupported-grid'

const AXES = {
  horizontal: { extent: 'width', at: 'col', track: 'column' },
  vertical: { extent: 'height', at: 'row', track: 'row' },
} as const

/** One cell that every child has the whole of, as far as it stretches. */
const CELL: Room = { width: 'room', height: 'room' }

/**
 * With no rows and no columns, its children are on top of one another in its one cell. With one
 * row of columns or one column of rows it is a stack: a `*` track fills along it, an `auto` one is
 * as large as what it holds, and a number is that many points. The one row of a grid of columns
 * may be said: `*`, or `auto` where the grid is only as tall as that row anyway.
 */
export function gridLayout(element: ElementReader): ir.Stack | ir.Layers | undefined {
  const columns = tracks(element, 'columns')
  const rows = tracks(element, 'rows')
  const style = element.box()
  const nodes = element.nodes()
  const isOne = (list: Track[], extent: 'width' | 'height') => {
    const [only] = list
    if (list.length !== 1) return list.length === 0
    return only?.kind === 'star' || (only?.kind === 'auto' && style[extent] === undefined)
  }
  const isOneRow = isOne(rows, 'height')
  const isOneColumn = isOne(columns, 'width')
  if (isOneRow && isOneColumn) {
    const children = nodes.flatMap((child) => element.place(child, CELL) ?? [])
    return { kind: 'layers', style, children, span: element.span }
  }
  if (columns.length > 1 && rows.length > 1 && !columns.some((t) => t.kind === 'auto'))
    return matrix(element, columns, rows, nodes, style)
  const axis =
    columns.length > 1 && isOneRow
      ? 'horizontal'
      : rows.length > 1 && isOneColumn
        ? 'vertical'
        : undefined
  if (!axis) {
    element.refuse(
      CODE,
      rows.length > 1 && columns.some((track) => track.kind === 'auto')
        ? `A ${element.writtenTag} with multiple rows needs fixed or proportional columns instead of auto`
        : 'Use a single axis or give the Grid at least two rows and two columns',
    )
    return undefined
  }

  const along = axis === 'horizontal' ? columns : rows
  const { extent, at, track } = AXES[axis]
  const weights = along.flatMap((spec) => (spec.kind === 'star' ? [spec.weight] : []))
  const unequal = new Set(weights).size > 1
  if (weights.length > 0 && style[extent] === undefined) {
    element.refuse(
      CODE,
      `A * ${track} shares the ${extent} of its ${element.tag}, and this one is only as large as what it holds: let it stretch or give it a ${extent}`,
    )
  }

  const offers: Offer[] = along.map((spec) => {
    if (spec.kind === 'auto') return 'content'
    return { size: spec.kind === 'star' ? 'fill' : spec.points }
  })
  const held: (Node | undefined)[] = along.map(() => undefined)
  const misplaced = (child: Node, message: string) => {
    element.report({ code: CODE, message, span: child.span })
    return true
  }
  const isRefused = nodes.map((node) => {
    // Keep fixed and proportional tracks in place when their only child is hidden.
    const child =
      element.writtenTag === 'GridLayout' &&
      node.kind === 'when' &&
      node.then.length === 1 &&
      node.else.length === 0
        ? node.then[0]!
        : node
    if (child.kind === 'when' || child.kind === 'each') {
      return misplaced(
        child,
        `A child of a ${element.tag} with ${track}s cannot be under v-if or v-for yet`,
      )
    }
    if (child.kind === 'slot') {
      return misplaced(child, `A ${element.tag} with ${track}s cannot hold a slot yet`)
    }
    const cell = child.attributes.find(({ name }) => name === at)
    const written = cell?.value.kind === 'literal' ? String(cell.value.value) : ''
    const position = cell ? (/^\d+$/.test(written) ? Number(written) : NaN) : 0
    if (!(position < along.length)) {
      return misplaced(child, `${at} is the number of one of the ${along.length} ${track}s, from 0`)
    }
    if (held[position]) {
      return misplaced(
        child,
        `Two children in ${track} ${position}: one on top of another is not supported yet`,
      )
    }
    const content = { ...child, attributes: child.attributes.filter((other) => other !== cell) }
    held[position] = node.kind === 'when' ? { ...node, then: [content] } : content
    return false
  })
  const children = held.flatMap((child, position) => {
    if (!child) {
      if (!isRefused.includes(true)) {
        element.refuse(CODE, `Nothing is in ${track} ${position}, which is not supported yet`)
      }
      return []
    }
    const room: Room =
      axis === 'horizontal'
        ? { width: offers[position]!, height: 'room' }
        : { width: 'room', height: offers[position]! }
    const spec = along[position]!
    // A NativeScript child can be smaller than the cell, including when a CSS rule
    // sizes it. Keep that cell independent of its content.
    if (spec.kind !== 'auto' && (unequal || element.writtenTag === 'GridLayout')) {
      const size = spec.kind === 'star' ? 'fill' : spec.points
      const content = element.place(child, CELL)
      if (!content) return []
      const across = axis === 'horizontal' ? 'height' : 'width'
      const cell: ir.Layers = {
        kind: 'layers',
        style: { [extent]: size, [across]: 'fill' },
        children: [content],
        span: child.span,
      }
      return cell
    }
    return element.place(child, room) ?? []
  })
  return { kind: 'stack', axis, spacing: 0, style, children, span: element.span, ...shares(along) }
}

function shares(tracks: Track[]): Pick<ir.Stack, 'weights'> {
  const weights = tracks.map((track) => (track.kind === 'star' ? track.weight : 0))
  return new Set(weights.filter(Boolean)).size > 1 ? { weights } : {}
}

/** Fixed and proportional columns have the same width in every row. Auto columns need a
 * measurement across rows and are kept out of this lowering. */
function matrix(
  element: ElementReader,
  columns: Track[],
  rows: Track[],
  nodes: Node[],
  style: ir.Style,
): ir.Stack | undefined {
  if (
    (style.width === undefined && columns.some((t) => t.kind === 'star')) ||
    (style.height === undefined && rows.some((t) => t.kind === 'star'))
  ) {
    element.refuse(CODE, 'A Grid needs space to share along each axis that has a * track')
    return
  }
  const cells = new Map<number, Node>()
  for (const child of nodes) {
    if (child.kind !== 'element' && child.kind !== 'instance') {
      element.report({
        code: CODE,
        message: 'Give each cell one element or component',
        span: child.span,
      })
      return
    }
    const position = (name: string) => {
      const attr = child.attributes.find((a) => a.name === name)
      if (!attr) return 0
      return attr.value.kind === 'literal' && /^\d+$/.test(String(attr.value.value))
        ? Number(attr.value.value)
        : NaN
    }
    const row = position('row'),
      col = position('col')
    const id = row * columns.length + col
    if (!(row < rows.length && col < columns.length) || cells.has(id)) {
      element.report({
        code: CODE,
        message: cells.has(id)
          ? `Two children in cell (${row}, ${col})`
          : 'Give row and col valid zero-based positions in the Grid',
        span: child.span,
      })
      return
    }
    cells.set(id, {
      ...child,
      attributes: child.attributes.filter((a) => a.name !== 'row' && a.name !== 'col'),
    })
  }
  if (cells.size !== rows.length * columns.length) {
    element.refuse(CODE, 'A Grid with rows and columns needs one child in each cell')
    return
  }
  const children = rows.map((row, r): ir.Stack => ({
    kind: 'stack',
    axis: 'horizontal',
    spacing: 0,
    span: element.span,
    ...shares(columns),
    style: {
      width: 'fill',
      height: row.kind === 'auto' ? undefined : row.kind === 'fixed' ? row.points : 'fill',
    },
    children: columns.map((column, c): ir.Layers => {
      const cell = cells.get(r * columns.length + c)!
      const held = element.place(cell, CELL)
      return {
        kind: 'layers',
        span: cell.span,
        children: held ? [held] : [],
        style: { width: column.kind === 'fixed' ? column.points : 'fill', height: 'fill' },
      }
    }),
  }))
  return {
    kind: 'stack',
    axis: 'vertical',
    spacing: 0,
    style,
    children,
    span: element.span,
    ...shares(rows),
  }
}

/** Flexible tracks, intrinsic tracks and fixed lengths, for example `1fr auto 100`. */
function tracks(element: ElementReader, name: 'columns' | 'rows'): Track[] {
  const written = element.written(name) ?? ''
  return written.split(/[\s,]+/).flatMap((spec): Track[] => {
    if (spec === '') return []
    if (spec === 'auto') return [{ kind: 'auto' }]
    const [, weight, star, rest] = /^(\d*)(fr|\*)?(.*)$/.exec(spec) ?? []
    if (
      rest === '' &&
      star &&
      Number(weight || '1') > 0 &&
      Number.isSafeInteger(Number(weight || '1'))
    )
      return [{ kind: 'star', weight: Number(weight || '1') }]
    if (rest === '' && !star && weight && Number.isSafeInteger(Number(weight)))
      return [{ kind: 'fixed', points: Number(weight) }]
    element.refuse(
      CODE,
      `${spec} is not a ${name.slice(0, -1)}: it is 1fr, auto or a number of points`,
    )
    return []
  })
}
