# Jetpack Compose e Compose Desktop

O Mavis Compiler gera composables Kotlin com o Compose Foundation. O Android hospeda a tela em uma `ComponentActivity`. O Compose Desktop hospeda os mesmos composables em uma `Window` da JVM. Os dois projetos incluem o Gradle Wrapper, o plugin do compilador Kotlin Compose e versões de dependências explícitas.

```sh
# From examples/expenses after building the Mavis Compiler workspace
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --target compose --app Expenses --out android
node ../../packages/compiler/dist/cli.js build src/Expenses.vue --target compose --platform desktop --app Expenses --out desktop
```

| Projeto | Pré-requisitos                                       | Comando, a partir do diretório do projeto             |
| ------- | ---------------------------------------------------- | ----------------------------------------------------- |
| Android | JDK 17, Android SDK 36, API mínima do dispositivo 23 | `./gradlew assembleDebug` ou `./gradlew installDebug` |
| Desktop | JDK 17 e uma sessão de desktop para abrir a janela   | `./gradlew build` ou `./gradlew run`                  |

Use `react/Expenses.tsx` para React ou `dart/expenses.dart` para Dart. Antes, resolva as dependências do Dart com `dart pub get` na raiz do repositório.

Use `gradlew.bat` no Windows. O wrapper baixa o Gradle 8.14.3 e confere o checksum da distribuição. O Gradle resolve plugins e dependências no primeiro build. O Android coloca o APK de debug em `build/outputs/apk/debug/`. `./gradlew assembleRelease` reduz o app com R8 e inclui um baseline profile. Assine o APK de release antes de instalá-lo.

Cada componente vira um composable e uma classe privada que guarda o estado, mantida pelo composable com `remember`. Os valores `ref` são estado observável nessa classe, e um valor computado é um `derivedStateOf` que só é recalculado quando o que ele lê muda. Um `useMemo` do React mantém seu valor até que uma das dependências listadas mude. Os campos de um modelo são observáveis, os componentes filhos recebem parâmetros e callbacks de evento, e as listas com chave preservam a identidade das suas linhas. Acrescentar a um array compartilha os elementos que já estão lá, por meio de uma lista persistente, em vez de copiá-los. O estado dura enquanto a composição existir. Quando a activity é recriada ou o processo morre, começa uma composição nova.

`Column`, `Row`, `Box`, containers de rolagem, texto editável e ações usam primitivas do Compose. A barra de ferramentas usa controles do Foundation com ações de clique acessíveis. Os ícones nomeados usam contornos vetoriais embutidos. O vidro usa uma superfície translúcida arredondada no Compose. O Liquid Glass da Apple e seu efeito de agrupamento são específicos do backend SwiftUI.

Omita `--app` para gerar fontes Kotlin para um projeto Compose existente. Eles são escritos nos pacotes `ui`, `model`, `designsystem`, `data` e `util`, sob `mavis.generated`. Copie todos eles e adicione as bibliotecas que eles importam. [Estrutura do projeto](/pt/guide/project-layout) · [Expenses](/pt/guide/example)
