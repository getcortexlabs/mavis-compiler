---
title: 'Estrutura do projeto'
description: 'Onde o Mavis Compiler escreve cada arquivo gerado: as pastas da Apple para um pacote de app SwiftUI e as camadas da arquitetura de apps do Google para o Compose.'
---

# Estrutura do projeto

O Mavis Compiler escreve o código gerado nas pastas habituais de cada plataforma. Um projeto SwiftUI segue a estrutura da Apple para um pacote de app. Um projeto Compose segue as camadas do guia de arquitetura de apps do Google. O Xcode e o Android Studio mostram os grupos que essas pessoas esperam, e arquivos escritos à mão podem ficar ao lado dos gerados.

Os exemplos abaixo vêm de `--app Expenses`. O [exemplo Expenses](/pt/guide/example) está versionado com os quatro projetos.

## SwiftUI {#swiftui}

```
Expenses.swiftpm/              iOS; on macOS the folder is Expenses/
  Package.swift
  Sources/
    App/ExpensesApp.swift      the @main App, which opens the first component
    Views/Expenses.swift       one View per component
    Views/ExpenseRow.swift
    Models/Expense.swift       @Observable model classes and route types
    Models/ExpenseRoute.swift
    Support/MvComputed.swift   Mavis Compiler’s runtime helpers (Mv…) and MavisStorage.swift
    Resources/                 bundled images
```

Esses são os grupos dos apps de exemplo de SwiftUI da Apple: a entrada do app, suas views, seus modelos e o que dá suporte a eles. `Sources/` é um único target Swift. As pastas só agrupam arquivos, então toda view e todo modelo podem usar todos os outros sem um import. `Support/` guarda apenas os helpers que o app usa, como `MvComputed` para [valores computados em cache](/pt/guide/reactivity#cached-computed-values), `MvPicture` para [imagens](/pt/guide/images) ou `MavisStorage` para [valores armazenados](/pt/guide/storage).

Sem `--app`, o Mavis Compiler escreve `Views/`, `Models/`, `Support/` e `Resources/` diretamente em `--out`. Adicione-os a um target existente.

## Compose {#compose}

O código Kotlin fica em um único pacote base, tirado do identificador do app. `--app Expenses` dá `com.example.expenses`, e `--id` escolhe outro. Uma parte do identificador que o Kotlin não aceita como nome é ajustada: os outros caracteres viram `_`, um dígito no início ganha um `_` antes dele e uma palavra-chave ganha um `_` depois dela.

```
Expenses/
  build.gradle.kts, settings.gradle.kts, gradlew, gradlew.bat, gradle/wrapper/
  gradle.properties                            Android
  src/main/AndroidManifest.xml                 Android
  src/main/baseline-prof.txt                   Android: baseline profile for the app’s package
  src/main/kotlin/com/example/expenses/
    MainActivity.kt                            Android entry
    Main.kt                                    desktop entry
    ui/Expenses.kt                             a composable and its private ExpensesState holder
    ui/ExpenseRow.kt
    model/Expense.kt                           model classes
    designsystem/Controls.kt                   and Navigation, Tabs, Fields, Picture, ImageDecoder,
                                               Presentations, Interaction, AnchoredList, Forms
    data/Json.kt                               and Http.kt, Storage.kt, StoragePlatform.kt
    util/Numbers.kt                            and Collections.kt, Lists.kt
```

Os pacotes são as camadas do guia de arquitetura de apps do Google: uma camada de UI com composables e os state holders por trás deles, uma camada de dados, o modelo e um design system que as telas compartilham.

| Pacote         | O que guarda                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui`           | A camada de UI. Cada componente é um composable e uma classe state holder privada, como `ExpensesState`, que guarda seu estado, valores computados, funções e watchers. O composable a mantém com `remember`. |
| `model`        | As classes de modelo, com campos observáveis.                                                                                                                                                                 |
| `designsystem` | Os controles com que os composables são desenhados: navegação, abas, campos, imagens, sheets e alertas, conteúdo clicável, listas ancoradas e formulários.                                                    |
| `data`         | A camada de dados: codecs de JSON, HTTP e armazenamento.                                                                                                                                                      |
| `util`         | Helpers que dão as respostas do JavaScript para números, texto e arrays.                                                                                                                                      |

Sem `--app`, o pacote base é `mavis.generated`, e o Mavis Compiler escreve `ui/`, `model/`, `designsystem/`, `data/` e `util/` diretamente em `--out`, apenas com os arquivos que os componentes usam. Copie-os para um source set em `mavis/generated/` e adicione as bibliotecas que os arquivos copiados importam:

| Arquivo                                          | Biblioteca                                            |
| ------------------------------------------------ | ----------------------------------------------------- |
| `util/Lists.kt`                                  | `org.jetbrains.kotlinx:kotlinx-collections-immutable` |
| `data/Json.kt`                                   | `org.jetbrains.kotlinx:kotlinx-serialization-json`    |
| `data/Http.kt`                                   | `com.squareup.okhttp3:okhttp` e Compose Material 3    |
| `designsystem/Fields.kt`, `Tabs.kt` e `Forms.kt` | Compose Material 3                                    |
| `designsystem/Presentations.kt`                  | Material 3 no Android, `compose.material` no desktop  |

### Android {#android}

O `namespace` do Android é o pacote base, e o application ID é o identificador do app. A activity de lançamento é `.MainActivity`, então um shell inicia o app com:

```sh
adb shell am start -n com.example.expenses/.MainActivity
```

Os builds de release executam o R8 com redução de código e de recursos (`isMinifyEnabled`, `isShrinkResources` e `proguard-android-optimize.txt`). Eles também incluem `baseline-prof.txt`, um baseline profile que nomeia cada classe e método do pacote do app, para que o Android possa compilá-los antecipadamente quando o app é instalado.

## Gerando de novo {#regenerating}

A CLI escreve apenas os arquivos que mudaram e remove os que o último build gerou e este não gera. Um projeto que a 0.2 gerou em uma única pasta plana é migrado no primeiro build: o antigo `Sources/Expenses.swift` declararia o mesmo tipo que o novo `Sources/Views/Expenses.swift`, então a CLI remove os arquivos planos que a 0.2 gerou e mantém qualquer outro arquivo. [Fazendo o build de novo](/pt/guide/app#building-again)
