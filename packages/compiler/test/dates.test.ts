import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { hasDart } from '../../../test/support/dart.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, '.mavis-dates-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(dir: string, entry: string, target: Target) {
  return compile({
    root: dir,
    files: [join(dir, entry)],
    target,
    app: { name: 'Agenda', identifier: 'com.example.agenda' },
  })
}

const text = (result: ReturnType<typeof build>) =>
  result.files.map(({ contents }) => contents).join('\n')

function swiftSources(dir: string, result: ReturnType<typeof build>): string[] {
  const out = join(dir, 'out')
  return result.files
    .filter(({ path }) => path.endsWith('.swift') && path.includes('/Sources/'))
    .map(({ path, contents }) => {
      const written = join(out, path)
      mkdirSync(dirname(written), { recursive: true })
      writeFileSync(written, contents)
      return written
    })
}

const agenda = `<script setup lang="ts">
import { computed, ref } from 'vue'
import { fetchJson } from '@rafaelaugusto/mavis-compiler/http'
import { stored } from '@rafaelaugusto/mavis-compiler/storage'

interface Meeting {
  title: string
  at: Date
}

const today = ref(new Date())
const due = ref(stored('due', new Date('2024-01-15')))
const meetings = ref<Meeting[]>([])

const label = computed(() =>
  today.value.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }),
)
const short = computed(() => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(due.value))
const late = computed(() => today.value > due.value)
const days = computed(() => Math.floor((due.value.getTime() - today.value.getTime()) / 86400000))

function nextWeek() {
  const next = new Date(today.value)
  next.setDate(next.getDate() + 7)
  next.setHours(0, 0, 0, 0)
  due.value = next
}

function summary(): string {
  const start = new Date(2024, 0, 31)
  const iso = start.toISOString()
  const year = start.getFullYear() + start.getUTCMonth() + start.getDay()
  const now = Date.now() - Date.UTC(2024, 0, 1)
  return iso + year + now + start.toLocaleTimeString()
}

async function load() {
  meetings.value = await fetchJson<Meeting[]>('https://example.com/meetings')
  const first = meetings.value.at(0)
  if (first) due.value = new Date(first.at)
}
</script>

<template>
  <Column>
    <Text :text="label + short + String(late) + String(days) + summary()" />
    <Text v-for="meeting in meetings" :key="meeting.title" :text="meeting.at.toLocaleString()" />
    <Button text="Next week" @click="nextWeek" />
    <Button text="Load" @click="load" />
  </Column>
</template>
`

const planner = `import { useState } from 'react'
import { Button, Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Planner() {
  const [day, setDay] = useState(new Date('2024-01-15T09:00'))
  function tomorrow() {
    setDay(new Date(day.getTime() + 86400000))
  }
  return (
    <Column>
      <Text>{day.toLocaleDateString()}</Text>
      <Button onClick={tomorrow}>Tomorrow</Button>
    </Column>
  )
}
`

const civil = `function sample(): string {
  const amount = 12.5
  let text = ''
  for (const day of ['2028-02-29', '2027-12-31', '2028-01-31', '1999-03-01']) {
    const next = new Date(day)
    next.setUTCMonth(next.getUTCMonth() + 1)
    text += new Date(day).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })
    text += \` \${next.toISOString().slice(0, 10)} \${next.toISOString().slice(-14, -5)}\`
    text += \` \${next.toISOString().slice(0, 10).slice(5)} \${next.toISOString().slice(30)}|\`
  }
  return text + amount.toFixed(2).slice(1) + amount.toFixed(1).slice(-9, 99)
}
`

const days = `<script setup lang="ts">
import { computed, ref } from 'vue'

const due = ref('2028-02-29')
const shown = computed(() =>
  new Date(due.value).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }),
)

function nextMonth() {
  const next = new Date(due.value)
  next.setUTCMonth(next.getUTCMonth() + 1)
  due.value = next.toISOString().slice(0, 10)
}

${civil}</script>

<template>
  <Column>
    <DatePicker v-model="due" label="Due date" />
    <Text :text="shown + sample()" />
    <Button text="Next month" @click="nextMonth" />
  </Column>
</template>
`

