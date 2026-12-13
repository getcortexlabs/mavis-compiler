# DatePicker

Use `DatePicker` to edit a calendar day. Supply a string `label` and bind a string in `YYYY-MM-DD` form, for example `2028-02-29`. The day has no time of day or timezone field. The same string represents February 29 on a device in Tokyo or in Los Angeles.

::: code-group

```vue [Vue]
<DatePicker v-model="due" label="Due date" />
```

```tsx [React]
<DatePicker value={due} onChange={setDue} label="Due date" />
```

```dart [Dart]
DatePicker(value: due, onChange: (day) => due = day, label: 'Due date')
```

:::

Initialize `due` with `ref('2028-02-29')` in Vue, `useState('2028-02-29')` in React or `String due = '2028-02-29'` in Dart. An empty or invalid value opens the calendar on the device’s current day. **Done** writes the selected day, while **Cancel** or dismissing the calendar preserves the previous value.

SwiftUI presents its native graphical `DatePicker`. Android and Compose Desktop present a Material date picker dialog. Bind a [stored value](/guide/storage) to keep the day across launches.

## Working with the day

Store the string, send it as JSON and compare it as it is: two days in this form compare as text in the order of the calendar, as in `'2028-02-29' < '2028-03-01'`.

To show the day or count with it, make a [date](/guide/dates-and-times) of it. `new Date(due)` is midnight UTC on that day, as JavaScript reads a day alone, and west of Greenwich that is still the evening before. Read it, change it and write it in UTC, and it stays the same day in every time zone:

```ts
const shown = computed(() =>
  new Date(due.value).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }),
)

function nextMonth() {
  const next = new Date(due.value)
  next.setUTCMonth(next.getUTCMonth() + 1)
  due.value = next.toISOString().slice(0, 10)
}
```

- `timeZone: 'UTC'` shows February 29 in Tokyo and in Los Angeles. Without it, Los Angeles shows February 28.
- `setUTCDate`, `setUTCMonth` and `setUTCFullYear` move the day and carry what overflows, as JavaScript does: a month after January 31, 2028 is March 2.
- `toISOString()` writes the date in UTC, so its first ten characters are the day again. SwiftUI slices the text of `toISOString()` where it is written, as here, because it only holds ASCII. It refuses [slicing other text](/guide/strings-and-numbers#splitting-and-slicing).

Dart reads a day alone in local time, so in Dart the day needs no UTC. Read it with `DateTime.tryParse(due)?.toLocal()`, which is `null` for an empty or invalid day, and write it back with `toIso8601String().substring(0, 10)`:

```dart
DateTime get day => DateTime.tryParse(due)?.toLocal() ?? DateTime.now();

String get shown => formatDate(day, dateStyle: 'long');

void nextMonth() {
  final next = DateTime(day.year, day.month + 1, day.day);
  due = next.toIso8601String().substring(0, 10);
}
```

- `toLocal()` is required. For a text with an offset, Dart gives a `DateTime` in UTC, and a `DateTime` is in local time here. Without it, the build fails and says what to write.
- `DateTime.parse(due).toLocal()` also works, but it stops the app on a text that is not a date, as Dart throws a `FormatException`. A DatePicker can hold an empty day, so prefer `tryParse`.
- The text is read with the pattern of Dart's `DateTime.parse`, compact forms such as `20280229` included. A part that overflows carries into the next one, as in Dart: `2028-02-30` is March 1. A fraction past the milliseconds is left out, because a date here holds milliseconds.
