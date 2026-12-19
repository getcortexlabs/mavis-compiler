---
title: 'Translations'
description: 'Texts in the language of the person, with values and plurals, from a JSON file for each language.'
---

# Translations

`t` from `@getcortexlabs/mavis-compiler/i18n` gives the text of a key in the language of the person, from a JSON file for each language. A Vue template, a React component, a Dart component and a store all call it the same way.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@getcortexlabs/mavis-compiler/i18n'

const count = ref(0)
const name = ref('Ana')
</script>

<template>
  <Column>
    <Text :text="t('home.greeting', { name })" />
    <Text :text="t('cart.items', { count })" />
    <Button :text="t('cart.add')" @click="count++" />
  </Column>
</template>
```

In Dart, `t` comes from the package, and its values are a map:

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Cart extends Component {
  List<String> items = ['Tea'];

  @override
  View build() => Text(t('cart.items', {'count': items.length}));
}
```

## The files of each language

`translations` in `mavis.json` names the folder, and each file in it is named after its language: `en.json`, `pt-BR.json`.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "translations": "locales"
}
```

```json [locales/en.json]
{
  "home": { "greeting": "Hello, {name}!" },
  "cart": {
    "items": { "zero": "Your cart is empty", "one": "{count} item", "other": "{count} items" },
    "add": "Add an item"
  }
}
```

```json [locales/pt-BR.json]
{
  "home": { "greeting": "Olá, {name}!" },
  "cart": {
    "items": { "zero": "Seu carrinho está vazio", "one": "{count} item", "other": "{count} itens" },
    "add": "Adicionar um item"
  }
}
```

Keys inside keys are read with dots, as `cart.add`. `{name}` writes the value `t` is given for `name`, as a template literal writes it.

## Plurals

A key whose texts are named `zero`, `one`, `two`, `few`, `many` and `other` is a plural, and `count` chooses its form as the language counts: Russian and Polish say `few` and `many`, Arabic has six forms, Japanese only `other`. A plural has `other`, and `zero`, when it is there, is used for 0 in every language.

## The language of the person

The app reads the languages the person prefers, in their order, and takes the first one it has a file for: `pt-BR`, then `pt`, then any `pt-` file. When it has none, it takes `en`, or the language `fallback` names:

```json [mavis.json]
{
  "translations": { "folder": "locales", "fallback": "pt-BR" }
}
```

A key a language does not have is read from the fallback. The build checks that the fallback has every key `t` reads, that a plural is given its count, and that each `{name}` is given a value.

Settings offers the languages of the app to choose from, on iOS and from Android 13, so a person can use the app in a language other than the phone's.

| Target          | The language the app reads                                             |
| --------------- | ---------------------------------------------------------------------- |
| SwiftUI         | `Locale.preferredLanguages`, and `CFBundleLocalizations` in Info.plist |
| Jetpack Compose | `LocaleList.getDefault()`, and the `localeConfig` of the manifest      |
| Desktop         | `Locale.getDefault()`                                                  |

With `--watch`, a change to a file of the folder builds the app again.
