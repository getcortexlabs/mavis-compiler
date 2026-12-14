# Compilando um app NativeScript

O Mavis Compiler compila um app escrito com [NativeScript-Vue](https://nativescript-vue.org) em SwiftUI para iOS e macOS e em Compose para Android e desktop, sem reescrevê-lo. O app gerado usa a UI da plataforma diretamente e não tem runtime de JavaScript.

Um projeto cujo `package.json` depende de `nativescript-vue` é lido como um app NativeScript. Os templates dele usam os elementos do NativeScript, e o que ele importa de `nativescript-vue` é o que o Vue oferece, como `ref`, `computed` e `watch`:

```vue [src/App.vue]
<script setup lang="ts">
import { ref } from 'nativescript-vue'

const title = ref('')
const tasks = ref(['Buy milk'])

function add() {
  tasks.value.push(title.value)
  title.value = ''
}
</script>

<template>
  <Frame>
    <Page>
      <ActionBar title="Tasks" />
      <StackLayout padding="16">
        <GridLayout columns="*, auto">
          <TextField v-model="title" hint="What to do" returnKeyType="done" @returnPress="add" />
          <Button col="1" text="Add" :isEnabled="title.length > 0" @tap="add" />
        </GridLayout>
        <Label v-for="task in tasks" :key="task" :text="task" />
      </StackLayout>
    </Page>
  </Frame>
</template>
```

```sh
npx @rafaelaugusto/mavis-compiler build src/App.vue --target swiftui --app Tasks --out build
```

Por enquanto, compile o componente raiz, como `src/App.vue`. O `app.ts`, que inicia o app no NativeScript, ainda não é lido.

## Elementos {#elements}

| NativeScript                                                         | No que se transforma                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `Frame`                                                              | Uma [`Navigation`](/pt/guide/screens) que começa pela primeira `Page`                       |
| `Page`, `actionBarHidden`                                            | Uma `Screen`, e `toolbarHidden`                                                             |
| `ActionBar`, `ActionItem`                                            | A barra da tela com título e as ações dela; `ios.position` põe uma ação no início ou no fim |
| `StackLayout`, `orientation`                                         | Um `Stack` no eixo dele                                                                     |
| `GridLayout`, `rows`, `columns`, `row`, `col`                        | Um `Grid`: uma linha de colunas, uma coluna de linhas, ou os filhos uns sobre os outros     |
| `ScrollView`, `ContentView`                                          | Um `Scroll` e um `Box`                                                                      |
| `Label`, `FormattedString`, `Span`                                   | Um `Text`; os `Span`s de uma `FormattedString` são escritos um depois do outro              |
| `Button`, `@tap`                                                     | Um `Button`. Qualquer outro elemento com `@tap` é tocado por inteiro                        |
| `TextField`, `hint`, `keyboardType`, `returnKeyType`, `@returnPress` | Um `Input` com placeholder, teclado, tecla de retorno e envio                               |
| `TextView`                                                           | Uma `TextArea`                                                                              |
| `Switch`, `Slider` (`minValue`, `maxValue`)                          | Um `Toggle` e um `Slider`, por `v-model`                                                    |
| `Image`, `stretch`                                                   | Uma `Image`; `aspectFit` e `aspectFill` encaixam a imagem dentro do espaço ou o preenchem   |
| `ActivityIndicator`, `busy`                                          | Um `Progress` que gira enquanto está ocupado                                                |
| `WebView`                                                            | Uma `WebView`                                                                               |

`isEnabled` desativa um elemento enquanto for falso. Os atributos de estilo, como `margin`, `padding`, `horizontalAlignment`, `fontSize`, `color` e `textWrap`, e as classes do `<style>` do componente, incluindo regras para um elemento, como `Label { font-size: 15 }`, são lidos como em [layout e estilo](/pt/guide/layout-and-style). Uma mensagem sobre um elemento usa o nome com que ele foi escrito, como `maxLines is not supported on Label yet`.

## O que ainda não tem suporte {#what-is-not-supported-yet}

Ir de uma página para outra com `$navigateTo` e `$navigateBack`, o vue-router-ns, os módulos do `@nativescript/core`, como `ApplicationSettings` e `Dialogs`, e o `app.css` global, lido junto com o `app.ts`, são os próximos passos. `ListView`, `WrapLayout`, `FlexboxLayout`, `DockLayout`, `AbsoluteLayout`, `TabView`, `SegmentedBar`, `ListPicker`, `SearchBar`, o `DatePicker` e o `TimePicker` do NativeScript, um `Progress` com valor, um `Span` com estilo próprio, `visibility`, regras para um elemento dentro de outro, como `.card Image`, chamadas às APIs do iOS e do Android e plugins são recusados. Uma view ou função que precisa das APIs de uma plataforma pode ser escrita em [Swift e Kotlin](/pt/guide/native-code).
