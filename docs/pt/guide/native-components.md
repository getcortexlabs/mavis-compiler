---
title: 'Componentes nativos'
description: 'Os elementos do Mavis Compiler disponíveis para Vue, React e Dart, com suas implementações em SwiftUI e Compose.'
---

# Componentes nativos

Use estes elementos em um template Vue, importe-os de `@rafaelaugusto/mavis-compiler-react/ui` em TSX ou construa-os a partir de `package:mavis_compiler/mavis_compiler.dart` em Dart. A coluna SwiftUI vale para iOS e macOS. A coluna Compose vale para Android e desktop JVM.

## Telas e navegação {#screens-and-navigation}

| Elemento     | Use para                                                                                                                                   | SwiftUI                                                              | Compose                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `Tabs`       | Alternar entre destinos de nível superior usando uma seleção opcional em string.                                                           | `TabView`                                                            | Barra de navegação Material no Android ou linha de abas no desktop                             |
| `Tab`        | Nomear um destino e dar a ele uma pilha de navegação independente.                                                                         | Item de aba com tag                                                  | Conteúdo com chave e seletor de aba                                                            |
| `Search`     | Editar a consulta de busca de uma tela.                                                                                                    | `searchable`                                                         | Campo de busca Material                                                                        |
| `Navigation` | Abrir telas a partir de um caminho de IDs ou de modelos de rota. Voltar remove a última entrada.                                           | `NavigationStack` com `navigationDestination` para um caminho ligado | Uma pilha que guarda as entradas anteriores e trata o Voltar do Android ou o Escape do desktop |
| `Screen`     | Dar a uma tela um elemento de conteúdo e uma barra de ferramentas opcional. Um componente de tela importado pode ser a raiz ou um destino. | Conteúdo com modifiers de título, fundo e barra de ferramentas       | `Column` em tamanho total com um `Box` de conteúdo                                             |
| `Toolbar`    | Definir o título da tela e posicionar ações no início ou no fim.                                                                           | Título de navegação e itens da barra de ferramentas                  | Uma `Row` de ações e o texto do título, com uma linha separada para um título grande           |
| `Action`     | Colocar uma ação nomeada, texto ou ícone em uma barra de ferramentas e tratar o clique.                                                    | `ToolbarItem` contendo um `Button`                                   | Texto ou ícone clicável com semântica de botão                                                 |
| `Alert`      | Pedir confirmação e tratar a ação confirmada.                                                                                              | `alert(isPresented:)`                                                | `AlertDialog` Material                                                                         |
| `Sheet`      | Apresentar uma tela definida pelo app, com seus próprios controles.                                                                        | `sheet(isPresented:)`                                                | `ModalBottomSheet` no Android ou um `Dialog` no desktop                                        |

