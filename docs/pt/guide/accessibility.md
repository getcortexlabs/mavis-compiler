# Acessibilidade

O VoiceOver, no iPhone, no iPad e no Mac, e o TalkBack, no Android, leem cada view do mesmo jeito que leem os controles da própria plataforma. Um `Text` é lido como está escrito, um `Button` pelo seu texto, um `Input` pelo placeholder e uma `Image` pelo `alt`. Os atributos desta página cobrem o que a view não diz sozinha: uma linha que deve ser lida como um item só, um ícone que precisa de nome, um título, ou uma mensagem depois de uma ação.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { announce } from '@getcortexlabs/mavis-compiler/native'

const unread = ref(3)

function markRead() {
  unread.value = 0
  announce('Tudo lido')
}
</script>

<template>
  <Column>
    <Text accessibilityRole="header" class="title">Caixa de entrada</Text>
    <Row accessible>
      <Text>Ana</Text>
      <Text>Almoço amanhã?</Text>
    </Row>
    <Pressable
      :accessibilityLabel="`${unread} não lidas`"
      accessibilityHint="Marca todas as mensagens como lidas"
      @click="markRead"
    >
      <Icon name="check-circle" class="icon" />
    </Pressable>
    <Image src="wave.png" decorative class="art" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { announce } from '@getcortexlabs/mavis-compiler/native'
