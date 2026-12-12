---
title: 'Traduções'
description: 'Textos no idioma da pessoa, com valores e plurais, a partir de um arquivo JSON para cada idioma.'
---

# Traduções

`t`, de `@rafaelaugusto/mavis-compiler/i18n`, devolve o texto de uma chave no idioma da pessoa, a partir de um arquivo JSON para cada idioma. Um template do Vue, um componente React, um componente Dart e um store a chamam da mesma forma.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@rafaelaugusto/mavis-compiler/i18n'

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

No Dart, `t` vem do pacote, e os valores dela são um map:

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Cart extends Component {
  List<String> items = ['Tea'];

  @override
  View build() => Text(t('cart.items', {'count': items.length}));
}
```

## Os arquivos de cada idioma {#the-files-of-each-language}

`translations` no `mavis.json` nomeia a pasta, e cada arquivo dela recebe o nome do idioma: `en.json`, `pt-BR.json`.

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

Chaves dentro de chaves são lidas com pontos, como `cart.add`. `{name}` escreve o valor que `t` recebe para `name`, como um template literal o escreve.

## Plurais {#plurals}

Uma chave cujos textos se chamam `zero`, `one`, `two`, `few`, `many` e `other` é um plural, e `count` escolhe a forma dele como o idioma conta: russo e polonês usam `few` e `many`, o árabe tem seis formas, o japonês só `other`. Um plural tem `other`, e `zero`, quando existe, é usado para 0 em todos os idiomas.

## O idioma da pessoa {#the-language-of-the-person}

O app lê os idiomas que a pessoa prefere, na ordem dela, e pega o primeiro para o qual tem um arquivo: `pt-BR`, depois `pt`, depois qualquer arquivo `pt-`. Quando não tem nenhum, ele pega `en`, ou o idioma que `fallback` nomeia:

```json [mavis.json]
{
  "translations": { "folder": "locales", "fallback": "pt-BR" }
}
```

Uma chave que um idioma não tem é lida do fallback. O build confere que o fallback tem toda chave que `t` lê, que um plural recebe o `count` dele e que cada `{name}` recebe um valor.

Os Ajustes oferecem os idiomas do app para escolher, no iOS e a partir do Android 13, então uma pessoa pode usar o app em um idioma diferente do celular.

| Alvo            | O idioma que o app lê                                                |
| --------------- | -------------------------------------------------------------------- |
| SwiftUI         | `Locale.preferredLanguages`, e `CFBundleLocalizations` no Info.plist |
| Jetpack Compose | `LocaleList.getDefault()`, e o `localeConfig` do manifesto           |
| Desktop         | `Locale.getDefault()`                                                |

Com `--watch`, uma mudança em um arquivo da pasta faz o build do app de novo.
