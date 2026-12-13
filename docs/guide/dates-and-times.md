---
title: 'Dates and times'
description: 'Date as JavaScript has it: making one from a text, a time or its parts, reading and setting its parts, comparing and formatting it in a locale.'
---

# Dates and times

A `Date` holds what JavaScript holds: the milliseconds since 1970 in UTC, which are not a number for an invalid date. Its parts are read in the device's time zone with the algorithms of the ECMAScript specification, so a date gives the same year, day and hour in Swift, in Kotlin and in a browser:

```ts
const today = ref(new Date())
const due = ref(new Date('2024-01-15'))

const late = computed(() => today.value > due.value)
const days = computed(() => Math.floor((due.value.getTime() - today.value.getTime()) / 86400000))
const label = computed(() =>
  due.value.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }),
)

function nextWeek() {
  const next = new Date(today.value)
  next.setDate(next.getDate() + 7)
  next.setHours(0, 0, 0, 0)
  due.value = next
}
```

```swift
@State private var today: MvDate = MvDate.now()

private func nextWeek() {
    var next = MvDate(time: today.time)
    next = next.with(.day, next.part(.day) + 7.0)
    next = next.with(.hours, 0.0).with(.minutes, 0.0).with(.seconds, 0.0).with(.milliseconds, 0.0)
    due = next
}
```

A file that uses dates brings `MvDate` in Swift and in Kotlin, which keep the time as JavaScript does and work out each part from it.

## Making a date

| Written                                         | Gives                                                           |
| ----------------------------------------------- | --------------------------------------------------------------- |
| `new Date()`                                    | Now                                                             |
| `new Date(time)`                                | The milliseconds since 1970 in UTC                              |
| `new Date(date)`                                | A copy of another date                                          |
| `new Date('2024-01-15T10:30')`                  | A text in the format JavaScript defines                         |
| `new Date(2024, 0, 31, 10, 30)`                 | The year, the month from 0, the day and the time, in local time |
| `Date.now()`, `Date.parse(text)`, `Date.UTC(…)` | A time in milliseconds, as JavaScript gives it                  |

A day alone, as `'2024-01-15'`, is midnight in UTC, and a time without an offset is in local time, as JavaScript reads them. A space may stand for the `T`. Any other text is an invalid date: the engines of JavaScript read more formats, each in its own way, so send dates as ISO texts.

## Reading and setting its parts

`getTime`, `getFullYear`, `getMonth`, `getDate`, `getDay`, `getHours`, `getMinutes`, `getSeconds`, `getMilliseconds` and `getTimezoneOffset` read a part, and their `getUTC` versions read it in UTC. The setters, `setDate(date.getDate() + 1)` among them, set a part and carry what overflows into the next one, as JavaScript does. A time that the clocks skip when they go forward is read with the offset before the change, and one they repeat is the earlier.

A setter is a statement of its own. It changes the date in place, so the date is a variable, a state or a field: make a new one first, as in `new Date(today.value)`. A date that something else already holds cannot be changed this way, because JavaScript would change it for both:

```
src/Agenda.vue:12:3: error: A date that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in new Date(date) [unsupported-sharing]
```

## Comparing

`<`, `<=`, `>` and `>=` compare two dates by their time, and `later - earlier` gives the milliseconds between them. `===` asks whether both are one `Date` object, so it is refused: compare `a.getTime() === b.getTime()`.

## As text

`toISOString()` writes `2024-01-15T10:30:00.000Z`, and `toISOString().slice(0, 10)` is the day in UTC, as a [DatePicker](/guide/dates#working-with-the-day) keeps it. `toLocaleDateString`, `toLocaleTimeString`, `toLocaleString` and `new Intl.DateTimeFormat(locale, options).format(date)` take a language tag and these options:

- `dateStyle` and `timeStyle`: `full`, `long`, `medium` or `short`.
- `weekday`, `year`, `month`, `day`, `hour`, `minute` and `second`, each as JavaScript takes it, with `hour12`.
- `timeZone`: `UTC` or a name such as `America/Sao_Paulo`.

Without options each method shows the fields JavaScript shows, as `1/15/2024` for `toLocaleDateString()` in `en-US`.

The fields asked for become a skeleton of Unicode date symbols, as `Intl.DateTimeFormat` builds one, and each platform writes it with its own locale data: `DateFormatter` in Swift, `getBestDateTimePattern` on Android. Spacing and padding may differ slightly from a browser, as in `2:07 PM` where Chrome writes `02:07 PM`. Compose for desktop has no skeletons, so it writes the nearest style of the locale.

`toString()`, `toDateString()`, `toTimeString()` and a date written in a template literal are refused, because each JavaScript engine writes them its own way.

## From JSON and storage

A date is written to JSON as `toJSON` writes it, an ISO text, and read from one. An invalid date is `null`. A model with a `Date` field reads it from what a request gives, and `stored('due', new Date())` keeps one across launches.

Before 1900 a time zone may have kept the local mean time of its city. Swift and JavaScript read that offset, and Kotlin reads the zone's standard offset.
