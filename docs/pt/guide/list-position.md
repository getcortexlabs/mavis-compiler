# Posição e âncoras da lista

Cada linha de uma `List` tem uma chave única e estável, em string ou número. Use um ID de banco de dados ou um ID de mensagem que sobreviva a inserções e reordenações. O Dart dá a esse mesmo elemento o nome `ListView`. As listas precisam de uma área visível limitada, como uma tela ou a linha `*` de um grid.

::: code-group

```vue [Vue]
<List
  initial-anchor="end"
  follow-end
  :scroll-to="pinned"
  scroll-align="center"
  :scroll-trigger="revision"
>
  <Text v-for="message in messages" :key="message.id">{{ message.text }}</Text>
</List>
```

```tsx [React]
<List initialAnchor="end" followEnd scrollTo={pinned} scrollAlign="center" scrollTrigger={revision}>
  {messages.map((message) => (
    <Text key={message.id}>{message.text}</Text>
  ))}
</List>
```

```dart [Dart]
ListView(initialAnchor: 'end', followEnd: true, scrollTo: pinned,
  scrollAlign: 'center', scrollTrigger: revision, children: [
    for (final message in messages) Text(message.text, key: message.id),
  ])
```

:::

| Opção           | Comportamento                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `initialAnchor` | `start` (padrão) ou `end`. O primeiro layout não vazio abre nessa borda.                                                                                                                                           |
| `followEnd`     | Quando ativada, as linhas adicionadas ao final continuam à vista se quem lê estava a até 24 pontos do fim. Rolar para cima preserva a posição de leitura atual.                                                    |
| `scrollTo`      | Uma chave de linha do mesmo tipo da identidade da lista. Um alvo que já existe tem prioridade na primeira exibição. Alterá-lo salta para a linha correspondente. Uma chave ausente deixa a área visível onde está. |
| `scrollAlign`   | Posiciona o alvo em `start` (padrão), `center` ou `end`, limitado pela extensão rolável.                                                                                                                           |
| `scrollTrigger` | Altere esse valor numérico para repetir um salto, inclusive para a mesma chave.                                                                                                                                    |

Inserir itens mais antigos no início mantém a linha visível ancorada pela sua identidade. Dar novos IDs a linhas existentes descarta essa identidade. Uma view de histórico pode deixar as mensagens que chegam acompanharem o fim enquanto alguém lê a conversa mais recente e preservar a posição dessa pessoa assim que ela rolar de volta. [Exemplo de mensageiro](/pt/guide/messenger)

O SwiftUI acompanha a identidade visível com um layout de alvo de rolagem. O Compose mantém cada linha sob a sua chave estável e alinha os saltos com a área visível medida. [SwiftUI scroll position](<https://developer.apple.com/documentation/swiftui/view/scrollposition(id:anchor:)>) · [Compose LazyListState](https://developer.android.com/reference/kotlin/androidx/compose/foundation/lazy/LazyListState)