const dartCivil = `  String sample() {
    var text = '';
    final texts = [
      '2028-02-29', '20280229', '+002028-02-29T12', '2028-02-29 10:30:15,5',
      '2028-01-31T25:61:00Z', '2028-02-29T10:30-03:00', '2028-02-29T10:30 +0530',
      '2028-13-45', '2028-00-00T00:00:00.000z', '2028-02-29T10:30:15.123000789z',
      '2028-02-29T1030', '20280229T103015.5+01', '2028-02-29T24:00', '20280229T10',
      '2028-02-29T10:30:00.5 Z', '2028-02-29Z', '2028-2-29', '', 'nope', '2028-02-29T',
      '2028-02-29T10:30:', '2028-02-29T10:3', '2028-02-29 10:30+3', '2028-02-29T10:30:15.',
      '\u0662\u0660\u0662\u0668-02-29',
    ];
    for (var at = 0; at < texts.length; at++) {
      final date = DateTime.tryParse(texts[at])?.toLocal();
      if (date == null) {
        text += 'none|';
      } else {
        text += '\${date.toIso8601String()} \${date.toUtc().toIso8601String()} ';
        text += '\${date.millisecondsSinceEpoch} \${date.weekday}|';
      }
    }
    final instants = [
      '+275760-09-13T00:00:00.000Z', '+275760-09-13T00:00:00.001Z', '-271821-04-20T00:00Z',
      '-271821-04-19T23:59Z', '-0001-12-31T23:59:59.999Z', '0050-03-01T00:00Z',
      '123456-01-01T00:00Z', '-000000-01-01T00:00Z', '+12345-06-07T08:09Z',
    ];
    for (var at = 0; at < instants.length; at++) {
      final date = DateTime.tryParse(instants[at])?.toLocal();
      text += date == null
          ? 'none|'
          : '\${date.toUtc().toIso8601String()} \${date.millisecondsSinceEpoch}|';
    }
    final years = [50, 0, 99, 100, -5, 1900, 2028];
    for (var at = 0; at < years.length; at++) {
      final made = DateTime(years[at], 2, 29);
      final next = DateTime(made.year, made.month + 1, made.day);
      text += '\${next.toIso8601String().substring(0, 10)} \${made.year.toString().padLeft(4, '0')} ';
      text += '\${next.month.toString().padLeft(2)}\${next.day.toString().padRight(3, '.')}|';
    }
    final day = DateTime.parse('2028-01-31').toLocal();
    final later = DateTime(day.year, day.month + 1, day.day);
    return text + later.toIso8601String().substring(0, 10) + '7'.padLeft(3, '');
  }
`

const dartDays = `import 'package:mavis_compiler/mavis_compiler.dart';

class Days extends Component {
  String due = '2028-02-29';

  DateTime get day => DateTime.tryParse(due)?.toLocal() ?? DateTime.now();

  String get shown => formatDate(day, dateStyle: 'long');

  void nextMonth() {
    final next = DateTime(day.year, day.month + 1, day.day);
    due = next.toIso8601String().substring(0, 10);
  }

${dartCivil}
  @override
  View build() => Column(
    children: [
      DatePicker(value: due, onChange: (value) => due = value, label: 'Due date'),
      Text(shown + sample()),
      Button('Next month', onClick: nextMonth),
    ],
  );
}
`

/** The generated Swift built into one program that prints what `sample()` gives. */
function swiftProgram(dir: string, result: ReturnType<typeof build>, view: string): string {
  const main = join(dir, 'main.swift')
  writeFileSync(
    main,
    [...result.files.map(({ contents }) => contents), ''].join('\n') +
      `extension ${view} { func probe() -> String { sample() } }\nprint(${view}().probe())\n`,
  )
  const binary = join(dir, 'probe')
  const built = spawnSync(
    'xcrun',
    ['--sdk', 'macosx', 'swiftc', '-target', 'arm64-apple-macos14.0', '-o', binary, main],
    { encoding: 'utf8' },
  )
  expect(built.status, built.stderr).toBe(0)
  return binary
}

const ZONES = ['America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']

