---
title: 'Inputs'
description: 'v-model em um Input ou em um Toggle vira um binding.'
---

# Inputs

`v-model` em um `Input` ou em um `Toggle` vira um binding para o estado, ou para o campo, que ele nomeia:

```vue
<Input v-model="form.name" placeholder="Name" />
<Toggle v-model="form.newsletter" />
<Toggle v-for="todo in todos" :key="todo.id" v-model="todo.done" />
```

```swift
TextField(text: $form.name) {
    Text(verbatim: "Name")
}
Toggle(isOn: $form.newsletter) {}
    .labelsHidden()
ForEach(todos, id: \.id) { todo in
    Toggle(isOn: Bindable(todo).done) {}
        .labelsHidden()
}
```

Um `Input` recebe uma string e um `Toggle` recebe um booleano. Por enquanto, os dois precisam do `v-model`.

## Texto com várias linhas {#multiline-text}

`TextArea` edita uma string que contém quebras de linha. As edições atualizam o binding enquanto você digita. Dê a ele um `placeholder` para descrever o campo vazio. Ele usa o `TextEditor` do SwiftUI e um campo de texto de várias linhas do Compose.

::: code-group

```vue [Vue]
<TextArea v-model="draft" placeholder="Reading notes" />
```

```tsx [React]
<TextArea value={draft} onChange={setDraft} placeholder="Reading notes" />
```

```dart [Dart]
TextArea(value: draft, onChange: (text) => draft = text, placeholder: 'Reading notes')
```

:::

## Foco do teclado e campos que crescem {#keyboard-focus-and-growing-fields}

`Input` e `TextArea` aceitam `focused`, `focus` e `blur`. Mude o booleano para pedir ou limpar o foco nativo. Espelhe as mudanças de foco nativas no mesmo estado, para que um toque ou a navegação pelo teclado o mantenha sincronizado. Limpar o foco fecha o teclado de edição no celular. Use a linha restante de um grid para a lista e uma linha automática para o campo de composição. A tela nativa ajusta a área disponível conforme o teclado abre.

::: code-group

```vue [Vue]
<TextArea
  v-model="draft"
  :focused="editing"
  @focus="editing = true"
  @blur="editing = false"
  min-lines="1"
  max-lines="4"
  placeholder="Message"
/>
<Button text="Compose" @click="editing = true" />
```

```tsx [React]
<TextArea
  value={draft}
  onChange={setDraft}
  focused={editing}
  onFocus={() => setEditing(true)}
  onBlur={() => setEditing(false)}
  minLines={1}
  maxLines={4}
  placeholder="Message"
/>
```

```dart [Dart]
TextArea(value: draft, onChange: (text) => draft = text, focused: editing,
  onFocus: () => editing = true, onBlur: () => editing = false,
  minLines: 1, maxLines: 4, placeholder: 'Message')
```

:::

Para um `TextArea` que cresce, informe `minLines` ou `maxLines` como literais inteiros positivos. Só com um máximo, o campo começa com uma linha. Só com um mínimo, ele pode continuar crescendo. No máximo, as linhas seguintes rolam dentro do campo. Uma altura fixa definida pelo pai limita o campo. [Exemplo Messenger](/pt/guide/messenger)

## Botões e ações da barra de ferramentas desativados {#disabled-buttons-and-toolbar-actions}

`Button` e `Action` aceitam um valor booleano `disabled`. O padrão é `false`. Quando ele vira verdadeiro, o controle reflete esse estado visualmente e na acessibilidade e deixa de chamar o handler de clique. Os dois controles podem seguir a mesma regra de validação.

::: code-group

```vue [Vue]
<Button text="Save" :disabled="unchanged" @click="save" />
<!-- Inside Toolbar -->
<Action text="Save note" :disabled="unchanged" @click="save" />
```

```tsx [React]
<Button text="Save" disabled={unchanged} onClick={save} />
<Action text="Save note" disabled={unchanged} onClick={save} />
```

```dart [Dart]
Button('Save', disabled: unchanged, onClick: save),
Action(text: 'Save note', disabled: unchanged, onClick: save),
```

:::

[Busca na tela](/pt/guide/search) · [DatePicker](/pt/guide/dates) · [Exemplo completo Library](/pt/guide/library)

[HTTP e JSON tipado](/pt/guide/http) · [Formulários, ações do teclado e validação](/pt/guide/forms)
