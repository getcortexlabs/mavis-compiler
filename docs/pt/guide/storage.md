---
title: 'Armazenamento'
description: 'A API stored(key, initial), os valores aceitos, a posse, a restauração e a gravação, e os locais de armazenamento nos quatro destinos nativos.'
---

# Armazenamento

Use `stored(key, initial)` para manter um valor de estado quando alguém fecha e reabre o app. Uma preferência de tema precisa de uma única string. A mesma API pode persistir um record tipado ou uma coleção pequena.

## Declaração {#declaration}

::: code-group

```ts [Vue]
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

const theme = ref(stored('theme', 'system'))
function useDarkTheme() {
  theme.value = 'dark'
}
```

```tsx [React]
import { useState } from 'react'
import { stored } from '@getcortexlabs/mavis-compiler/storage'

// Inside the root component
const [theme, setTheme] = useState(stored('theme', 'system'))
function useDarkTheme() {
  setTheme('dark')
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

// Inside the root component
String theme = stored('theme', 'system');
void useDarkTheme() {
  theme = 'dark';
}
```

:::

| Argumento | Contrato                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `key`     | Uma string literal não vazia, única no app compilado. Mantenha-a estável entre versões.                                            |
| `initial` | Um inicializador de estado normal do tipo declarado. Ele fornece o primeiro valor e o valor de reserva quando a restauração falha. |

O compilador reconhece `stored` no inicializador do estado do componente raiz e de uma [store ou um contexto](#in-a-store) em Vue e React. Cada chave tem um único dono. Passe valores às telas filhas por props e envie as edições de volta por eventos. A filha pode estar em uma aba, em uma sheet ou em um destino de navegação.

## Em uma store {#in-a-store}

Um ref de uma [store do Vue](/pt/guide/stores) ou um `useState` de um provider do React também pode ser armazenado, e toda tela que o lê vê o valor que ele tinha quando o app rodou pela última vez:

```ts [library.ts]
import { ref } from 'vue'
import { stored } from '@getcortexlabs/mavis-compiler/storage'
import type { Article } from './article'

export const articles = ref<Article[]>(stored('articles', []))
export const session = ref(stored('session', '', { secure: true }))
```

```swift
var articles: [Article] = MavisStorage.read("articles", default: [])

private init() {
    MavisStorage.track("articles") { [unowned self] in self.articles }
}
```

```kotlin
var articles: List<Article> by mutableStateOf(mvAppStore().read("articles", MvCodecs.list(Article.__mvCodec)) { listOf<Article>() })
init {
    mvAppStore().persist("articles", MvCodecs.list(Article.__mvCodec)) { articles }
}
```

Uma store vive tanto quanto o app, então ela salva cada mudança enquanto o app roda. No Android, `MainActivity` diz às stores onde o app guarda seus arquivos. Um app que embute os códigos-fonte gerados define `MvFiles.directory = filesDir` antes de uma store ser lida.

## Valores e gravações {#values-and-writes}

Strings, booleanos, números, records tipados e listas de valores aceitos podem ser armazenados. Os campos de um record podem conter outros records ou listas. O esquema precisa formar uma árvore finita. Atualizar um campo aninhado, substituir uma lista ou atribuir um novo escalar altera o valor salvo.

Quando o estado raiz é criado, o backend nativo lê a entrada e a decodifica com o esquema atual. Uma entrada ausente, ilegível ou incompatível usa `initial`. Quando o valor muda, o Mavis Compiler o codifica como JSON uma vez para essa mudança, não a cada redesenho, e o grava fora da thread principal: em uma fila em segundo plano nos destinos Apple e em uma thread própria no Compose. As gravações são feitas em ordem. Quando várias mudanças chegam antes de uma gravação começar, só a mais recente é gravada. Uma leitura encontra um valor que ainda espera para ser gravado. Cada gravação substitui o arquivo da chave de forma atômica. Um app Apple espera suas gravações pendentes ao encerrar, e o Compose salva um valor não salvo quando o composable que o possui sai. Cada chave é independente. Guarde campos juntos em um único record quando eles precisarem mudar como uma unidade.

## Redefinição e mudanças de esquema {#reset-and-schema-changes}

Atribua o valor inicial pelo mesmo ref, setter ou campo Dart para redefinir uma preferência. A API pública expõe a inicialização do estado e as edições comuns de estado. Um valor armazenado que ainda é decodificado tem prioridade sobre um padrão alterado, como um app atualizado por uma loja mantém o que as pessoas salvaram. Enquanto `--watch --run` está rodando, um valor cujo padrão o código-fonte altera recomeça do novo, para que a mudança apareça: veja [recarregamentos que mantêm o estado](/pt/guide/previews). Renomear uma chave inicia uma entrada separada. Mudar o nome ou o tipo de um campo obrigatório pode fazer registros antigos voltarem ao padrão. Use uma chave nova para um esquema deliberadamente independente.

## Locais de armazenamento {#storage-locations}

| Destino               | Local                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS e macOS (SwiftUI) | O diretório Application Support do usuário, sob o identificador do app e `Mavis`.                                                                          |
| Android               | O diretório privado `filesDir/mavis` do app.                                                                                                               |
| Compose Desktop       | Application Support no macOS, dados locais do app no Windows, ou `XDG_DATA_HOME` (padrão `~/.local/share`) no Linux, sob o identificador do app e `Mavis`. |

O nome do arquivo vem de um hash da chave. O JSON contém o valor armazenado em forma legível. Esse armazenamento serve para preferências, rascunhos e coleções pequenas do app. Guarde tokens e outras credenciais em um [estado armazenado seguro](#secrets).

## Segredos {#secrets}

`{ secure: true }` guarda um valor onde a plataforma guarda segredos, com as mesmas leituras e gravações de qualquer outro estado armazenado:

```ts
const token = ref(stored('token', '', { secure: true }))
```

| Destino         | Onde um valor seguro é guardado                                                                                                                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS e macOS     | O Keychain, como uma senha genérica do serviço `<app identifier>.mavis`, legível após o primeiro desbloqueio e nunca movida para outro dispositivo. O Keychain a mantém depois que o app é removido, então um arquivo marcador vazio distingue um valor desta instalação de um antigo. |
| Android         | Um arquivo selado com AES/GCM por uma chave de 256 bits do Android Keystore, que nunca sai do dispositivo. Um arquivo restaurado de um backup em outro dispositivo não pode ser aberto, e o estado começa de `initial`.                                                                |
| Compose Desktop | Um arquivo que só o seu usuário pode ler, já que o Compose não acessa nenhum keychain ali.                                                                                                                                                                                             |

As opções são escritas como estão, `{ secure: true }`, para que o código-fonte mostre o que é guardado onde. Atribua o valor inicial, como `token.value = ''`, para sair da conta.

Passe um `--id` estável para `mavis-compiler build --app` para manter o namespace quando o projeto for renomeado. Os projetos gerados incluem suas dependências nativas de armazenamento. Para códigos-fonte gerados usados isoladamente, o Swift usa o bundle identifier do host (ou o nome do processo), o Android usa o diretório privado do app host e o desktop JVM aceita `-Dmavis.app.id=com.example.library`. O Compose exige `kotlinx-serialization-json`. Os testes de desktop podem escolher um diretório base isolado com `-Dmavis.storage.dir=/path/to/test-data`.

[Veja o exemplo reading-list persistir livros e um filtro em Vue, React e Dart.](/pt/guide/reading-list)
