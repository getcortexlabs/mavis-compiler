# Swipe, hold, reorder and load more

A `List` does what the rows of a native list do. A row wrapped in a `ListItem` is swiped away to delete it and held for a menu of actions. A `List` with `reorder` moves a row that is held and dragged. `@end-reached` runs when the last row comes into view, which is where the next page loads.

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

| Written                    | What it does                                                                | SwiftUI                     | Compose                                 |
| -------------------------- | --------------------------------------------------------------------------- | --------------------------- | --------------------------------------- |
| `ListItem` with `@delete`  | Swiping the row toward its start deletes it, with a red trash button        | `.swipeActions`             | `SwipeToDismissBox`                     |
| `ListItem` with `:actions` | Holding the row, or a right click on a Mac, opens a menu of the names given | `.contextMenu`              | A `DropdownMenu` held open over the row |
| `List` with `reorder`      | Holding a row and dragging it moves it in the array the rows come from      | `.onMove`                   | The row follows the finger, then moves  |
| `List` with `@end-reached` | Runs when the last row comes into view, once for each length the array has  | `.onAppear` of the last row | A `LaunchedEffect` of the last row      |

`@action` is given the name that was chosen. `@delete` runs the same as any handler: it is what takes the row out of the array, which can wait for a server first. When it does not take the row out, the row comes back.

`reorder` changes the array itself, so the rows come from a state, a field of one or a prop bound with `v-model`. To keep the order somewhere else too, watch the array. Holding a row either moves it or opens its menu, so a `List` with `reorder` has no `actions` on its rows. A `List` that keeps its place with `initialAnchor`, `followEnd` or `scrollTo` does not reorder or delete its rows yet.

A `ListItem` is only the row of a `List`, and holds one row component or layout.
