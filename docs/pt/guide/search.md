# Busca em uma tela

Coloque um único `Search` diretamente dentro de `Screen`, ao lado do conteúdo e de uma `Toolbar` opcional. Ligue a consulta a uma string e informe um `placeholder` opcional. Digitar e limpar atualizam essa string. Seu componente decide quais registros correspondem, então uma consulta pode buscar em títulos, nomes ou outro campo.

::: code-group

```vue [Vue]
<Screen>
  <Search v-model="query" placeholder="Search books" />
  <List><Text v-for="book in results" :key="book" :text="book" /></List>
</Screen>
```

```tsx [React]
<Screen>
  <Search value={query} onChange={setQuery} placeholder="Search books" />
  <List>
    {results.map((book) => (
      <Text key={book}>{book}</Text>
    ))}
  </List>
</Screen>
```

```dart [Dart]
Screen(children: [
  Search(value: query, onChange: (text) => query = text, placeholder: 'Search books'),
  ListView(children: [for (final book in results) Text(book, key: book)]),
])
```

:::

Para uma correspondência sem diferenciar maiúsculas de minúsculas, o exemplo em Vue deriva `results` com `computed(() => books.value.filter(book => book.toLowerCase().includes(query.value.trim().toLowerCase())))`. O SwiftUI anexa `searchable` à tela, deixando que o host posicione o campo de busca. O Compose renderiza um campo de busca Material acima do conteúdo. [Implementação completa em cada linguagem](/pt/guide/library)

[HTTP e JSON tipado](/pt/guide/http) · [Formulários, ações de teclado e validação](/pt/guide/forms)
