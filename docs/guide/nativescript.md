# Compiling a NativeScript app

Mavis Compiler compiles an app written with [NativeScript-Vue](https://nativescript-vue.org) into SwiftUI for iOS and macOS and Compose for Android and desktop, without rewriting it. The generated app uses the platform UI directly and has no JavaScript runtime.

A project whose `package.json` depends on `nativescript-vue` is read as one. Its templates hold the elements of NativeScript, and what it imports from `nativescript-vue` is what Vue gives, as `ref`, `computed` and `watch`:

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

Build the root component, as `src/App.vue`, for now: `app.ts`, which starts the app in NativeScript, is not read yet.

## Elements

| NativeScript                                                         | What it becomes                                                                               |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `Frame`                                                              | A [`Navigation`](/guide/screens) that starts with its first `Page`                            |
| `Page`, `actionBarHidden`                                            | A `Screen`, and `toolbarHidden`                                                               |
| `ActionBar`, `ActionItem`                                            | Its toolbar with a title, and its actions; `ios.position` puts one at the start or at the end |
| `StackLayout`, `orientation`                                         | A `Stack` along its axis                                                                      |
| `GridLayout`, `rows`, `columns`, `row`, `col`                        | A `Grid`: one row of columns, one column of rows, or its children on top of one another       |
| `ScrollView`, `ContentView`                                          | A `Scroll` and a `Box`                                                                        |
| `Label`, `FormattedString`, `Span`                                   | A `Text`; the `Span`s of a `FormattedString` are written one after the other                  |
| `Button`, `@tap`                                                     | A `Button`. Any other element with `@tap` is pressed as a whole                               |
| `TextField`, `hint`, `keyboardType`, `returnKeyType`, `@returnPress` | An `Input` with its placeholder, keyboard, return key and submit                              |
| `TextView`                                                           | A `TextArea`                                                                                  |
| `Switch`, `Slider` (`minValue`, `maxValue`)                          | A `Toggle` and a `Slider`, through `v-model`                                                  |
| `Image`, `stretch`                                                   | An `Image`; `aspectFit` and `aspectFill` fit it inside or fill its room                       |
| `ActivityIndicator`, `busy`                                          | A `Progress` that turns while it is busy                                                      |
| `WebView`                                                            | A `WebView`                                                                                   |

`isEnabled` disables an element while it is false. The attributes of style, as `margin`, `padding`, `horizontalAlignment`, `fontSize`, `color` and `textWrap`, and the classes of the `<style>` of the component, including rules for an element, as `Label { font-size: 15 }`, are read as in [layout and style](/guide/layout-and-style). A message about an element names it as it was written, as `maxLines is not supported on Label yet`.

## What is not supported yet

Going from page to page with `$navigateTo` and `$navigateBack`, vue-router-ns, the modules of `@nativescript/core`, as `ApplicationSettings` and `Dialogs`, and the global `app.css`, read with `app.ts`, are next. `ListView`, `WrapLayout`, `FlexboxLayout`, `DockLayout`, `AbsoluteLayout`, `TabView`, `SegmentedBar`, `ListPicker`, `SearchBar`, the `DatePicker` and `TimePicker` of NativeScript, a `Progress` with a value, a `Span` with a style of its own, `visibility`, rules for an element inside another, as `.card Image`, calls to the APIs of iOS and Android, and plugins are refused. A view or a function that needs the APIs of a platform can be written in [Swift and Kotlin](/guide/native-code).
