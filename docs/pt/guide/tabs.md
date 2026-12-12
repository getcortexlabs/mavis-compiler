# Abas e navegação por abas

Use `Tabs` na raiz de um componente para os destinos de nível superior. Dê a cada `Tab` um `id` literal único, um `title` em string e, opcionalmente, um `icon` do Mavis Compiler, como `bookmark` ou `edit`. Cada aba contém uma `Screen`, uma `Navigation` ou um componente com raiz em uma delas. A ordem de declaração define a ordem na barra de abas.

::: code-group

```vue [Vue]
<Tabs v-model="section">
  <Tab id="books" title="Books" icon="bookmark"><Books /></Tab>
  <Tab id="journal" title="Journal" icon="edit"><Journal /></Tab>
</Tabs>
```

```tsx [React]
<Tabs value={section} onChange={setSection}>
  <Tab id="books" title="Books" icon="bookmark">
    <Books />
  </Tab>
  <Tab id="journal" title="Journal" icon="edit">
    <Journal />
  </Tab>
</Tabs>
```

```dart [Dart]
Tabs(value: section, onChange: (id) => section = id, children: [
  Tab(id: 'books', title: 'Books', icon: 'bookmark', children: [Books()]),
  Tab(id: 'journal', title: 'Journal', icon: 'edit', children: [Journal()]),
])
```

:::

Inicialize `section` com um dos IDs, por exemplo `'books'`. Alterá-lo em um evento seleciona essa aba. Omita o vínculo para começar na primeira aba e deixar o controle cuidar da própria seleção.

### Navegação independente {#independent-navigation}

Dê a cada aba o seu próprio caminho de `Navigation`. Abrir um livro pode empilhar em `bookPath`, enquanto abrir o editor do diário empilha em `journalPath`. Voltar para Books restaura a tela em que ela estava; Voltar remove do caminho ativo. Uma lista na raiz mantém sua posição de rolagem quando quem lê troca de aba ou volta de um detalhe. O SwiftUI usa `TabView` e uma `NavigationStack` por aba. O Android mostra uma barra de navegação Material e o Compose desktop mostra uma linha de abas.

O exemplo Library permite abrir um livro, trocar para Journal, escrever uma nota e voltar ao mesmo livro. [Exemplo em Vue, React e Dart](/pt/guide/library) · [Caminhos de navegação e telas de destino](/pt/guide/screens)