describe('dates', () => {
  it('writes them in Swift', () => {
    const result = build(project({ 'Agenda.vue': agenda }), 'Agenda.vue', 'swiftui')
    expect(result.diagnostics).toEqual([])
    const swift = text(result)
    expect(swift).toContain('@State private var today: MvDate = MvDate.now()')
    expect(swift).toContain('skeleton: "MMMMEEEEd"')
    expect(swift).toContain('.with(.day, ')
    expect(swift).toContain('today.time > due.time')
    expect(swift).toContain('struct MvDate')
  })

  it('writes them in Kotlin', () => {
    const result = build(project({ 'Agenda.vue': agenda }), 'Agenda.vue', 'compose')
    expect(result.diagnostics).toEqual([])
    const kotlin = text(result)
    expect(kotlin).toContain('MvDate.now()')
    expect(kotlin).toContain('MvCodecs.date')
    expect(kotlin).toContain('.with(MvDate.Part.DAY, ')
    expect(kotlin).toContain('class MvDate(')
  })

  it.skipIf(!hasSwift)('type-checks in Swift', { timeout: 120_000 }, () => {
    const dir = project({ 'Agenda.vue': agenda })
    const result = build(dir, 'Agenda.vue', 'swiftui')
    expect(typecheck(swiftSources(dir, result)).stderr).toBe('')
  })

  it.skipIf(!hasSwift)('type-checks the React one in Swift', { timeout: 120_000 }, () => {
    const dir = project({ 'Planner.tsx': planner })
    const result = build(dir, 'Planner.tsx', 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(typecheck(swiftSources(dir, result)).stderr).toBe('')
  })

  it('keeps a day of a DatePicker the same day, shown, moved and written back', () => {
    const dir = project({ 'Days.vue': days })
    const swift = text(build(dir, 'Days.vue', 'swiftui'))
    expect(swift).toContain('due = next.iso.mvSlice(Double(0), Double(10))')
    expect(swift).toContain('func mvSlice(_ start: Double, _ end: Double = .infinity) -> String {')
    const kotlin = build(dir, 'Days.vue', 'compose')
    expect(kotlin.diagnostics).toEqual([])
    expect(text(kotlin)).toContain('next.iso.mvSlice(0L.toDouble(), 10L.toDouble())')
  })

  it.skipIf(!hasSwift)(
    'writes the same days in Swift as JavaScript does, in every time zone',
    { timeout: 120_000 },
    () => {
      const dir = project({ 'Days.vue': days })
      const result = compile({
        root: dir,
        files: [join(dir, 'Days.vue')],
        target: 'swiftui',
        platform: 'desktop',
      })
      expect(result.diagnostics).toEqual([])
      const binary = swiftProgram(dir, result, 'Days')
      const { outputText } = ts.transpileModule(civil, {
        compilerOptions: { target: ts.ScriptTarget.ES2023 },
      })
      const expected = new Function(`${outputText}\nreturn sample()`)()
      expect(expected).toContain('February 29, 2028 2028-03-29 T00:00:00 03-29 |')
      for (const zone of [
        'America/Los_Angeles',
        'Asia/Tokyo',
        'Pacific/Kiritimati',
        'Pacific/Pago_Pago',
      ]) {
        const run = spawnSync(binary, { encoding: 'utf8', env: { ...process.env, TZ: zone } })
        expect(run.stdout.trimEnd(), zone).toBe(expected)
      }
    },
  )

  it('reads and writes the day of a DatePicker in Dart as Dart does', { timeout: 60_000 }, () => {
    const dir = project({ 'app.dart': dartDays })
    const swift = build(dir, 'app.dart', 'swiftui')
    expect(swift.diagnostics).toEqual([])
    const written = text(swift)
    expect(written).toContain('(MvDate.tryParse(due) ?? MvDate.now())')
    expect(written).toContain('due = next.iso8601(utc: false).mvSubstring(0, 10)')
    expect(written).toContain('utc: false, exactYear: true)')
    expect(written).toContain('let day = MvDate.tryParse("2028-01-31")!')
    expect(written).toContain('func mvSubstring(_ start: Int, _ end: Int? = nil) -> String {')
    const kotlin = build(dir, 'app.dart', 'compose')
    expect(kotlin.diagnostics).toEqual([])
    const kt = text(kotlin)
    expect(kt).toContain('(MvDate.tryParse(this.due) ?: MvDate.now())')
    expect(kt).toContain('this.due = next.iso8601(false).mvSubstring(0L, 10L)')
    expect(kt).toContain('false, true)')
    expect(kt).toContain(
      'internal fun String.mvSubstring(start: Long, end: Long = length.toLong()): String {',
    )
  })

  it.skipIf(!hasSwift || !hasDart)(
    'reads, moves and writes dates in Swift as Dart does, in every time zone',
    { timeout: 180_000 },
    () => {
      const dir = project({ 'app.dart': dartDays })
      const result = compile({
        root: dir,
        files: [join(dir, 'app.dart')],
        target: 'swiftui',
        platform: 'desktop',
      })
      expect(result.diagnostics).toEqual([])
      const binary = swiftProgram(dir, result, 'Days')
      const script = join(dir, 'probe.dart')
      writeFileSync(
        script,
        `class Probe {\n${dartCivil}}\n\nvoid main() => print(Probe().sample());\n`,
      )
      for (const zone of ZONES) {
        const env = { ...process.env, TZ: zone }
        const dart = spawnSync('dart', [script], { encoding: 'utf8', env })
        expect(dart.status, dart.stderr).toBe(0)
        const expected = dart.stdout.trimEnd()
        expect(expected).toContain('0000-03-29 0000')
        expect(spawnSync(binary, { encoding: 'utf8', env }).stdout.trimEnd(), zone).toBe(expected)
      }
    },
  )

  it(
    'refuses in Dart what would read a date in UTC, and a padding of more than one character',
    { timeout: 120_000 },
    () => {
      const refused = (member: string) =>
        build(
          project({
            'app.dart': `import 'package:mavis_compiler/mavis_compiler.dart';

class Odd extends Component {
  String due = '2028-02-29';

${member}

  @override
  View build() => Text(due);
}
`,
          }),
          'app.dart',
          'swiftui',
        ).diagnostics.map(({ message }) => message)
      expect(refused('  DateTime get day => DateTime.parse(due);')).toEqual([
        'DateTime.parse gives a DateTime in UTC for a text with an offset: read it in local time, as DateTime.parse(text).toLocal().',
      ])
      expect(refused('  DateTime? get day => DateTime.tryParse(due);')).toEqual([
        'DateTime.tryParse gives a DateTime in UTC for a text with an offset: read it in local time, as DateTime.tryParse(text)?.toLocal().',
      ])
      expect(refused("  String get code => due.padLeft(12, 'ab');")).toEqual([
        "padLeft takes a padding of one character written in place, as padLeft(2, '0').",
      ])
      expect(refused('  String get year => due.substring(0, 4);')).toEqual([
        'substring on a string can cut a character that takes two UTF-16 code units in half, which a Swift string cannot hold: substring the text of toIso8601String() or fixed() where it is written, as date.toIso8601String().substring(0, 10)',
      ])
    },
  )

  it('refuses a slice of other text in Swift, which can cut a character in half', () => {
    const dir = project({
      'Cut.vue': `<script setup lang="ts">
import { ref } from 'vue'
const due = ref(new Date())
function run(): string {
  const iso = due.value.toISOString()
  return iso.slice(0, 10) + due.value.toLocaleDateString().slice(0, 2)
}
</script>

<template>
  <Text :text="run()" />
</template>
`,
    })
    const message =
      'slice on a string can cut a character that takes two UTF-16 code units in half, which a Swift string cannot hold: slice the text of toISOString() or toFixed() where it is written, as date.toISOString().slice(0, 10)'
    expect(build(dir, 'Cut.vue', 'swiftui').diagnostics.map(({ message }) => message)).toEqual([
      message,
      message,
    ])
    expect(build(dir, 'Cut.vue', 'compose').diagnostics).toEqual([])
  })

  it('refuses what each engine writes its own way, and a date that would be shared', () => {
    const refused = (body: string) =>
      build(
        project({
          'Odd.vue': `<script setup lang="ts">
import { ref } from 'vue'
const due = ref(new Date())
function run(other: Date): string {
${body}
  return ''
}
</script>

<template>
  <Column />
</template>
`,
        }),
        'Odd.vue',
        'swiftui',
      ).diagnostics.map(({ message }) => message)
    expect(refused('  const same = due.value === other')).toEqual([
      '=== asks whether both are one Date object: compare their times, as in a.getTime() === b.getTime()',
    ])
    expect(refused('  const written = `${due.value}`')).toEqual([
      'A date is written as each JavaScript engine writes it: use toISOString or toLocaleDateString',
    ])
    expect(refused('  const written = due.value.toString()')).toEqual([
      'toString writes the date as each JavaScript engine does: use toISOString or toLocaleDateString',
    ])
    expect(
      refused("  const written = due.value.toLocaleDateString('en', { timeStyle: 'short' })"),
    ).toEqual(['toLocaleDateString takes no timeStyle'])
    expect(
      refused('  const held = due.value\n  held.setDate(1)\n  return held.toISOString()'),
    ).toEqual([
      'A date that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in new Date(date)',
    ])
  })
})
