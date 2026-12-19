import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import type { Diagnostic, Span } from '@getcortexlabs/mavis-compiler-ir'

/**
 * One thing a person does or checks, by what the screen shows: the text of a view, the label it is
 * read out by, or the placeholder of a field.
 */
export type Step =
  | { tap: string }
  | { see: string }
  | { absent: string }
  | { type: string; into: string }
  | { back: true }
  | { open: string }
  | { wait: number }

/** A scenario, run on the app as it is when it is installed afresh. */
export interface Flow {
  name: string
  /** Relative to the root, as diagnostics name it. */
  file: string
  steps: Step[]
  /** Where each step is written, counted from 1. */
  lines: number[]
}

const STEPS = 'tap, see, absent, type with into, back, open or wait'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The offset of each element of the array that follows `"steps"`, skipping what strings hold. */
function stepOffsets(text: string): number[] {
  const key = text.indexOf('"steps"')
  const start = key < 0 ? -1 : text.indexOf('[', key)
  const offsets: number[] = []
  if (start < 0) return offsets
  let depth = 0
  let inString = false
  for (let at = start; at < text.length; at++) {
    const char = text[at]!
    if (inString) {
      if (char === '\\') at++
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    if (char === '[' || char === '{') {
      if (depth === 1) offsets.push(at)
      depth++
    } else if (char === ']' || char === '}') {
      depth--
      if (depth === 0) break
    }
  }
  return offsets
}

const lineOf = (text: string, offset: number) => text.slice(0, offset).split('\n').length

function step(value: unknown): Step | string {
  if (!isObject(value)) return `A step is an object, as { "tap": "Save" }: it is one of ${STEPS}`
  const keys = Object.keys(value).sort().join(',')
  const text = (key: string) => {
    const given = value[key]
    return typeof given === 'string' && given.length > 0 ? given : undefined
  }
  if (keys === 'tap' && text('tap')) return { tap: text('tap')! }
  if (keys === 'see' && text('see')) return { see: text('see')! }
  if (keys === 'absent' && text('absent')) return { absent: text('absent')! }
  if (keys === 'into,type' && text('into') && typeof value.type === 'string')
    return { type: value.type, into: text('into')! }
  if (keys === 'back' && value.back === true) return { back: true }
  if (keys === 'open' && text('open') && /^[a-z][a-z0-9+.-]*:/.test(text('open')!))
    return { open: text('open')! }
  if (keys === 'wait' && typeof value.wait === 'number' && value.wait > 0 && value.wait <= 60)
    return { wait: value.wait }
  return `A step is one of ${STEPS}, as { "type": "Coffee", "into": "What was it for?" }, { "back": true }, { "open": "shop://item/42" } or { "wait": 2 } seconds`
}

/** Reads a flow, saying each mistake where it is written. A flow with a mistake gives nothing. */
export function readFlow(path: string, root: string): { flow?: Flow; diagnostics: Diagnostic[] } {
  const file = relative(root, resolve(root, path))
  const at = (line: number): Span => ({
    file,
    start: { line, column: 1 },
    end: { line, column: 1 },
  })
  const fail = (line: number, message: string): Diagnostic => ({
    code: 'invalid-flow',
    message,
    span: at(line),
  })
  let text: string
  try {
    text = readFileSync(resolve(root, path), 'utf8')
  } catch {
    return { diagnostics: [fail(1, `${file} cannot be read`)] }
  }
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { diagnostics: [fail(1, `${file} is not JSON: ${reason}`)] }
  }
  const shape = 'A flow is { "name": "…", "steps": [ … ] }'
  if (!isObject(read) || typeof read.name !== 'string' || !Array.isArray(read.steps))
    return { diagnostics: [fail(1, shape)] }
  const extra = Object.keys(read).filter((key) => key !== 'name' && key !== 'steps')
  if (extra.length) return { diagnostics: [fail(1, `${shape}, and not ${extra.join(', ')}`)] }
  if (!read.steps.length) return { diagnostics: [fail(1, 'A flow has steps')] }
  const offsets = stepOffsets(text)
  const lines = read.steps.map((_, index) => lineOf(text, offsets[index] ?? 0))
  const steps: Step[] = []
  const diagnostics: Diagnostic[] = []
  read.steps.forEach((value, index) => {
    const made = step(value)
    if (typeof made === 'string') diagnostics.push(fail(lines[index]!, made))
    else steps.push(made)
  })
  if (diagnostics.length) return { diagnostics }
  return { flow: { name: read.name, file, steps, lines }, diagnostics }
}

/** How a step reads in a report, as it is written in the flow. */
export function describeStep(given: Step): string {
  if ('tap' in given) return `tap "${given.tap}"`
  if ('see' in given) return `see "${given.see}"`
  if ('absent' in given) return `"${given.absent}" is gone`
  if ('type' in given) return `type "${given.type}" into "${given.into}"`
  if ('back' in given) return 'go back'
  if ('open' in given) return `open ${given.open}`
  return `wait ${given.wait} s`
}
