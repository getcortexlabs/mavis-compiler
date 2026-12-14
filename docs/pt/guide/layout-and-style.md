# Layout e estilo

`Column` e `Row` dispõem os filhos em ordem, com espaçamento zero por padrão. Defina `spacing="6"` para deixar seis unidades lógicas entre filhos adjacentes. `Stack axis="horizontal"` é a variante com eixo explícito. `Box` sobrepõe os filhos.

`Grid` distribui o espaço que sobra entre as colunas flexíveis. Em `columns="2* 1 3*"`, a coluna do meio tem um ponto e as outras recebem 2/5 e 3/5 do restante. Uma grade de um só eixo também aceita `auto`. Para várias linhas e colunas, use colunas fixas ou proporcionais e linhas `auto`, fixas ou proporcionais. Dê um filho a cada célula com `row` e `col` a partir de zero. Células mescladas e colunas `auto` em várias linhas continuam sem suporte.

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

Por padrão, um filho ocupa o espaço disponível no eixo transversal da pilha. Ao longo da pilha, ele ocupa seu tamanho natural. Tamanho, alinhamento, margem, padding, cor, raio dos cantos e estilos de fonte são resolvidos na IR antes de os modificadores nativos serem gerados. Os tamanhos usam unidades lógicas, expressas em pontos no SwiftUI e em dp no Compose. Os tamanhos de texto nativos usam pontos e sp, respectivamente, e crescem com o tamanho de texto que a pessoa escolheu, a não ser que `text-size-adjust: none` os mantenha: veja [Acessibilidade](/pt/guide/accessibility#text-size). As classes sobrepõem as regras de tag, as regras de um elemento dentro de outros sobrepõem as classes, e os atributos do elemento sobrepõem todas: veja [seletores](#selectors). O compilador relata seletores, propriedades CSS e arranjos de grid sem suporte no próprio código-fonte. Um layout que muda com a largura da janela, como uma lista ao lado do seu detalhe em um iPad, lê [`windowWidth()`](/pt/guide/adaptive-layouts).

## Seletores {#selectors}

Uma regra nomeia uma classe, `.card`, um elemento, `Image`, ou os dois juntos, `.date-choice.selected` e `Text.title`. Nomes separados uns dos outros estilizam um elemento dentro de outros, em qualquer profundidade, no template do mesmo componente: `.compact-card .photo-card Image` é uma `Image` dentro de um elemento da classe `photo-card` dentro de um da classe `compact-card`.

```vue
<template>
  <Column class="stay" :class="{ 'compact-card': compact }">
    <Image class="photo" :src="stay.image" />
    <Text :class="chosen ? 'choice selected' : 'choice'">{{ stay.title }}</Text>
  </Column>
</template>

<style scoped>
.compact-card .photo {
  border-radius: 20;
}
.choice.selected {
  border-color: #222222;
}
</style>
```

Um elemento recebe primeiro as regras do seu elemento, depois as das suas classes, depois as dele dentro de outros ou de classes juntas, cada grupo na ordem em que foi escrito, e por último os seus próprios atributos. Uma regra vale enquanto as classes que ela nomeia estão lá: quando uma só está lá enquanto uma condição vale, como `compact` acima, a regra é um [estilo que muda](#styles-that-change) com essa condição, unida com `&&` à condição da classe do próprio elemento. Uma regra que vale enquanto uma condição vale vem depois das que valem sempre. Um filho (`>`), um irmão (`+`, `~`), um atributo (`[lang]`) e uma pseudo-classe (`:active`) são recusados.

## Bordas, sombras e texto {#borders-shadows-and-text}

| Propriedade                                              | Recebe                                                            | SwiftUI                                                        | Compose                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| `border-width`, `border-color`                           | De um a quatro valores, com os lados preenchidos como `margin`    | `.overlay(RoundedRectangle(cornerRadius:).strokeBorder())`     | `Modifier.border(width, color, shape)`                     |
| `border-top-width`, `border-top-color` e os outros lados | Um valor                                                          | Uma linha em um `.overlay` ao longo dessa borda                | Linhas desenhadas com `drawBehind`                         |
| `box-shadow`                                             | `0 2 3 rgba(0, 0, 0, 0.15)`: deslocamentos, desfoque, cor; `none` | `.shadow(color:radius:x:y:)`, com o raio na metade do desfoque | `Modifier.dropShadow`                                      |
| `background`                                             | Uma cor, como `background-color`                                  | `.background()`                                                | `Modifier.background()`                                    |
| `min-width`, `min-height`                                | Pontos                                                            | `.frame(minWidth:minHeight:)`                                  | `Modifier.defaultMinSize()`                                |
| `letter-spacing`                                         | Ems, como `0.05`                                                  | `.tracking()`, em pontos do tamanho da fonte                   | `letterSpacing` em `em`                                    |
| `line-height`                                            | Os pontos somados entre as linhas, como o NativeScript lê         | `.lineSpacing()`                                               | `lineHeight`, 1,2 vez o tamanho da fonte mais esses pontos |
| `text-transform`                                         | `none`, `uppercase`, `lowercase`, em `Text` e `Button`            | `.textCase()`                                                  | `uppercase()`, `lowercase()`                               |
| `text-decoration`                                        | `none`, `underline`, `line-through`                               | `.underline()`, `.strikethrough()`                             | `textDecoration`                                           |
| `placeholder-color`                                      | Uma cor, em `Input` e `TextArea`                                  | O `.foregroundStyle()` do prompt                               | A cor da dica                                              |
| `android-elevation`                                      | `0`: nenhuma view recebe elevação                                 | Nada                                                           | Nada                                                       |

Use `background: linear-gradient(to right, red, white 40%, blue)` para um degradê com duas ou mais cores. A direção pode ser `to right`, `to left`, `to top` ou `to bottom` (padrão). Posições em porcentagem vão de 0% a 100% em ordem crescente. As cores intermediárias sem posição dividem o intervalo igualmente. `scaleX="-1"` espelha a imagem na horizontal e `scaleY="-1"` na vertical, preservando o espaço no layout.

Uma borda com largura e sem cor é preta. Imagens em `background`, gradientes radiais, várias sombras, espalhamento e `inset` em `box-shadow` continuam sem suporte.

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

O que muda é o que é desenhado: cores, opacidade, a fonte, os cantos, as bordas, as sombras, o padding e as margens. O SwiftUI e o Compose escolhem o valor enquanto o app roda, como em `.background(active ? … : Color.clear)` e `Modifier.background(if (active) … else Color.Transparent)`, então a view continua sendo a mesma view e mantém seu estado. Quando duas classes que valem ao mesmo tempo declaram a mesma propriedade, vence a que foi escrita depois na folha de estilo, e um estilo escrito no elemento vence as duas. Cada nome precisa estar inteiro: `title-${kind}` é recusado, porque a folha de estilo é lida quando o app é gerado. Tamanhos e alinhamento são os mesmos seja qual for a condição que vale; para mudar o layout, mostre outra view com `v-if`.
