import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { support, type Helper } from '../src/emit/support.js'
import { escaped } from '../src/swift.js'
import { Writer } from '@getcortexlabs/mavis-compiler-ir'

const hasSwift = spawnSync('xcrun', ['--find', 'swiftc']).status === 0

const HELPERS: Helper[] = [
  'splice',
  'trimmed',
  'includes',
  'text',
  'fixed',
  'parsing',
  'roundedHalfUp',
  'slice',
  'sort',
  'split',
  'extremum',
]

const NUMBERS = [
  0,
  -0,
  1,
  -1,
  1.5,
  0.1,
  0.1 + 0.2,
  100,
  1e20,
  1e21,
  1.1e21,
  1e22,
  123456789012345680000,
  1e-6,
  1.25e-6,
  9.999999e-7,
  1e-7,
  -1.5e-7,
  123e-20,
  5e-324,
  1.7976931348623157e308,
  1 / 3,
  2 ** 53,
  1e15,
  1e16,
  1.2345678901234568e17,
  12345678912345.678,
  100 * 1.1,
  -1234.5e10,
  NaN,
  Infinity,
  -Infinity,
]

const FIXED: [number, number][] = [
  [0.5, 0],
  [1.5, 0],
  [2.5, 0],
  [-2.5, 0],
  [-0.5, 0],
  [1.005, 2],
  [1.45, 1],
  [0.125, 2],
  [-0.125, 2],
  [0.375, 2],
  [1.255, 2],
  [8.345, 2],
  [10.235, 2],
  [99.995, 2],
  [0.045, 2],
  [0, 2],
  [-0, 2],
  [-0.0001, 2],
  [1e-10, 3],
  [5e-324, 2],
  [0.000001, 7],
  [0.1, 20],
  [123456789.125, 2],
  [1e15 + 0.5, 0],
  [1e20, 2],
  [1e21, 2],
  [3, 4],
  [NaN, 2],
  [Infinity, 1],
  [-Infinity, 0],
]

const SPELLED = [
  '',
  ' ',
  '12',
  ' 12.5 ',
  '\t7\n',
  '﻿8 ',
  '1e3',
  '1E5',
  '1e+5',
  '0.1e-2',
  '-.5e-1',
  '.5',
  '5.',
  '+5',
  '-5',
  '-0',
  '0010',
  '1e400',
  'Infinity',
  '+Infinity',
  '-Infinity',
  'infinity',
  'inf',
  'nan',
  'NaN',
  'abc',
  '12abc',
  '1_000',
  '1,5',
  '1.2.3',
  '1 2',
  'e5',
  '1e',
  '+.e1',
  '--1',
  '-',
  '+',
  '.',
  '１２',
]

/** What JavaScript reads as a number and the helper does not: it is in the list of differences. */
const NOT_DECIMAL = ['0x1F', '0b11', '0o17']

const ROUNDED = [
  0.5,
  1.5,
  2.5,
  -0.5,
  -1.5,
  -2.5,
  0.49999999999999994,
  2.4,
  -2.6,
  -0.2,
  4503599627370497,
  1e300,
  NaN,
  Infinity,
]

const TRIMMED = [' a ', '﻿ a\u0085 ', '\n\t x y　', '\u0085', '']

const INCLUDED: [string, string][] = [
  ['abc', ''],
  ['', ''],
  ['abc', 'bc'],
  ['abc', 'cb'],
  ['', 'a'],
]

const SPLICED: [number, number][] = [
  [0, 1],
  [1, 2],
  [-1, 1],
  [-9, 2],
  [2, 9],
  [9, 1],
  [1, 0],
  [1, -3],
]

const SLICED: [number, number | undefined][] = [
  [0, undefined],
  [1, undefined],
  [-1, undefined],
  [-9, undefined],
  [9, undefined],
  [1, 3],
  [1, -1],
  [-3, -1],
  [2, 1],
  [0.9, 2.9],
  [-1.5, undefined],
  [NaN, NaN],
  [NaN, 2],
  [-Infinity, Infinity],
  [Infinity, undefined],
  [-0, -0],
  [0, 1e20],
]

const SPLIT: [string, string][] = [
  ['', ','],
  ['a,b,,c', ','],
  [',a,', ','],
  ['aaa', 'aa'],
  ['aaaa', 'aa'],
  ['a, b, c', ', '],
  ['abc', 'abc'],
  ['abc', 'x'],
  ['e\u0301,é', ','],
  ['e\u0301', 'e'],
  ['😀x😀', 'x'],
  ['😀😀', '😀'],
  ['a\r\nb', '\n'],
]

const EXTREMA: number[][] = [
  [1, 2],
  [2, 1, 3],
  [-0, 0],
  [0, -0],
  [-0, -0],
  [NaN, 1],
  [1, NaN],
  [Infinity, -Infinity],
  [-1.5, -2.5, -1.25],
  [1e308, 5e-324],
]

const STABLE = [2.5, 1.5, 2.1, 1.2, 0.5, 2, 1, 0.75, 2.25]

const ORDERED = [
  '～',
  '😀',
  'é',
  'e\u0301',
  'e',
  'a',
  'B',
  '',
  'Z',
  'ab',
  'a\u0000',
  '\uFF61',
  '\u{10000}',
]

function double(value: number): string {
  const bits = new BigUint64Array(new Float64Array([value]).buffer)[0]!
  return `Double(bitPattern: 0x${bits.toString(16)})`
}

const string = (value: string) => `"${escaped(value)}"`
const units = (value: string) => [...value].map((unit) => unit.codePointAt(0)).join(',')
const UNITS = '.unicodeScalars.map { String($0.value) }.joined(separator: ",")'

