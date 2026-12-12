# Deslizar, segurar, reordenar e carregar mais

Uma `List` faz o que as linhas de uma lista nativa fazem. Uma linha envolvida em um `ListItem` é deslizada para ser excluída e segurada para abrir um menu de ações. Uma `List` com `reorder` move uma linha que é segurada e arrastada. `@end-reached` executa quando a última linha entra na tela, que é onde a próxima página carrega.

::: code-group

```vue [Vue]
<List reorder @end-reached="loadMore">
  <Text v-for="todo in todos" :key="todo.id">{{ todo.title }}</Text>
</List>

<List @end-reached="loadMore">
  <ListItem
    v-for="todo in todos"
    :key="todo.id"
    :actions="['Archive', 'Share']"
    @action="(name) => act(todo, name)"
    @delete="remove(todo.id)"
  >
    <TodoRow :todo="todo" />
  </ListItem>
</List>
```

```tsx [React]
<List onEndReached={loadMore}>
  {todos.map((todo) => (
    <ListItem
      key={todo.id}
      actions={['Archive', 'Share']}
      onAction={(name) => act(todo, name)}
      onDelete={() => remove(todo.id)}
    >
      <TodoRow todo={todo} />
    </ListItem>
  ))}
</List>
```

```dart [Dart]
ListView(onEndReached: loadMore, children: [
  for (final todo in todos)
    ListItem(
      key: todo.id,
      actions: ['Archive', 'Share'],
      onAction: (name) => act(todo, name),
      onDelete: () => remove(todo.id),
      child: TodoRow(todo: todo),
    ),
])
```

:::

| Escrito                   | O que faz                                                                                      | SwiftUI                     | Compose                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------- |
| `ListItem` com `@delete`  | Deslizar a linha em direção ao seu início a exclui, com um botão vermelho de lixeira           | `.swipeActions`             | `SwipeToDismissBox`                            |
| `ListItem` com `:actions` | Segurar a linha, ou clicar com o botão direito em um Mac, abre um menu com os nomes informados | `.contextMenu`              | Um `DropdownMenu` mantido aberto sobre a linha |
| `List` com `reorder`      | Segurar uma linha e arrastá-la a move no array de onde as linhas vêm                           | `.onMove`                   | A linha acompanha o dedo e depois se move      |
| `List` com `@end-reached` | Executa quando a última linha entra na tela, uma vez para cada tamanho que o array tem         | `.onAppear` da última linha | Um `LaunchedEffect` da última linha            |

`@action` recebe o nome que foi escolhido. `@delete` executa como qualquer handler: é ele que tira a linha do array, o que pode esperar antes por um servidor. Quando ele não tira a linha, a linha volta.

`reorder` altera o próprio array, então as linhas vêm de um estado, de um campo de um estado ou de uma prop vinculada com `v-model`. Para guardar a ordem também em outro lugar, use um watcher no array. Segurar uma linha ou a move ou abre seu menu, então uma `List` com `reorder` não tem `actions` nas suas linhas. Uma `List` que mantém sua posição com `initialAnchor`, `followEnd` ou `scrollTo` ainda não reordena nem exclui suas linhas.

Um `ListItem` é apenas a linha de uma `List` e contém um único componente ou layout de linha.
