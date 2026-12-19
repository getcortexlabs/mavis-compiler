# Como funciona

O frontend Vue lê `<script setup lang="ts">` e as diretivas do template. O frontend React lê TSX, hooks e props de callback. O frontend Dart resolve classes, callbacks e elementos de coleção com o analisador do Dart. Os três fazem a checagem de tipos do componente e dos seus imports, resolvem layout e estilos e produzem uma IR em JSON versionada, com estado, views, eventos, dependências e locais do código-fonte.

| Código-fonte | Status     |
| ------------ | ---------- |
| Vue          | Disponível |
| React        | Disponível |
| Dart         | Disponível |

Os dois backends nativos consomem a mesma IR. O SwiftUI atende iOS e macOS. O Compose atende Android e desktop. Cada um escreve seus arquivos na estrutura que a respectiva plataforma recomenda. [Estrutura do projeto](/pt/guide/project-layout)

## Pacotes do compilador {#compiler-packages}

| Pacote                  | Responsabilidade                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `mavis-dart`            | Analisador do Dart, construtores de view tipados e redução dos componentes         |
| `mavis-react`           | TSX do React, hooks, props de callback e elementos JSX tipados                     |
| `mavis-frontend`        | Grafo de componentes, modelos compartilhados e resolução de layout                 |
| `mavis-vue`             | SFCs do Vue, diretivas, interpolação, refs e bindings de componentes               |
| `mavis-typescript`      | Expressões e instruções tipadas, inferência numérica                               |
| `mavis-ui`              | Componentes públicos, seus atributos, regras de layout e estilo com escopo         |
| `mavis-ir`              | Dados tipados trocados entre frontend e backends                                   |
| `mavis-swiftui`         | Views, modelos e auxiliares em Swift e hosts de aplicativo da Apple                |
| `mavis-compose`         | Composables em Kotlin, modelos observáveis, controles e hosts de aplicativo Gradle |
| `mavis-compiler`        | API do compilador, CLI, seleção de código-fonte e de destino                       |
| `create-mavis-compiler` | Criador de projetos e código de exemplo                                            |

Os pacotes do compilador usam o escopo `@getcortexlabs`. O pacote de UI compartilhado depende da IR. Cada backend nativo também depende apenas da IR. Os três frontends compartilham o vocabulário de UI e geram código pelos mesmos backends nativos.
