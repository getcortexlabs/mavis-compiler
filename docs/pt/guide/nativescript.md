# Compilando um app NativeScript

O Mavis Compiler compila um app escrito com [NativeScript-Vue](https://nativescript-vue.org) em SwiftUI para iOS e macOS e em Compose para Android e desktop, sem reescrevê-lo. O app gerado usa a UI da plataforma diretamente e não tem runtime de JavaScript.

Um projeto cujo `package.json` depende de `nativescript-vue` é lido como um app NativeScript. Os templates dele usam os elementos do NativeScript, e o que ele importa de `nativescript-vue` é o que o Vue oferece, como `ref`, `computed` e `watch`:

```ts [src/app.ts]
import { createApp } from 'nativescript-vue'
import App from './App.vue'

createApp(App).start()
```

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
      <GridLayout rows="auto, *" padding="16">
        <GridLayout columns="*, auto">
          <TextField v-model="title" hint="What to do" returnKeyType="done" @returnPress="add" />
          <Button col="1" text="Add" :isEnabled="title.length > 0" @tap="add" />
        </GridLayout>
        <ListView row="1" :items="tasks">
          <template #default="{ item }">
            <Label :text="item" />
          </template>
        </ListView>
      </GridLayout>
    </Page>
  </Frame>
</template>
```

```sh
npx @rafaelaugusto/mavis-compiler build src/app.ts --target swiftui --app Tasks --out build
```

## Iniciando o app {#starting-the-app}

O `app.ts` é compilado como o NativeScript o inicia: a partir do componente passado ao `createApp`, importado de um arquivo `.vue`. O `app.css` ao lado dele, na pasta que o `appPath` do `nativescript.config.ts` indica, ou em `app` quando ele não indica nenhuma, estiliza todas as views do app antes do `<style>` de cada componente.

## Elementos {#elements}

| NativeScript                                                         | No que se transforma                                                                                                                                                         |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Frame`                                                              | Uma [`Navigation`](/pt/guide/screens) que começa pela primeira `Page`                                                                                                        |
| `Page`, `actionBarHidden`                                            | Uma `Screen`, e `toolbarHidden`                                                                                                                                              |
| `ActionBar`, `ActionItem`                                            | A barra da tela com título e as ações dela; `ios.position` põe uma ação no início ou no fim, e `ios.systemIcon` ou `android.systemIcon` dá a ela uma ação padrão, como `add` |
| `StackLayout`, `orientation`                                         | Um `Stack` no eixo dele                                                                                                                                                      |
| `GridLayout`, `rows`, `columns`, `row`, `col`                        | Um `Grid`: uma linha de colunas, uma coluna de linhas, ou os filhos uns sobre os outros                                                                                      |
| `ScrollView`, `ContentView`                                          | Um `Scroll` e um `Box`                                                                                                                                                       |
| `ListView`, `:items`, `@itemTap`                                     | Uma [`List`](/pt/guide/list-actions) com uma linha para cada item                                                                                                            |
| `Label`, `FormattedString`, `Span`                                   | Um `Text`; os `Span`s de uma `FormattedString` são escritos um depois do outro                                                                                               |
| `Button`, `@tap`                                                     | Um `Button`. Qualquer outro elemento com `@tap` é tocado por inteiro                                                                                                         |
| `TextField`, `hint`, `keyboardType`, `returnKeyType`, `@returnPress` | Um `Input` com placeholder, teclado, tecla de retorno e envio                                                                                                                |
| `TextView`                                                           | Uma `TextArea`                                                                                                                                                               |
| `Switch`, `Slider` (`minValue`, `maxValue`)                          | Um `Toggle` e um `Slider`, por `v-model`                                                                                                                                     |
| `Image`, `stretch`                                                   | Uma `Image`; `aspectFit` e `aspectFill` encaixam a imagem dentro do espaço ou o preenchem                                                                                    |
| `ActivityIndicator`, `busy`                                          | Um `Progress` que gira enquanto está ocupado                                                                                                                                 |
| `WebView`                                                            | Uma `WebView`                                                                                                                                                                |

`isEnabled` desativa um elemento enquanto for falso. Os atributos de estilo, como `margin`, `padding`, `horizontalAlignment`, `fontSize`, `color` e `textWrap`, as regras do `app.css` e as classes do `<style>` do componente, incluindo regras para um elemento, como `Label { font-size: 15 }`, e para um elemento dentro de outro, como `.card Image`, são lidos como em [layout e estilo](/pt/guide/layout-and-style). Uma mensagem sobre um elemento usa o nome com que ele foi escrito, como `maxLines is not supported on Label yet`.

## Listas {#lists}

O template de um `ListView` recebe `{ item, index }` para cada um dos `items`, e o que responde ao `@itemTap` recebe o mesmo em `$event`:

```vue
<ListView :items="expenses" @itemTap="$navigateTo(Detail, { props: { expense: $event.item } })">
  <template #default="{ item }">
    <Label :text="item.title" />
  </template>
</ListView>
```

Uma `List` mantém cada linha enquanto os itens mudam, então os itens são textos ou números, ou objetos com um campo `id` de um dos dois. Uma função passada ao `@itemTap` pelo nome não recebe nada: chame-a com o que ela precisa, como `@itemTap="open($event.item)"`.

## Indo de uma página para outra {#going-from-page-to-page}

O `$navigateTo` abre a página de um componente sobre as outras no `Frame`, com as props dela, e o `$navigateBack` tira a página do topo. Os dois são escritos num template, ou importados de `nativescript-vue` num script:

```vue [src/Detail.vue]
<script setup lang="ts">
import { $navigateBack, $navigateTo } from 'nativescript-vue'
import Editor from './Editor.vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()

function edit() {
  $navigateTo(Editor, { props: { expense: props.expense } })
}
</script>

<template>
  <Page>
    <ActionBar :title="expense.title">
      <ActionItem text="Edit" ios.position="right" @tap="edit" />
    </ActionBar>
    <Button text="Done" @tap="$navigateBack()" />
  </Page>
</template>
```

As props são conferidas com as que o componente declara, e uma que ele precisa e não recebe é recusada. O `Frame` é a raiz do app e guarda a página com que ele começa. Voltar pelo botão da barra, ou deslizando, tira a página como o `$navigateBack` faz.

## ApplicationSettings {#applicationsettings}

O que o `ApplicationSettings` do `@nativescript/core` guarda fica [guardado no aparelho](/pt/guide/storage), pela chave dele, e é lido de novo quando o app abre:

```ts
import { ApplicationSettings } from '@nativescript/core'

const name = ref(ApplicationSettings.getString('name', ''))

function save() {
  ApplicationSettings.setString('name', name.value)
}
```

`getString`, `getNumber` e `getBoolean`, com ou sem valor padrão, `setString`, `setNumber` e `setBoolean`, `hasKey` e `remove` são lidos, assim como as funções importadas de `@nativescript/core/application-settings`. Uma chave é escrita no lugar e tem um só tipo no app inteiro. Uma view que lê uma chave é desenhada de novo quando ela muda.

## O que ainda não tem suporte {#what-is-not-supported-yet}

O vue-router-ns, o `$showModal`, as opções do `$navigateTo` além de `props`, como `transition`, `clearHistory` e `frame`, os outros módulos do `@nativescript/core`, como `Dialogs`, `Utils`, `Http` e `Screen`, o `ApplicationSettings.clear`, `WrapLayout`, `FlexboxLayout`, `DockLayout`, `AbsoluteLayout`, `TabView`, `SegmentedBar`, `ListPicker`, `SearchBar`, o `DatePicker` e o `TimePicker` do NativeScript, um `Progress` com valor, um `Span` com estilo próprio, `visibility`, `font-family`, regras com `>`, `+` ou `~`, chamadas às APIs do iOS e do Android e plugins são recusados. Um alerta é mostrado com um [`<Alert>`](/pt/guide/native-components) na `Page`. Uma view ou função que precisa das APIs de uma plataforma pode ser escrita em [Swift e Kotlin](/pt/guide/native-code).
