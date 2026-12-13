# Layout and style

`Column` and `Row` lay out children in order, with zero spacing by default. Set `spacing="6"` to leave six logical units between adjacent children. `Stack axis="horizontal"` is the explicit-axis variant. `Box` overlays its children. `Grid` supports a single row of columns or a single column of rows, with `auto`, fixed lengths and equal flexible tracks (`1fr`). Use `col` or `row` to assign a child to a track.

```vue
<template>
  <Column class="card">
    <Text class="title">Shopping list</Text>
    <Grid columns="1fr auto">
      <Text col="0">Unpaid</Text>
      <Text col="1">3</Text>
    </Grid>
  </Column>
</template>

<style scoped>
.card {
  padding: 12 16;
  background-color: white;
  border-radius: 12;
}
.title {
  font-size: 18;
  font-weight: 600;
}
</style>
```

A child fills the available space across a stack by default. Along the stack it takes its natural size. Size, alignment, margin, padding, color, corner radius and font styles are resolved into the IR before native modifiers are generated. Sizes use logical units, expressed in points in SwiftUI and dp in Compose. Native text sizes use points and sp respectively, and grow with the text size the person chose unless `text-size-adjust: none` keeps them: see [Accessibility](/guide/accessibility#text-size). Classes override tag rules, and element attributes override both. The compiler reports unsupported selectors, CSS properties and grid arrangements at the source. A layout that changes with the width of the window, as a list beside its detail on an iPad, reads [`windowWidth()`](/guide/adaptive-layouts).

## Proportional maximum width

Use `max-width: 83%` in a stylesheet or `maxWidth="83%"` on an element. The value is a percentage from 0 through 100 of the available width. With a finite parent proposal, short content can hug its text and longer content can wrap at the cap. Set `textWrap` on text that should span lines. A horizontally unbounded container provides no proportional limit.

::: code-group

```vue [Vue]
<Text max-width="83%" text-wrap="true">{{ message.text }}</Text>
```

```tsx [React]
<Text maxWidth="83%" textWrap>
  {message.text}
</Text>
```

```dart [Dart]
Text(message.text, style: Style(maxWidth: '83%', textWrap: true))
```

:::

## Styles that change

A class can be there only while a condition holds, and a style can be one value or another. The app then changes what it draws as the condition changes: a selected tab, a field with an error, a button that is off.

::: code-group

```vue [Vue]
<template>
  <Row class="tab" :class="{ selected: active }">
    <Text :class="active ? 'label on' : 'label'">{{ title }}</Text>
    <Text :color="count > 99 ? '#d70015' : '#8e8e93'" :style="{ opacity: enabled ? 1 : 0.4 }">
      {{ count }}
    </Text>
  </Row>
</template>

<style scoped>
.tab {
  padding: 8 12;
}
.selected {
  background-color: #e5f1ff;
  border-radius: 10;
}
.label {
  font-size: 15;
}
.on {
  color: #0a84ff;
  font-weight: 600;
}
</style>
```

```tsx [React]
<Row className={`tab ${active ? 'selected' : ''}`}>
  <Text className={['label', active && 'on'].filter(Boolean).join(' ')}>{title}</Text>
  <Text style={{ color: count > 99 ? '#d70015' : '#8e8e93', opacity: enabled ? 1 : 0.4 }}>
    {count}
  </Text>
</Row>
```

```dart [Dart]
Row(className: active ? 'tab selected' : 'tab', children: [
  Text(title, className: 'label ${active ? 'on' : ''}'),
  Text('$count', style: Style(color: count > 99 ? '#d70015' : '#8e8e93', opacity: enabled ? 1.0 : 0.4)),
])
```

:::

| Written                                         | Becomes                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| `:class="{ selected: active }"`                 | The rules of `.selected` while `active` holds                      |
| `:class="['tab', active && 'on']"`              | `.tab` always, `.on` while `active` holds                          |
| `active ? 'tab on' : 'tab'`, a template literal | The names of the branch that holds; a name in both is always there |
| `` `tab ${active ? 'on' : ''}` ``, `.join(' ')` | Names apart from one another, with spaces where the parts meet     |
| `:color="late ? 'red' : 'gray'"`, `:style`      | The value of the branch that holds                                 |

What changes is what is drawn: colors, opacity, the font, the corners, padding and margins. SwiftUI and Compose choose the value as the app runs, as in `.background(active ? … : Color.clear)` and `Modifier.background(if (active) … else Color.Transparent)`, so the view stays the same view and keeps its state. Where two classes that hold at once declare the same property, the one written later in the stylesheet wins, and a style written on the element wins over both. Each name has to be whole: `title-${kind}` is refused, because the stylesheet is read when the app is built. Sizes and alignment are the same whatever holds; to change the layout, show another view with `v-if`.
