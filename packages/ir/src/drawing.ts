import type { Expression } from './expression.js'
import type { Drawing, DrawnEach, Ink, Measure, Paint, Tint, Vector } from './view.js'

/** What gives each value of a drawing another in its place, told of the locals that loops bring. */
export interface Redrawing<Scope> {
  change(value: Expression, scope: Scope): Expression
  /** What the shapes of a loop are read with, which knows the locals of the loop. */
  inside(each: DrawnEach, scope: Scope): Scope
}

/** A drawing with every value that it reads given by `change`. */
export function redrawn<Scope>(vector: Vector, scope: Scope, by: Redrawing<Scope>): Vector {
  const { box } = vector
  const change = (value: Expression) => by.change(value, scope)
  return {
    ...vector,
    ...(box && {
      box: {
        x: change(box.x),
        y: change(box.y),
        width: change(box.width),
        height: change(box.height),
      },
    }),
    drawing: redraw(vector.drawing, scope, by),
  }
}

function redraw<Scope>(drawing: Drawing[], scope: Scope, by: Redrawing<Scope>): Drawing[] {
  const change = (value: Expression) => by.change(value, scope)
  const optional = (value: Expression | undefined) => value && change(value)
  const measure = (length: Measure): Measure => ({ ...length, value: change(length.value) })
  const tint = (color: Tint): Tint =>
    color.kind === 'text' ? { ...color, value: change(color.value) } : color
  const ink = (given: Ink | undefined): Ink | undefined => {
    if (given === undefined) return undefined
    if (given.kind === 'color' || given.kind === 'text') return tint(given)
    if (given.kind === 'either') {
      const condition = change(given.condition)
      const then = ink(given.then)
      const otherwise = ink(given.else)
      return {
        kind: 'either',
        condition,
        ...(then && { then }),
        ...(otherwise && { else: otherwise }),
      }
    }
    return {
      ...given,
      stops: given.stops.map((stop) => ({
        ...stop,
        color: tint(stop.color),
        ...(stop.opacity && { opacity: change(stop.opacity) }),
      })),
    }
  }
  const paint = (node: Paint): Paint => {
    const { fill, stroke, strokeWidth, opacity, fillOpacity, strokeOpacity } = node
    return {
      ...(fill && { fill: ink(fill) }),
      ...(stroke && { stroke: ink(stroke) }),
      ...(strokeWidth && { strokeWidth: change(strokeWidth) }),
      ...(opacity && { opacity: change(opacity) }),
      ...(fillOpacity && { fillOpacity: change(fillOpacity) }),
      ...(strokeOpacity && { strokeOpacity: change(strokeOpacity) }),
    } as Paint
  }
  return drawing.map((node): Drawing => {
    switch (node.kind) {
      case 'when':
        return {
          ...node,
          condition: change(node.condition),
          then: redraw(node.then, scope, by),
          else: redraw(node.else, scope, by),
        }
      case 'each':
        return {
          ...node,
          items: change(node.items),
          children: redraw(node.children, by.inside(node, scope), by),
        }
      case 'group':
        return {
          ...node,
          ...(node.opacity && { opacity: change(node.opacity) }),
          ...(node.x && { x: change(node.x) }),
          ...(node.y && { y: change(node.y) }),
          ...(node.scale && { scale: change(node.scale) }),
          ...(node.rotation && { rotation: change(node.rotation) }),
          ...(node.origin && { origin: { x: change(node.origin.x), y: change(node.origin.y) } }),
          children: redraw(node.children, scope, by),
        }
      case 'path':
        return { ...node, ...paint(node), data: change(node.data) }
      case 'rect':
        return {
          ...node,
          ...paint(node),
          x: measure(node.x),
          y: measure(node.y),
          width: measure(node.width),
          height: measure(node.height),
          ...(node.rx && { rx: measure(node.rx) }),
          ...(node.ry && { ry: measure(node.ry) }),
        }
      case 'circle':
        return {
          ...node,
          ...paint(node),
          cx: measure(node.cx),
          cy: measure(node.cy),
          r: measure(node.r),
        }
      case 'ellipse':
        return {
          ...node,
          ...paint(node),
          cx: measure(node.cx),
          cy: measure(node.cy),
          rx: measure(node.rx),
          ry: measure(node.ry),
        }
      case 'line':
        return {
          ...node,
          ...paint(node),
          x1: measure(node.x1),
          y1: measure(node.y1),
          x2: measure(node.x2),
          y2: measure(node.y2),
        }
    }
  })
}

/** Every value that a drawing reads, those of the shapes of its loops among them. */
export function drawnValues(vector: Vector): Expression[] {
  const values: Expression[] = []
  redrawn(vector, undefined, {
    change(value) {
      values.push(value)
      return value
    },
    inside: () => undefined,
  })
  return values
}
