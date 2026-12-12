# Pressable

Use `Pressable` quando todo o conteúdo deve ativar uma única ação. O rótulo pode conter imagens, texto, um grid ou uma linha personalizada. Vários filhos diretos são empilhados na vertical. Coloque um `Row` dentro para conteúdo na horizontal. Tamanho e padding pertencem à área de toque.

::: code-group

```vue [Vue]
<Pressable :accessibility-label="contact.name" @click="open(contact.id)">
  <Row><Image :src="contact.avatar" :assets="['./mara.png', './jules.png']" /><Text>{{ contact.name }}</Text></Row>
</Pressable>
```

```tsx [React]
<Pressable accessibilityLabel={contact.name} onClick={() => open(contact.id)}>
  <Row>
    <Image src={contact.avatar} assets={['./mara.png', './jules.png']} />
    <Text>{contact.name}</Text>
  </Row>
</Pressable>
```

```dart [Dart]
Pressable(accessibilityLabel: contact.name, onClick: () => open(contact.id),
  children: [Row(children: [
    Image(src: contact.avatar, assets: ['./mara.png', './jules.png']),
    Text(contact.name),
  ])])
```

:::

Informe um `accessibilityLabel` com significado. A árvore de acessibilidade nativa expõe o conteúdo como um botão com esse nome. Tocar no conteúdo, ativar o botão em foco pelo teclado ou usar a ação de acessibilidade dele chama `click`. O SwiftUI escurece o rótulo durante o toque e o Compose usa a indicação de clique nativa. `disabled` impede a ativação e expõe o estado desativado. Coloque as ações secundárias em controles irmãos separados, para que cada um tenha o próprio alvo de foco. [Exemplo Messenger](/pt/guide/messenger)
