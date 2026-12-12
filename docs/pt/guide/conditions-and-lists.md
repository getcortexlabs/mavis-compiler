---
title: 'Condições e listas'
description: 'v-if, v-else, v-show e v-for viram if, else e ForEach.'
---

# Condições e listas

`v-if`, `v-else-if` e `v-else` viram um único `if`, e `v-for` vira um `ForEach`. Cada um deles também pode ir em um `<template>` que envolve vários elementos.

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

O Vue distingue os elementos de uma lista pelo `:key` e, quando não há um, pela posição. O `ForEach` recebe a mesma identidade: `id: \.self` quando a chave é o próprio item, `id: \.id` quando é um campo do item, e a posição nos demais casos. Qualquer outra chave é recusada por enquanto.

## Contando com v-for {#counting-with-v-for}

`v-for` também aceita um número e percorre os números inteiros de 1 até ele, como o Vue faz:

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

## Ocultando com v-show {#hidden-with-v-show}

O Mavis Compiler remove uma view do layout enquanto a expressão do `v-show` é falsa. Os dois backends emitem uma condicional para isso.

## Uma condição é um booleano {#a-condition-is-a-boolean}

Uma condição precisa ser um booleano. O JavaScript também aceita ali um número, uma string ou um array, e o Mavis Compiler não adivinha o que você quis dizer:

```vue
<Text v-if="items.length" :text="`${items.length} items`" />
<Text v-if="note" :text="note" />
```

```
src/Cart.vue:10:18: error: A condition has to be a boolean for now, and this is a number [unsupported-condition]
src/Cart.vue:11:18: error: A condition has to be a boolean for now, and this is a string [unsupported-condition]
```

Escritas como `items.length > 0` e `note !== ''`, as duas compilam.
