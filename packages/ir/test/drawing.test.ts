import { expect, it } from 'vitest'
import { local, span } from '../../../test/support/ir.js'
import {
  drawnValues,
  redrawn,
  text,
  type Drawing,
  type Expression,
  type Vector,
} from '../src/index.js'

const names = (values: Expression[]) =>
  values.map((value) => (value.kind === 'local' ? value.name : String((value as never)['value'])))

const drawing = (shapes: Drawing[]): Vector => ({
  kind: 'vector',
  box: { x: local('left'), y: local('top'), width: local('wide'), height: local('tall') },
  fit: 'meet',
  drawing: shapes,
  style: {},
  span,
})

const bars: Drawing = {
  kind: 'each',
  items: local('values'),
  item: 'value',
  index: 'index',
  children: [
    {
      kind: 'rect',
      x: { value: local('index') },
      y: { value: local('value') },
      width: { value: local('share'), of: 'width' },
      height: { value: local('value') },
      rx: { value: local('round') },
      fill: {
        kind: 'either',
        condition: local('on'),
        then: {
          kind: 'linear',
          x1: 0,
          y1: 0,
          x2: 0,
          y2: 1,
          within: 'shape',
          stops: [
            { offset: 0, color: { kind: 'text', value: local('tint') }, opacity: local('faint') },
          ],
        },
      },
      strokeWidth: local('thick'),
      span,
    },
  ],
  span,
}

const mark: Drawing = {
  kind: 'when',
  condition: local('shown'),
  then: [
    {
      kind: 'group',
      opacity: local('seen'),
      rotation: local('turn'),
      origin: { x: local('middle'), y: local('middle') },
      children: [
        { kind: 'path', data: text('M0 0'), stroke: { kind: 'text', value: local('ink') }, span },
      ],
      span,
    },
  ],
  else: [
    {
      kind: 'circle',
      cx: { value: local('x') },
      cy: { value: local('y') },
      r: { value: local('r') },
      span,
    },
  ],
  span,
}

it('reads every value of a drawing, those of its loops, its conditions and its inks among them', () => {
  expect(names(drawnValues(drawing([bars, mark])))).toEqual([
    ...['left', 'top', 'wide', 'tall', 'values'],
    ...['on', 'tint', 'faint', 'thick', 'index', 'value', 'share', 'value', 'round'],
    ...['shown', 'seen', 'turn', 'middle', 'middle', 'ink', 'M0 0', 'x', 'y', 'r'],
  ])
})

it('gives each value another in its place, and reads the shapes of a loop with what the loop says', () => {
  const authored = drawing([bars, mark])
  const loops: string[] = []
  const changed = redrawn<string[]>(authored, [], {
    change: (value, known) =>
      value.kind === 'local' ? local([...known, value.name].join('.')) : value,
    inside: (each, known) => {
      loops.push(each.item)
      return [...known, each.item]
    },
  })
  expect(loops).toEqual(['value'])
  expect(names(drawnValues(changed)).slice(4, 10)).toEqual([
    'values',
    'value.on',
    'value.tint',
    'value.faint',
    'value.thick',
    'value.index',
  ])
  expect(names(drawnValues(changed)).at(-1)).toBe('r')
  expect(names(drawnValues(authored))[5]).toBe('on')
})
