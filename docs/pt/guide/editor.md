---
title: 'Suporte do editor'
description: 'Autocompletar e erros para os elementos do Mavis Compiler em templates Vue, no VS Code e com vue-tsc.'
---

# Suporte do editor

`Column`, `Text`, `Screen` e os outros elementos do Mavis Compiler não são componentes Vue, então o editor não os conhece. `@rafaelaugusto/mavis-compiler/vue` descreve cada elemento para as ferramentas do Vue. Com ele, o VS Code com a extensão Vue - Official e o `vue-tsc` completam nomes de elementos, atributos e eventos, e marcam um erro no lugar em que ele foi escrito.

## Configuração {#set-up}

Um projeto criado pelo [criador de projetos](/pt/guide/quick-start) já vem configurado. Em outro projeto, adicione um arquivo de declaração a `src`, como `src/env.d.ts`:

```ts
/// <reference types="@rafaelaugusto/mavis-compiler/vue" />
```

Ative os templates estritos no `tsconfig.json`. Sem eles, um elemento, atributo ou evento desconhecido não é um erro:

```json
{
  "vueCompilerOptions": {
    "strictTemplates": true
  }
}
```

Para checar os templates pela linha de comando ou na CI, instale o `vue-tsc` e rode:

```sh
pnpm add -D vue-tsc
pnpm vue-tsc --noEmit
```

## O que é checado {#what-is-checked}

- **Elementos.** `<Colum>` é um erro.
- **Atributos.** `font-size` e `fontSize` nomeiam o mesmo atributo. Um atributo que o elemento não aceita é um erro.
- **Eventos.** `@click` em um `Button` é tipado. `@tap` é um erro.
- **`v-model`.** Ele recebe o tipo do controle: uma string para `Input`, um booleano para `Toggle`, um array para o caminho de um `Navigation`.
- **Valores.** Um atributo estático é texto, então `spacing="8"` e `min-lines="3"` são aceitos. Um atributo ligado é tipado, então `:placeholder="42"` é um erro. Os nomes de ícones são completados a partir dos símbolos que o Mavis Compiler desenha.
- **Células de grade.** `row` e `col` são aceitos em qualquer elemento e nos seus próprios componentes, já que qualquer um deles pode ser filho de um `Grid`.

O editor sabe o que cada elemento aceita. Quem decide o que é traduzido é o build. Alguns valores passam no editor e são recusados pelo build, como `:spacing="8"`: o Mavis Compiler lê um espaçamento escrito por extenso. Veja [Recusas](/pt/guide/refusals).

O React não precisa de configuração. Seus elementos são funções tipadas de `@rafaelaugusto/mavis-compiler-react/ui`, criadas a partir da mesma descrição de cada elemento.

## Um arquivo com nome de elemento {#a-file-named-after-an-element}

O Vue deixa um componente se referir a si mesmo pelo nome do seu arquivo. Em `List.vue`, o editor entende `<List>` como esse arquivo e não como o elemento do Mavis Compiler. Dê outro nome ao arquivo, como `BookList.vue`.
