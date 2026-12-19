# Início rápido

Instale o Node.js 22 ou mais recente e o pnpm. Você escreve as telas em Vue, NativeScript-Vue, React ou Dart. O Mavis Compiler lê um arquivo de entrada e seus imports e gera um projeto nativo para cada destino que você escolher.

## Comece um app Vue novo {#start-a-new-vue-app}

A partir do diretório pai, inicie o criador de projetos:

```sh
pnpm create @getcortexlabs/mavis-compiler
```

Escolha o nome do projeto, Vue, React ou Dart, e os destinos nas perguntas. O criador imprime os comandos do seu projeto. Com Vue, sua primeira tela é `src/App.vue`.

Para criar um app Vue chamado `my-app` para iOS e Android, com essas escolhas já preenchidas:

```sh
pnpm create @getcortexlabs/mavis-compiler my-app --framework vue --platforms mobile,android --yes
cd my-app
pnpm install
pnpm ios
```

O script de iOS gera `ios/MyApp.swiftpm`, compila e abre em um simulador de iPhone. Edite **`src/App.vue`**. Use `pnpm ios` para compilar e abrir de novo, ou `pnpm android` para instalar e abrir a versão Android em um dispositivo ou emulador conectado. `pnpm build` gera projetos para todos os destinos que você selecionou. Enquanto trabalha, deixe `pnpm dev` rodando: ele escreve o projeto de novo a cada salvamento, só com os arquivos que mudaram, depois compila o app e o abre de novo no simulador ou dispositivo. Com vários destinos, `pnpm dev:ios`, `pnpm dev:android` e os outros observam um destino cada.

Para usar outro gerenciador de pacotes, passe `--package-manager npm`, `yarn` ou `bun`. Sem o pnpm, inicie o criador com `npm create @getcortexlabs/mavis-compiler@latest my-app -- --package-manager npm`. O criador também aceita `--framework react` (entrada `src/App.tsx`) e `--framework dart` (entrada `lib/app.dart`). O Dart precisa do Dart SDK 3.10 ou mais recente da série 3.x e de `dart pub get` no projeto.

## Migre um app existente para o novo escopo do npm {#npm-scope}

Use a versão `0.9.0` ou mais recente de `@getcortexlabs/mavis-compiler`. As versões anteriores `0.1.0-rc.*` nesse escopo pertencem ao Mavis UI.

1. No `package.json`, mude o escopo dos pacotes do Mavis Compiler de `@rafaelaugusto` para `@getcortexlabs`. Use a mesma versão para todos eles.
2. Atualize os imports, as referências de tipos do Vue e os comandos que usam o nome do pacote. Por exemplo, os componentes React vêm de `@getcortexlabs/mavis-compiler-react/ui`. O comando da CLI continua sendo `mavis-compiler`.
3. Rode o comando de instalação do seu gerenciador de pacotes para atualizar o lockfile. Para Dart, ajuste o caminho de `mavis_compiler` no `pubspec.yaml` para `node_modules/@getcortexlabs/mavis-compiler-dart` e rode `dart pub get`.

## Compile um app NativeScript-Vue existente {#existing-nativescript-app}

Se o `package.json` do projeto declara `nativescript-vue`, instale as dependências do app e execute os comandos na raiz dele. Use o arquivo que chama `createApp(App).start()` e ajuste o nome do app.

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target swiftui --out ios
pnpm dlx @getcortexlabs/mavis-compiler build src/app.ts --app Tasks --target compose --out android
```

Adicione `--run` para abrir o app em um simulador ou aparelho. Confira os [elementos e recursos de navegação aceitos](/pt/guide/nativescript) ou experimente o [Expenses](/pt/guide/example#nativescript).

## Adicione uma tela nativa a um projeto Vue existente {#add-a-native-screen-to-an-existing-vue-project}

No seu projeto, crie uma tela nativa em `src/Hello.vue`. Você também pode experimentar este arquivo em um diretório vazio com uma pasta `src`.

```vue
<template>
  <Screen>
    <Text>Hello, Mavis Compiler</Text>
  </Screen>
</template>
```

Para que seu editor complete e confira esses elementos, siga o [suporte de editor](/pt/guide/editor).

A partir do diretório que contém `src`, gere um app iOS com o compilador publicado:

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --out ios --run
```

`--run` compila o app com o Xcode e o abre em um simulador de iPhone. Para trabalhar no Xcode, omita-o, execute `open ios/Hello.swiftpm`, escolha um simulador e pressione **Run**. Adicione `--watch` para compilar de novo a cada salvamento: o app abre de novo [como estava](/pt/guide/previews#reloads-that-keep-state), e o terminal mostra [o que ele registra em log](/pt/guide/logs). Para compilar para Android a partir da mesma tela:

```sh
pnpm dlx @getcortexlabs/mavis-compiler build src/Hello.vue --app Hello --target compose --out android
```

Abra `android/Hello` no Android Studio, selecione um emulador ou dispositivo e pressione **Run**. O compilador roda uma vez por destino. `--app` dá um nome ao projeto e `--out` escolhe o diretório de saída. Executar `pnpm dlx @getcortexlabs/mavis-compiler` (ou `npx @getcortexlabs/mavis-compiler`) sozinho imprime o modo de uso dos comandos.

Suas outras telas Vue podem ficar no mesmo repositório. Uma tela que você envia ao Mavis Compiler usa seus elementos nativos e os recursos do Vue com suporte, incluindo `ref`, `computed`, `v-if` e `@click`. Porte os layouts HTML e o comportamento específico do navegador nas telas que você quer entregar como nativas. [Componentes nativos](/pt/guide/native-components) · [Recursos da linguagem com suporte](/pt/guide/status)

## Destinos e ferramentas {#destinations-and-tools}

| Destino     | `--platforms` do criador | Flags do compilador                   | Script inicial |
| ----------- | ------------------------ | ------------------------------------- | -------------- |
| iOS         | `mobile`                 | SwiftUI e mobile por padrão           | `pnpm ios`     |
| Android     | `android`                | `--target compose`                    | `pnpm android` |
| macOS       | `desktop`                | `--platform desktop`                  | `pnpm mac`     |
| Desktop JVM | `compose-desktop`        | `--target compose --platform desktop` | `pnpm desktop` |

Os apps da Apple exigem o Xcode em um Mac. Os projetos Compose exigem o JDK 17 e um primeiro download de dependências do Gradle. O Android também exige o Android SDK 36. [Projetos nativos gerados](/pt/guide/app)