import { Column, Icon, Image, Pressable, Row, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Inbox() {
  const [unread, setUnread] = useState(3)

  function markRead() {
    setUnread(0)
    announce('Tudo lido')
  }

  return (
    <Column>
      <Text accessibilityRole="header" style={{ fontSize: 28 }}>
        Caixa de entrada
      </Text>
      <Row accessible>
        <Text>Ana</Text>
        <Text>Almoço amanhã?</Text>
      </Row>
      <Pressable
        accessibilityLabel={`${unread} não lidas`}
        accessibilityHint="Marca todas as mensagens como lidas"
        onClick={markRead}
      >
        <Icon name="check-circle" style={{ width: 24, height: 24 }} />
      </Pressable>
      <Image src="wave.png" decorative style={{ height: 120 }} />
    </Column>
  )
}
```

```dart [Dart]
class Inbox extends Component {
  int unread = 3;

  void markRead() {
    unread = 0;
    announce('Tudo lido');
  }

  @override
  View build() => Column(children: [
    Text('Caixa de entrada', accessibilityRole: 'header', style: Style(fontSize: 28)),
    Row(accessible: true, children: [Text('Ana'), Text('Almoço amanhã?')]),
    Pressable(
      accessibilityLabel: '$unread não lidas',
      accessibilityHint: 'Marca todas as mensagens como lidas',
      onClick: markRead,
      children: [Icon(name: 'check-circle', style: Style(width: 24, height: 24))],
    ),
    Image(src: 'wave.png', decorative: true, style: Style(height: 120)),
  ]);
}
```

:::

## Rótulos, dicas e papéis {#labels-hints-and-roles}

Todo elemento que ocupa espaço na tela aceita estes quatro atributos: `Text`, `Button`, `Pressable`, `Icon`, `Image`, os campos, os controles, os layouts e as listas. Um rótulo ou uma dica pode ser uma expressão, como em ``:accessibilityLabel="`${count} não lidas`"``, e é lido de novo quando muda.

| Atributo              | O que faz                                                                  | iOS e macOS                                      | Android e desktop                                                               |
| --------------------- | -------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `accessibilityLabel`  | É lido no lugar do que o elemento mostra                                   | `.accessibilityLabel`                            | `contentDescription`                                                            |
| `accessibilityHint`   | É lido depois de uma pausa, para dizer o que acontece ao usar o elemento   | `.accessibilityHint`                             | O rótulo do clique de um `Pressable` ou `Button`, `stateDescription` nos outros |
| `accessibilityRole`   | `header`, `button`, `link` ou `image`                                      | `.accessibilityAddTraits(.isHeader)` e os outros | `heading()`, `Role.Button` ou `Role.Image`                                      |
| `accessibilityHidden` | O elemento não é lido, nem nada que ele contém. Um booleano que pode mudar | `.accessibilityHidden`                           | `clearAndSetSemantics { }`                                                      |

O Compose não tem papel de link, então um `link` é lido como botão no Android. Um `header` deixa quem usa VoiceOver ou TalkBack pular de um título para o próximo pelo rotor ou pelos controles de leitura.

`Toggle` e `Slider` não aceitam dica. O Android lê se o toggle está ligado, ou onde o slider está, no lugar onde leria a dica, então o compilador recusa a dica. Diga o que o controle faz no rótulo. Uma `Image` não aceita `accessibilityLabel`, porque o `alt` já é o rótulo dela.

## Ler um grupo como um só {#reading-a-group-as-one}

`accessible` em `Row`, `Column`, `Stack`, `Box` ou `Grid` lê o que o layout contém como um elemento só. Uma linha de lista com nome, mensagem e data passa a ter uma parada em vez de três. Vira `.accessibilityElement(children: .combine)` no SwiftUI e `Modifier.semantics(mergeDescendants = true)` no Compose.

Um layout que recebe rótulo, dica ou papel também é lido como um elemento só: o rótulo é lido no lugar do que ele contém. Um `Pressable` é sempre um elemento só, lido pelo rótulo, ou pelo que contém quando não tem rótulo.

## Imagens e ícones {#images-and-icons}

Uma `Image` é lida pelo `alt`. Uma imagem que só enfeita é marcada como `decorative`, ou recebe um `alt=""` vazio, como na web, o que diz ao compilador que ela é pulada de propósito. Um `Icon` é lido pelo nome do símbolo, a não ser que receba um `accessibilityLabel`. Um ícone ao lado de um texto que já diz a mesma coisa recebe `accessibilityHidden`.

## Tamanho do texto {#text-size}

O texto cresce com o tamanho que a pessoa escolheu nos ajustes do sistema. No iPhone e no iPad, `font-size: 17` vira a fonte do sistema em 17 pontos, escalada por `@ScaledMetric` como o texto do corpo, então um título continua maior que o texto em volta em qualquer tamanho. No Android, os tamanhos são em `sp`, que já seguem a escala da fonte.

`text-size-adjust: none` mantém o texto de um elemento, e de tudo que ele contém, no tamanho escrito. Use para o que não tem espaço para crescer, como o selo de uma aba ou um número grande numa moldura fixa. No React se escreve `textSizeAdjust: 'none'`, e no Dart `Style(textSizeAdjust: 'none')`.

```css
.badge {
  font-size: 12;
  text-size-adjust: none;
}
```

No SwiftUI vira `.dynamicTypeSize(.large)`. No Compose o elemento é desenhado com escala de fonte 1.

## Espaço para tocar {#room-to-touch}

Um `Pressable` e um `Button` recebem o toque em qualquer ponto de um quadrado de pelo menos 44 por 44 pontos no iPhone e no iPad, e 48 por 48 dp no Android, como pedem a Apple e o Material. O que é desenhado mantém o tamanho: o controle fica no meio desse espaço, e o espaço em volta recebe o toque. Um ícone de 24 pontos dentro de um `Pressable` ocupa, então, 44 pontos na linha. As ações da barra têm o mesmo espaço. No Mac e no desktop, onde o ponteiro é preciso, os controles ficam do tamanho em que são desenhados.

## Anúncios {#announcements}

`announce(message)` lê uma mensagem em voz alta quando o VoiceOver ou o TalkBack está ligado. Use depois de uma ação cujo resultado nada na tela diz, como "Salvo" ou "3 resultados". É uma função de `@getcortexlabs/mavis-compiler/native`, como as [APIs do dispositivo](/pt/guide/native-apis), e o Dart a tem em `package:mavis_compiler/mavis_compiler.dart`.

| Plataforma  | O que faz                                                |
| ----------- | -------------------------------------------------------- |
| iOS e macOS | `AccessibilityNotification.Announcement(message).post()` |
| Android     | `announceForAccessibility` na janela                     |
| Desktop     | Nada: o leitor de tela lê a janela como ela está         |

`accessibilityLiveRegion` num `Text` lê o texto em voz alta toda vez que ele muda, como num contador ou num erro abaixo de um campo. O SwiftUI publica um anúncio quando o texto muda, e o Compose marca o texto como uma região viva educada (`LiveRegionMode.Polite`).

## Avisos {#warnings}

O build avisa sobre o que o VoiceOver e o TalkBack leriam como nada. O app continua sendo gerado, e cada aviso aponta a linha:

- um `Pressable` que contém só ícones ou imagens sem `alt`, e não tem `accessibilityLabel`;
- uma `Image` sem o atributo `alt` que não está marcada como `decorative`.

```text
src/Inbox.vue:12:5: warning: This Pressable holds only an icon, which VoiceOver and TalkBack read as nothing: say what it does in an accessibilityLabel [accessibility]
```

## Como conferir {#checking-it}

Um [fluxo de UI](/pt/guide/flows) encontra as views pelo que elas são lidas, então um fluxo que toca `{ "tap": "3 não lidas" }` só passa quando o rótulo chegou à plataforma. Para ouvir o app, ligue o VoiceOver no Simulador pelo Accessibility Inspector do Xcode, e o TalkBack no emulador. O maior tamanho de texto fica em Tela e Tamanho do Texto no iOS, e em Tamanho da exibição e do texto no Android.
