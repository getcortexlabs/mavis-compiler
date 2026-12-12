---
title: 'Variables and arrays'
description: 'const and let, for…of, destructuring, and the methods a list lives on, from filter, map and reduce to find, slice, sort and splice.'
---

# Variables and arrays

A `const` or a `let` inside a function becomes a `let`, or a `var` when it is given another value later. The array methods that a list lives on become the ones Swift has:

```ts
const visible = computed(() => todos.value.filter((todo) => !(hideDone.value && todo.done)))

function add() {
  const title = draft.value
  if (title === '') return
  todos.value.push({ id: nextId.value, title, done: false })
  nextId.value++
  draft.value = ''
}

function remove(todo: Todo) {
  const index = todos.value.indexOf(todo)
  if (index !== -1) todos.value.splice(index, 1)
}

function clearDone() {
  todos.value = todos.value.filter((todo) => !todo.done)
}
```

```swift
private var visible: [Todo] {
    todos.filter { todo in !(hideDone && todo.done) }
}

private func add() {
    let title = draft
    if title == "" {
        return
    }
    todos.append(Todo(id: nextId, title: title, done: false))
    nextId += 1
    draft = ""
}

private func remove(_ todo: Todo) {
    let index = todos.firstIndex { $0 === todo } ?? -1
    if index != -1 {
        todos.remove(from: index, count: 1)
    }
}

private func clearDone() {
    todos = todos.filter { todo in !todo.done }
}
```

