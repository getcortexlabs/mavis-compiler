# O que é o Mavis Compiler

O Mavis Compiler transforma telas escritas em Vue, React ou Dart em apps nativos: SwiftUI para iPhone, iPad e Mac, e Jetpack Compose para Android e desktop. Você escreve um componente como faria para a web. O compilador confere o código e escreve o projeto Swift ou Kotlin que o Xcode ou o Gradle compila. O app usa a interface da própria plataforma, sem motor de JavaScript nem runtime de Dart dentro dele.

```vue
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)
</script>

<template>
  <Column>
    <Text>Count: {{ count }}</Text>
    <Button @click="count++">Add one</Button>
  </Column>
</template>
```

```swift
struct Counter: View {
    @State private var count: Int = 0

    var body: some View {
        VStack(spacing: 0) {
            Text(verbatim: "Count: \(count)")
            Button {
                count += 1
            } label: {
                Text(verbatim: "Add one")
            }
        }
    }
}
```

`Column`, `Text` e `Button` são elementos que o Mavis Compiler conhece, e cada um vira a view nativa da plataforma. A página de [componentes nativos](/pt/guide/native-components) lista todos. Quando o compilador encontra algo que não consegue traduzir com fidelidade, ele para o build naquela linha e explica o motivo, em vez de chutar: veja [recusas](/pt/guide/refusals).

## Por onde começar {#where-to-start}

1. [Início rápido](/pt/guide/quick-start): crie um app e rode num simulador ou num dispositivo.
2. [Views e estado](/pt/guide/views): como um componente vira uma tela nativa.
3. [Expenses](/pt/guide/example): um app completo, escrito em Vue, React e Dart.

A maior parte dos exemplos deste guia está em Vue. [Escrevendo em React](/pt/guide/react) e [Escrevendo em Dart](/pt/guide/dart) mostram como as mesmas coisas são escritas nessas linguagens.

## Como este guia está organizado {#how-this-guide-is-organized}

| Seção                  | O que cobre                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Primeiros passos       | Criar um projeto, o editor, e escrever em React ou Dart                                        |
| Telas e views          | Componentes, layout, estilo, temas, transições e imagens                                       |
| Navegação              | Telas, barras de ferramentas, abas, busca e links que abrem o app                              |
| Controles e listas     | Todos os elementos nativos: campos, formulários, seletores, menus, e listas que deslizam       |
| Estado e lógica        | Valores computados, watchers, stores compartilhadas, composables e hooks, timers, async        |
| A linguagem            | O TypeScript e o Dart que o compilador lê: arrays, objetos, textos, números e datas            |
| Dados e rede           | HTTP, WebSockets, armazenamento e traduções                                                    |
| Dispositivo e serviços | APIs do dispositivo, fotos, notificações, login, compras, relatórios de falhas e código nativo |
| Rodar e publicar       | Rodar em dispositivos, previews, logs, fluxos de UI e publicar nas lojas                       |
| Exemplos               | Apps completos para ler e rodar                                                                |
| Referência             | O que compila hoje, recusas, diferenças entre plataformas e como o compilador funciona         |

[Status e limites](/pt/guide/status) resume, numa tabela, o que cada frontend e cada destino suportam hoje.
