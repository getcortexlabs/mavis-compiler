# Layout e estilo

`Column` e `Row` dispõem os filhos em ordem, com espaçamento zero por padrão. Defina `spacing="6"` para deixar seis unidades lógicas entre filhos adjacentes. `Stack axis="horizontal"` é a variante com eixo explícito. `Box` sobrepõe os filhos. `Grid` aceita uma única linha de colunas ou uma única coluna de linhas, com `auto`, tamanhos fixos e trilhas flexíveis iguais (`1fr`). Use `col` ou `row` para atribuir um filho a uma trilha.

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

Por padrão, um filho ocupa o espaço disponível no eixo transversal da pilha. Ao longo da pilha, ele ocupa seu tamanho natural. Tamanho, alinhamento, margem, padding, cor, raio dos cantos e estilos de fonte são resolvidos na IR antes de os modificadores nativos serem gerados. Os tamanhos usam unidades lógicas, expressas em pontos no SwiftUI e em dp no Compose. Os tamanhos de texto nativos usam pontos e sp, respectivamente, e crescem com o tamanho de texto que a pessoa escolheu, a não ser que `text-size-adjust: none` os mantenha: veja [Acessibilidade](/pt/guide/accessibility#text-size). As classes sobrepõem as regras de tag, e os atributos do elemento sobrepõem as duas. O compilador relata seletores, propriedades CSS e arranjos de grid sem suporte no próprio código-fonte. Um layout que muda com a largura da janela, como uma lista ao lado do seu detalhe em um iPad, lê [`windowWidth()`](/pt/guide/adaptive-layouts).

## Largura máxima proporcional {#proportional-maximum-width}

Use `max-width: 83%` em uma folha de estilo ou `maxWidth="83%"` em um elemento. O valor é uma porcentagem, de 0 a 100, da largura disponível. Com uma proposta finita do pai, um conteúdo curto pode se ajustar ao texto e um conteúdo mais longo pode quebrar linha no limite. Defina `textWrap` no texto que deve ocupar várias linhas. Um container sem limite horizontal não impõe nenhum limite proporcional.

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

## Estilos que mudam {#styles-that-change}

Uma classe pode existir só enquanto uma condição vale, e um estilo pode ter um valor ou outro. O app então muda o que desenha conforme a condição muda: uma aba selecionada, um campo com erro, um botão desligado.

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

| Escrito                                          | Vira                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `:class="{ selected: active }"`                  | As regras de `.selected` enquanto `active` vale                           |
| `:class="['tab', active && 'on']"`               | `.tab` sempre, `.on` enquanto `active` vale                               |
| `active ? 'tab on' : 'tab'`, um template literal | Os nomes do ramo que vale; um nome presente nos dois está sempre aplicado |
| `` `tab ${active ? 'on' : ''}` ``, `.join(' ')`  | Nomes separados uns dos outros, com espaços onde as partes se encontram   |
| `:color="late ? 'red' : 'gray'"`, `:style`       | O valor do ramo que vale                                                  |

O que muda é o que é desenhado: cores, opacidade, a fonte, os cantos, o padding e as margens. O SwiftUI e o Compose escolhem o valor enquanto o app roda, como em `.background(active ? … : Color.clear)` e `Modifier.background(if (active) … else Color.Transparent)`, então a view continua sendo a mesma view e mantém seu estado. Quando duas classes que valem ao mesmo tempo declaram a mesma propriedade, vence a que foi escrita depois na folha de estilo, e um estilo escrito no elemento vence as duas. Cada nome precisa estar inteiro: `title-${kind}` é recusado, porque a folha de estilo é lida quando o app é gerado. Tamanhos e alinhamento são os mesmos seja qual for a condição que vale; para mudar o layout, mostre outra view com `v-if`.
