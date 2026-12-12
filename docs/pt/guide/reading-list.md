---
title: 'Lista de leitura'
description: 'Crie uma lista de leitura persistente com linhas nativas, um picker, uma sheet e um alerta de confirmação em Vue, React ou Dart.'
---

# Lista de leitura

A lista de leitura abre com _Dune_. Escolha **Add** para digitar outro título em uma sheet. Marque um livro como lido, escolha **Unread**, e então feche e abra o app de novo. Tanto os livros quanto o filtro são restaurados. **Remove** abre um alerta de confirmação para o título selecionado.

## Guarde um valor {#store-a-value}

O componente raiz é dono de dois valores guardados. A chave `books` guarda uma lista de records tipados e a chave `filter` guarda uma string. Editar um livro atualiza o record dele, e mudar o picker atualiza o filtro. [API de armazenamento e comportamento de cada plataforma](/pt/guide/storage)

## Monte a lista {#lay-out-the-list}

Dê à `List` uma repetição com chave. Cada linha pode ser um layout ou um componente definido pelo app. Use uma string ou um número único e estável do item, como o ID dele. O exemplo usa o título porque rejeita títulos vazios e duplicados e mantém o título fixo. Uma `List` controla a própria rolagem vertical. Coloque-a diretamente na tela, em uma linha `1fr` de um grid, ou dê a ela uma altura explícita. Em Dart, `ListView` é a view e `List<Book>` é o tipo da coleção.

## Selecione e apresente {#select-and-present}

- `Picker` recebe um `label` de texto, uma lista `options` de strings distintas e uma seleção ligada. Inicialize a seleção com uma das opções disponíveis.
- Declare `Alert` junto ao conteúdo da tela. Ele aceita um título, uma mensagem e rótulos de botões. Cancelar e o fechamento pela plataforma o fecham. Confirmar também chama o handler informado.
- Uma `Sheet` no mesmo nível apresenta uma `Screen` ou um componente importado que tenha `Screen` como raiz. A tela pode ter a própria barra de ferramentas, campos e botões. Fechar a sheet atualiza o binding booleano dela. Mantenha os dados do rascunho em um estado separado e confirme-os no handler de Save.

O SwiftUI gera `List`, `Picker`, `.alert` e `.sheet`. O Compose gera um `LazyColumn` com chave, um diálogo de seleção com opções de rádio e um `AlertDialog` do Material. A sheet usa `ModalBottomSheet` no Android e um `Dialog` modal no desktop.

O comando comum `mavis-compiler build` reconhece esses recursos nas três linguagens. Com `--app`, ele inclui as dependências do Gradle necessárias. Passe um `--id` estável para manter o namespace do armazenamento quando você renomear um projeto. Ao integrar fontes avulsos, o Swift usa o bundle identifier do host, o Android usa o diretório de arquivos privado dele, e o desktop JVM aceita `-Dmavis.app.id=com.example.library`. Ao adicionar você mesmo arquivos Kotlin gerados a um projeto existente, inclua `kotlinx-serialization-json` para o armazenamento e a biblioteca Compose Material correspondente para as apresentações (Material 3 no Android, `compose.material` no desktop). [Bibliotecas de cada arquivo gerado](/pt/guide/project-layout#compose)

## Exemplo completo {#complete-example}

::: code-group

<<< ../../../examples/reading-list/vue/ReadingList.vue [Vue]

<<< ../../../examples/reading-list/react/ReadingList.tsx [React]

<<< ../../../examples/reading-list/dart/reading_list.dart [Dart]

:::
