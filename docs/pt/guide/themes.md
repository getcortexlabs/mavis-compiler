---
title: 'Temas e modo escuro'
description: 'Propriedades personalizadas como design tokens, um tema que todo componente lê e cores que mudam quando o sistema está no modo escuro.'
---

# Temas e modo escuro

Um app acompanha o sistema quando ele escurece, e quando volta, enquanto roda. O que uma folha de estilo deixa para a plataforma muda sozinho: o texto, o que fica atrás de uma tela e o que pode ser pressionado. Uma cor que uma folha de estilo define pode receber outra para quando o sistema está escuro.

## Propriedades personalizadas {#custom-properties}

Uma folha de estilo declara propriedades personalizadas em `:root` e as lê com `var()`, com o valor a usar quando uma não está declarada depois de uma vírgula. Uma cor, um comprimento, um número: qualquer valor é escrito uma vez e lido onde for o mesmo.

```vue
<style scoped>
:root {
  --surface: #f2f4f7;
  --ink: #1d2330;
  --space: 16;
}

.card {
  background-color: var(--surface);
  padding: var(--space);
}

.title {
  color: var(--ink, black);
}
</style>
```

## Quando o sistema está escuro {#when-the-system-is-dark}

`@media (prefers-color-scheme: dark)` dá outro valor às propriedades personalizadas, e outra cor a uma regra, quando o sistema está escuro. Toda cor que as lê muda com o sistema:

```css
@media (prefers-color-scheme: dark) {
  :root {
    --surface: #1f2430;
    --ink: #e8ecf3;
  }

  .badge {
    background-color: #3a2f12;
  }
}
```

Como no CSS, uma regra escrita depois de outra que seleciona as mesmas views vence, então uma regra de `prefers-color-scheme: dark` vem depois da que ela altera. Só as cores mudam: um comprimento que é outro quando o sistema está escuro é recusado, e uma cor definida só para o modo escuro, sem nenhuma para o modo claro, também. Outras media queries ainda não têm suporte.

| Destino         | Uma cor com tom escuro                                   |
| --------------- | -------------------------------------------------------- |
| SwiftUI         | `Color(light:dark:)`, um `UIColor` ou `NSColor` dinâmico |
| Jetpack Compose | `isSystemInDarkTheme()`, lido onde a cor é usada         |

No Android, o app desenha seu próprio fundo e texto nas cores do modo do sistema, e os ícones da barra de status o acompanham. No iOS e no Mac, o SwiftUI já faz isso.

## O tema de um app {#the-theme-of-an-app}

`theme` no `mavis.json` nomeia um arquivo CSS cujas propriedades personalizadas toda folha de estilo do app lê, como design tokens: os blocos `<style>` do Vue, os arquivos CSS dos componentes React e as folhas de estilo dos componentes Dart.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "theme": "src/theme.css"
}
```

```css [src/theme.css]
:root {
  --accent: #2563a8;
  --surface: #f2f4f7;
  --space: 16;
}

@media (prefers-color-scheme: dark) {
  :root {
    --accent: #7aa7e6;
    --surface: #1f2430;
  }
}
```

O tema contém apenas propriedades personalizadas: os estilos de um componente ficam nele. Um componente que declara uma no seu próprio `:root` dá a ela o seu próprio valor.