A computed value such as `visible` also keeps its last result until `todos`, `hideDone` or the `done` of a todo changes. [Cached computed values](/guide/reactivity#cached-computed-values)

`filter`, `map`, `some`, `every` and `findIndex` take a function written in place that returns one expression. It may ask for the position as well as the element. A position that is not found is -1, as in JavaScript, and an object is looked for by which object it is.

## Fields of an object

A declaration can take the fields of an object into variables of their own, and a field can be renamed:

```ts
const { title, pages: count } = book
```

```swift
let title = book.title
let count = book.pages
```

An object inside it can be taken apart too, as in `const { author: { name } } = book`. The object is a state, a variable, a parameter or a field of one of them. Give any other value a name first. A field is always there, so a default for a missing field is refused, and so is `...rest`.

## Elements of an array

An array is taken apart by position. JavaScript gives `undefined` past its end, so each name is given a value for then:

```ts
const [hours = '0', minutes = '0'] = time.value.split(':')
const [first = 'none', , third = 'none'] = names.value
```

```swift
let hoursAndMinutesParts = time.mvSplit(":")
let hours = (hoursAndMinutesParts.mvAt(Double(0)) ?? "0")
let minutes = (hoursAndMinutesParts.mvAt(Double(1)) ?? "0")
```

A position may be left out, as `third` skips the second. `...rest` and arrays inside arrays are refused, and so is a name without a value for when the array is shorter. `const [profile, orders] = await Promise.all([…])` is how [several calls are awaited at once](/guide/async-and-errors#waiting-for-several-at-once).

## Going over an array

`for…of` goes over the elements of an array. `entries()` gives the position as well:

```ts
function summary(): string {
  let text = ''
  for (const [at, book] of books.value.entries()) {
    const { title, pages: count } = book
    text += `${at + 1}. ${title} (${count}) `
  }
  return text
}
```

```swift
private func summary() -> String {
    var text = ""
    for (at, book) in books.enumerated() {
        let title = book.title
        let count = book.pages
        text += "\(at + 1). \(title) (\(count)) "
    }
    return text
}
```

JavaScript reads the array as the loop goes, so a loop that adds to it sees the new elements. Swift and Kotlin go over the array as it was when the loop started. The two only differ when the loop changes that array, so such a loop is refused:

```ts
function repeat() {
  for (const name of names.value) names.value.push(name)
}
```

```
src/Guests.vue:12:3: error: This loop could change the array it goes over, and JavaScript would go over the elements as they change: go over a copy, as in for (const item of [...items]) [unsupported-loop]
```

A loop over a string goes through its code points, which is not supported yet, and neither is `for…in`. `break` and `continue` are refused: return from a function, put the rest of the loop under an `if`, or go over what `filter` or `slice` gives.

## Counted loops and indexed reads

Vue and React can build local data using a numeric counter. Mavis Compiler checks the condition before each iteration, including changes to the bound inside the body. The counter goes out of scope after the loop.

```ts
function labels(): string[] {
  const names = ['Maya', 'Leo', 'Bea']
  const rows: string[] = []
  for (let i = 0; i < names.length; i++) {
    rows.push(names[i])
  }
  return rows
}
```

A direct `names[i]` works in this loop because the local literal has a fixed length and the counter visits its valid positions. You can also read a known position from a local array literal. For an arbitrary position, write `names[index] ?? 'Unknown'`. The fallback is evaluated only when the position is missing, including negative and fractional indices. Dart uses its usual `List` indexing and out-of-range failure.

The initial value, condition and update are all required. The step can count down or change by a numeric amount. The [Relay example](/guide/relay) combines a counted loop with `i % 12` to choose locally bundled avatars for 2,000 conversations.

## While, break and continue

`while` and `do…while` are supported, as are `break` and `continue` in any loop. A `continue` in a counted loop still runs the step. In Swift, the step goes in a `defer` at the start of the body. In Kotlin, the step runs at the start of each run after the first. Labels are refused.

```ts
function firstOver(limit: number): number {
  let found = -1
  for (let i = 0; i < prices.value.length; i++) {
    if ((prices.value[i] ?? 0) <= limit) continue
    found = i
    break
  }
  return found
}
```

`join(separator)` writes strings, numbers and booleans as `String` does, with `,` when no separator is given. An element that may be missing is written as nothing.

## Sums with reduce

`reduce` takes such a function, which names what the elements before came to and the element, and the value to start from. It comes to a number, a string or a boolean:

```ts
const total = computed(() => items.value.reduce((sum, item) => sum + item.price * item.quantity, 0))
```

```swift
private var total: Int {
    items.reduce(0) { sum, item in sum + item.price * item.quantity }
}
```

The sum is an `Int` when it starts from a whole number and every step gives one, and a `Double` otherwise, written `reduce(0.0)`. Without a value to start from, `reduce` throws on an empty array in JavaScript, so it is asked for one.

## Finding an element

`find` gives the first element that the function accepts, and `findLast` the last one. They give `undefined` when none is accepted, so they are written with the value to use then:

```ts
const next = computed(
  () => books.value.find((book) => !book.read) ?? { title: 'None', pages: 0, read: true },
)
```

```swift
private var next: Book {
    (books.first { book in !book.read } ?? Book(title: "None", pages: 0, read: true))
}
```

The fallback is only worked out when nothing is found. A `find` without `??` gives a [value that may be missing](/guide/optionals).

## A part of an array

`slice(start, end)` gives a new array with the elements from `start` up to `end`, as JavaScript does. A fraction is dropped, a position below zero counts from the end, `NaN` is 0, and what falls outside the array is left out. Without `end` it goes to the end, and without either it is a copy.

Destructuring takes the rest of an array as `slice` does: `const [first = '', ...others] = titles` gives `others` the elements after the first.

## Any number of values

A function takes any number of values in its last parameter, as `function total(...prices: number[])`. A call gives them one by one, `total(1, 2, 3)`, or spreads an array on its own, `total(...prices)`.

## Sorting

`toSorted` gives a new array in order, and `sort` puts the array itself in order. Each takes a function that compares two elements and returns a number:

```ts
const longest = computed(() => books.value.toSorted((a, b) => b.pages - a.pages).slice(0, 3))

function order() {
  books.value.sort((a, b) => a.pages - b.pages)
}
```

```swift
private var longest: [Book] {
    books.mvSorted { a, b in (b.pages - a.pages) > 0 }.mvSlice(Double(0), Double(3))
}

private func order() {
    books.mvSort { a, b in (a.pages - b.pages) > 0 }
}
```

The first element goes after the second when the function returns more than zero. Elements that compare as equal keep their order, as JavaScript sorts are stable. A function that returns `NaN` keeps the order too. Both backends sort with a merge sort of their own, because Swift's `sort` does not promise to keep that order and Java's can throw when the function contradicts itself.

Without a function, JavaScript orders the elements as text, by their UTF-16 code units. That is matched for an array of strings, so `names.toSorted()` puts `'B'` before `'a'` and `'😀'` before `'～'`. For numbers it would put 10 before 9, so it is refused: give it a function.

`sort` is a statement of its own. It changes the array in place, as `push` and `splice` do.

## Taking elements out

`splice(start, count)` takes elements out as JavaScript does: a start below zero counts from the end, and a start or a count past the end takes out what there is. Swift's own `remove(at:)` stops the app there, so a file that uses `splice` ends with a small extension of `Array`, private to that file, where `remove(from:count:)` comes from.

`pop()` takes out the last element and `shift()` the first, each as a statement of its own, and nothing when the array is empty. To keep the element, read it first with `at`: `items.at(-1)` is the last one, `items.at(0)` the first, and a position below zero counts from the end. What `at` gives may be missing, so it is read with a fallback, as in `items.at(-1) ?? 'none'`.

## An array is shared

An array is shared in JavaScript, and a value of its own in Swift. The two only differ once an array is changed in place, so a component that calls `push`, `splice` or `sort` cannot also store an array that something else already holds:

```ts
names.value.push('Bia')
backup.value = names.value
```

```
src/Guests.vue:9:3: error: An array that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in [...array] [unsupported-sharing]
```

What `filter`, `map`, `slice`, `toSorted`, `split` or a spread gives is a new array, so it is stored freely. So is the array of a variable that made it and is not read again once it is stored.

## Reading does not change

A computed value, the template and the function given to an array method are only read, and SwiftUI reads them as often as it sees fit. A function they call cannot change state:

```ts
const fresh = computed(() => sizes.value.map((size) => size + bump()))
```

```
src/Sizes.vue:15:7: error: bump changes state, so it cannot be called where a value is only read [unsupported-call]
```