[Navegação por abas](/pt/guide/tabs) · [Busca](/pt/guide/search) · [Declare suas próprias telas em Vue, React e Dart](/pt/guide/screens#choosing-between-screen-components)

## Layout {#layout}

| Elemento   | Use para                                                                                                         | SwiftUI                                            | Compose                                          |
| ---------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| `Column`   | Organizar os filhos na vertical.                                                                                 | `VStack`                                           | `Column`                                         |
| `Row`      | Organizar os filhos na horizontal.                                                                               | `HStack`                                           | `Row`                                            |
| `Stack`    | Escolher um layout vertical ou horizontal com `axis`.                                                            | `VStack` ou `HStack`                               | `Column` ou `Row`                                |
| `Box`      | Sobrepor os filhos no mesmo espaço.                                                                              | `ZStack`                                           | `Box`                                            |
| `Grid`     | Dispor uma única linha de colunas ou uma única coluna de linhas. Sem trilhas, os filhos se sobrepõem.            | `HStack`, `VStack` ou `ZStack` conforme as trilhas | `Row`, `Column` ou `Box` conforme as trilhas     |
| `Scroll`   | Rolar um elemento de conteúdo ao longo de um eixo. Coloque vários filhos dentro de um layout.                    | `ScrollView`                                       | `Box` com `verticalScroll` ou `horizontalScroll` |
| `List`     | Rolar linhas com chave, preservar a posição de leitura e saltar para uma âncora. Em Dart, escreve-se `ListView`. | `List` ou `ScrollView` com âncora e `LazyVStack`   | `LazyColumn` com itens com chave                 |
| `ListItem` | A linha de uma `List` que se arrasta para apagar e se segura para abrir um menu.                                 | `.swipeActions` e `.contextMenu`                   | `SwipeToDismissBox` e um `DropdownMenu`          |

[Posição e âncoras da lista](/pt/guide/list-position) · [Arrastar, segurar, reordenar e carregar mais](/pt/guide/list-actions) · [Conteúdo pressionável e feedback](/pt/guide/pressable) · [Tamanhos de layout, alinhamento e trilhas de grade](/pt/guide/layout-and-style)

## Texto e controles {#text-and-controls}

| Elemento     | Use para                                                                                                   | SwiftUI                                                | Compose                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| `Text`       | Exibir um texto literal ou um valor do estado.                                                             | `Text(verbatim:)`                                      | `BasicText`                                             |
| `Pressable`  | Transformar uma linha composta, ou outro conteúdo, em uma única ação acessível com feedback ao pressionar. | `Button` com um rótulo personalizado e estilo de botão | Layout clicável com papel de botão e indicação de toque |
| `Button`     | Executar um handler de clique a partir de um rótulo de texto.                                              | `Button`                                               | `Box` clicável com rótulo e semântica de botão          |
| `Input`      | Editar uma linha, mascarar uma senha, escolher um teclado, enviar e mostrar um erro inline.                | TextField ou SecureField                               | BasicTextField ou OutlinedTextField do Material         |
| `TextArea`   | Editar texto de várias linhas com controle de foco e limites de linhas opcionais.                          | `TextEditor` ou `TextField` vertical                   | `BasicTextField` de várias linhas                       |
| `DatePicker` | Selecionar um dia do calendário.                                                                           | `DatePicker` gráfico                                   | Diálogo de seleção de data do Material                  |
| `Image`      | Carregar um bitmap incluído no app, uma escolha de recurso por item ou uma URI.                            | ImageIO e `Image` do SwiftUI                           | Bitmap decodificado e `Image` do Compose                |
| `Toggle`     | Ligar um interruptor a um booleano.                                                                        | `Toggle`                                               | Um controle alternável com semântica de interruptor     |
| `Transition` | Animar as views de uma condição quando entram e saem, enquanto aparecem, deslizam ou crescem.              | `.transition` com `.animation(_:value:)`               | `AnimatedVisibility`, ou `AnimatedContent` com um else  |
| `Icon`       | Desenhar um símbolo como `add`, `edit` ou `bookmark`.                                                      | `Image(systemName:)` com SF Symbols                    | Vetor semântico desenhado em um `Canvas`                |
| `Picker`     | Selecionar uma string de um conjunto de opções rotuladas.                                                  | `Picker`                                               | Um diálogo de escolha única com botões de rádio         |
| `TimePicker` | Selecionar uma hora do dia, como `09:30`.                                                                  | `DatePicker` com horas e minutos                       | Diálogo de seleção de hora do Material                  |
| `Slider`     | Arrastar um número entre um mínimo e um máximo.                                                            | `Slider`                                               | `Slider` do Material                                    |
| `Menu`       | Abrir um menu de ações nomeadas a partir de um botão.                                                      | `Menu`                                                 | `DropdownMenu`                                          |
| `WebView`    | Mostrar uma página web.                                                                                    | `WKWebView`                                            | `WebView` do Android; o navegador no desktop            |
| `Video`      | Reproduzir um vídeo com os controles da plataforma.                                                        | `VideoPlayer` do AVKit                                 | Player do Media3; o navegador no desktop                |
| `Map`        | Mostrar um lugar em um mapa, com um pin. Em Dart, escreve-se `GeoMap`.                                     | `Map` do MapKit                                        | Google Maps; o navegador no desktop                     |

[Guarde o estado do componente entre execuções](/pt/guide/storage) · [Monte uma lista de leitura persistente com esses controles](/pt/guide/reading-list)

[Campos de texto e botões ou ações desativados](/pt/guide/inputs) · [DatePicker](/pt/guide/dates) · [Sliders, menus, web, vídeo e mapas](/pt/guide/controls) · [Imagens](/pt/guide/images) · [Nomes de ícones disponíveis](/pt/guide/screens)

## Rede e formulários {#network-and-forms}

| Elemento   | Use para                                                                                                       | SwiftUI                  | Compose                              |
| ---------- | -------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------ |
| `Request`  | Carregar ou gravar JSON tipado, tentar de novo e puxar para atualizar a partir de uma tela.                    | URLSession e refreshable | OkHttp e pull to refresh do Material |
| `Socket`   | Manter um [WebSocket](/pt/guide/sockets) aberto enquanto uma tela é mostrada, com suas mensagens como eventos. | URLSessionWebSocketTask  | OkHttp WebSocket                     |
| `Progress` | Mostrar um progresso indeterminado com um rótulo opcional.                                                     | ProgressView             | CircularProgressIndicator            |
| `Form`     | Agrupar controles editáveis em um formulário com rolagem.                                                      | Form                     | Coluna com rolagem                   |
| `Section`  | Dar um título a campos de formulário relacionados.                                                             | Section                  | Coluna com semântica de título       |

[HTTP, ciclo de vida da requisição e erros](/pt/guide/http) · [Controles de formulário e validação](/pt/guide/forms)

## Superfícies de vidro {#glass-surfaces}

| Elemento     | Use para                                                              | SwiftUI                                                                       | Compose                                                                |
| ------------ | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `Glass`      | Colocar conteúdo dentro de uma superfície com forma e tinta opcional. | Liquid Glass no iOS/macOS 26+, material nos sistemas anteriores               | Fundo translúcido recortado                                            |
| `GlassGroup` | Dispor superfícies de vidro vizinhas em conjunto.                     | `GlassEffectContainer` no iOS/macOS 26+, layout comum nos sistemas anteriores | O layout do grupo renderiza cada superfície de vidro por conta própria |

[Opções do vidro e comportamento de cada plataforma](/pt/guide/glass)

## Um contador em cada linguagem {#a-counter-in-each-language}

As três versões usam `Column`, `Text` e `Button`. Clicar em **Increment** atualiza a contagem exibida acima do botão.

::: code-group

<<< ../../../fixtures/counter/vue/Counter.vue [Vue]

<<< ../../../fixtures/counter/react/Counter.tsx [React]

<<< ../../../fixtures/counter/dart/counter.dart [Dart]

:::