it.skipIf(!hasSwift)('gives what JavaScript gives', { timeout: 120_000 }, () => {
  const out = new Writer()
  out.line('import Foundation')
  support(new Set(HELPERS), out)
  const expected: string[] = []
  const lines: string[] = []
  const check = (swift: string, value: string) => {
    lines.push(`    print(${swift})`)
    expected.push(value)
  }
  for (const value of NUMBERS) check(`${double(value)}.text`, String(value))
  for (const [value, digits] of FIXED) {
    check(`${double(value)}.fixed(${digits})`, value.toFixed(digits))
  }
  for (const text of SPELLED) check(`Double(parsing: ${string(text)}).text`, String(Number(text)))
  for (const text of NOT_DECIMAL) check(`Double(parsing: ${string(text)}).text`, 'NaN')
  for (const value of ROUNDED)
    check(`${double(value)}.roundedHalfUp.text`, String(Math.round(value)))
  for (const text of TRIMMED) check(`${string(text)}.trimmed${UNITS}`, units(text.trim()))
  for (const [text, part] of INCLUDED) {
    check(`${string(text)}.includes(${string(part)})`, String(text.includes(part)))
  }
  for (const [start, count] of SPLICED) {
    const left = [1, 2, 3, 4]
    left.splice(start, count)
    lines.push(
      `    do { var left = [1, 2, 3, 4]; left.remove(from: ${start}, count: ${count}); print(left) }`,
    )
    expected.push(`[${left.join(', ')}]`)
  }
  for (const [start, end] of SLICED) {
    const sliced = [1, 2, 3, 4].slice(start, end)
    const until = end === undefined ? '' : `, ${double(end)}`
    check(`[1, 2, 3, 4].mvSlice(${double(start)}${until})`, `[${sliced.join(', ')}]`)
  }
  for (const [text, separator] of SPLIT) {
    const parts = text.split(separator)
    const swift = `${string(text)}.mvSplit(${string(separator)})`
    check(
      `"\\(${swift}.count): " + ${swift}.map { $0${UNITS} }.joined(separator: "|")`,
      `${parts.length}: ${parts.map(units).join('|')}`,
    )
  }
  for (const values of EXTREMA) {
    const listed = values.map(double).join(', ')
    for (const [name, swift] of [
      ['max', 'mvMax'],
      ['min', 'mvMin'],
    ] as const) {
      const value = Math[name](...values)
      check(`(1 / ${swift}(${listed})).text`, String(1 / value))
      check(`${swift}(${listed}).text`, String(value))
    }
  }
  const floor = (a: number, b: number) => Math.floor(a) - Math.floor(b)
  const stable = STABLE.map(double).join(', ')
  check(
    `[${stable}].mvSorted(after: { a, b in a.rounded(.down) - b.rounded(.down) > 0 }).map { $0.text }`,
    `[${STABLE.toSorted(floor)
      .map((value) => `"${value}"`)
      .join(', ')}]`,
  )
  check(
    `[${stable}].mvSorted(after: { _, _ in Double.nan > 0 }).map { $0.text }`,
    `[${STABLE.toSorted(() => NaN)
      .map((value) => `"${value}"`)
      .join(', ')}]`,
  )
  lines.push(
    `    do { var sizes = [${stable}]; sizes.mvSort(after: { a, b in b - a > 0 }); print(sizes.map { $0.text }) }`,
  )
  expected.push(
    `[${STABLE.toSorted((a, b) => b - a)
      .map((value) => `"${value}"`)
      .join(', ')}]`,
  )
  check(
    `[${ORDERED.map(string).join(', ')}].mvSorted(after: { $1.utf16.lexicographicallyPrecedes($0.utf16) }).map { $0${UNITS} }.joined(separator: "|")`,
    ORDERED.toSorted().map(units).join('|'),
  )
  out.line()
  out.line('@main struct Main {')
  out.line('    static func main() {')
  lines.forEach((line) => out.line(`    ${line}`))
  out.line('    }')
  out.line('}')

  expect(runSwift(out)).toEqual(expected)
})

it.skipIf(!hasSwift)(
  'keeps mutable route identity and writes native pops back to the model path',
  { timeout: 120_000 },
  () => {
    const out = new Writer()
    out.line('import SwiftUI')
    support(new Set(['routePath']), out)
    out.line(`
final class Route { var amount = 10 }
@main struct Main {
    @MainActor static func main() {
        let first = Route(), second = Route()
        var path = [first, second, first]
        let source = Binding(get: { path }, set: { path = $0 })
        let stack = _MavisRoute.path(source)
        let original = stack.wrappedValue
        let entries = Set(original)
        first.amount = 20
        print(entries.count, entries.contains(stack.wrappedValue[0]), original == stack.wrappedValue)
        stack.wrappedValue.removeLast()
        print(path.count, path[0] === first, path[1] === second)
        stack.wrappedValue = []
        print(path.isEmpty)
    }
}`)
    expect(runSwift(out)).toEqual(['2 true true', '2 true true', 'true'])
  },
)

function runSwift(out: Writer): string[] {
  const directory = mkdtempSync(join(tmpdir(), 'mavis-'))
  const source = join(directory, 'main.swift')
  const binary = join(directory, 'main')
  writeFileSync(source, out.toString())
  const built = spawnSync('xcrun', ['swiftc', '-parse-as-library', '-o', binary, source], {
    encoding: 'utf8',
  })
  const ran = built.status === 0 ? spawnSync(binary, { encoding: 'utf8' }) : undefined
  rmSync(directory, { recursive: true })
  expect(built.status, built.stderr).toBe(0)
  expect(ran?.status, ran?.stderr).toBe(0)
  return ran!.stdout.trimEnd().split('\n')
}
