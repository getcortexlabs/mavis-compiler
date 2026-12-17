---
title: 'Conditions and lists'
description: 'v-if, v-else, v-show and v-for become if, else and ForEach.'
---

# Conditions and lists

`v-if`, `v-else-if` and `v-else` become one `if`, and `v-for` becomes a `ForEach`. Each of them also goes on a `<template>` that wraps several elements.

```vue
<Text v-if="isEmpty" text="Nobody yet" />
<template v-else>
  <Text :text="`${count} invited`" />
  <Text v-for="(guest, index) in guests" :key="index" :text="`${index + 1}. ${guest}`" />
</template>
<Stack v-for="name in waiting" :key="name" axis="horizontal">
  <Text :text="name" />
  <Button text="Seat" @click="guests.push(name)" />
</Stack>
```

```swift
if isEmpty {
    Text(verbatim: "Nobody yet")
} else {
    Text(verbatim: "\(count) invited")
    ForEach(Array(guests.enumerated()), id: \.offset) { index, guest in
        Text(verbatim: "\(index + 1). \(guest)")
    }
}
ForEach(waiting, id: \.self) { name in
    HStack(spacing: 0) {
        Text(verbatim: name)
        Button {
            guests.append(name)
        } label: {
            Text(verbatim: "Seat")
        }
    }
}
```

Vue tells the elements of a list apart by their `:key`, and by their position when there is none. `ForEach` is given the same identity: `id: \.self` when the key is the item, `id: \.id` when it is a field of the item, and the position otherwise. Any other key is refused for now.

## Counting with v-for

`v-for` also takes a number, and goes over the whole numbers from 1 to it, as Vue does:

```vue
<Button v-for="star in stars" :key="star" :text="symbol(star)" @click="rate(star)" />
```

```swift
ForEach(1..<stars + 1, id: \.self) { star in
    Button {
        rate(star)
    } label: {
        Text(verbatim: symbol(star))
    }
}
```

## Hidden with v-show

Mavis Compiler removes a view from layout while its `v-show` expression is false. Both backends emit a conditional for it.

## Text and number conditions {#a-condition-is-a-boolean}

In a `v-if`, `if` or ternary, an empty string, zero and `NaN` count as false. A string containing spaces counts as true. Test the length of an array to check whether it has items.

```vue
<Text v-if="items.length" :text="`${items.length} items`" />
<Text v-if="note" :text="note" />
```
