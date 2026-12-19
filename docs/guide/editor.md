---
title: 'Editor support'
description: 'Completion and errors for Mavis Compiler elements in Vue templates, in VS Code and with vue-tsc.'
---

# Editor support

`Column`, `Text`, `Screen` and the other Mavis Compiler elements are not Vue components, so an editor does not know them. `@getcortexlabs/mavis-compiler/vue` describes each element to Vue's tools. With it, VS Code with the Vue - Official extension and `vue-tsc` complete element names, attributes and events, and mark a mistake where it is written.

## Set up

A project made by the [project creator](/guide/quick-start) is already set up. In another project, add a declaration file to `src`, such as `src/env.d.ts`:

```ts
/// <reference types="@getcortexlabs/mavis-compiler/vue" />
```

Turn on strict templates in `tsconfig.json`. Without them, an unknown element, attribute or event is not an error:

```json
{
  "vueCompilerOptions": {
    "strictTemplates": true
  }
}
```

To check the templates from the command line or in CI, install `vue-tsc` and run it:

```sh
pnpm add -D vue-tsc
pnpm vue-tsc --noEmit
```

## What is checked

- **Elements.** `<Colum>` is an error.
- **Attributes.** `font-size` and `fontSize` name the same attribute. An attribute the element does not take is an error.
- **Events.** `@click` on a `Button` is typed. `@tap` is an error.
- **`v-model`.** It takes the type of the control: a string for `Input`, a boolean for `Toggle`, an array for the path of a `Navigation`.
- **Values.** A static attribute is text, so `spacing="8"` and `min-lines="3"` are accepted. A bound attribute is typed, so `:placeholder="42"` is an error. Icon names are completed from the symbols Mavis Compiler draws.
- **Grid cells.** `row` and `col` are accepted on any element and on your own components, since any of them can be the child of a `Grid`.

The editor knows what each element takes. The build still decides what it translates. A few values pass in the editor and are refused by the build, such as `:spacing="8"`: Mavis Compiler reads a spacing that is written out. See [Refusals](/guide/refusals).

React needs no setup. Its elements are typed functions from `@getcortexlabs/mavis-compiler-react/ui`, built from the same description of each element.

## A file named after an element

Vue lets a component show itself by the name of its file. In `List.vue`, the editor takes `<List>` for that file and not for the Mavis Compiler element. Give the file another name, such as `BookList.vue`.
