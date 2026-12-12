---
title: 'Desenvolvimento'
description: 'Os scripts, as fixtures, os casos de recusa e o exemplo que a suíte de testes mantém em dia.'
---

# Desenvolvimento

```sh
dart pub get        # Dart SDK 3.10+ on PATH
npm test            # the suite; on a Mac with Xcode it type-checks the generated Swift for iOS and macOS
npm run typecheck   # sources and tests
npm run build
npm run format
```

Cada fixture é um app em cada etapa do pipeline:

```
fixtures/counter/
  vue/Counter.vue                Vue source
  react/Counter.tsx              React source
  dart/counter.dart              Dart source
  ir.json                        what the frontend makes of it
  swiftui/Views/Counter.swift    what the backend writes
```

O frontend é testado do código-fonte até o `ir.json`, o backend do `ir.json` até o Swift, e o compilador de ponta a ponta. As recusas têm casos próprios em `packages/*/test/refusals/`: um arquivo-fonte ao lado do relatório que ele deve produzir. Depois de uma mudança intencional, `npx vitest run -u` reescreve os arquivos esperados.

Um exemplo é um app inteiro, guardado junto com o que `--app` escreve a partir dele:

```
examples/expenses/
  src/                   Vue components and shared models
  react/                 React components and their stylesheets
  dart/                  Dart components, model and stylesheets
  ios/Expenses.swiftpm   the app in SwiftUI, to read and to open in Xcode
  macos/Expenses         SwiftUI for macOS
  android/Expenses       Android Gradle application
  desktop/Expenses       Compose Desktop JVM application
```

A suíte regenera os quatro projetos e os compara. As suítes de React e Dart comparam os 16 layouts com as fixtures de Vue. O workflow do Compose faz o build do APK do Android a partir de cada frontend e exercita os três fluxos de despesas do desktop com um [teste de UI do Compose](https://www.jetbrains.com/help/kotlin-multiplatform-dev/compose-desktop-ui-testing.html). Em um Mac com Xcode, ele também faz a checagem de tipos dos fontes de cada app em conjunto, para iOS e para macOS, e confere cada manifesto com o mesmo que o Xcode usa para ler pacotes.

O guia está em [mavis-compiler.rafaelaugusto.dev](https://mavis-compiler.rafaelaugusto.dev). É um site [VitePress](https://vitepress.dev) em `docs/`, e o que o anima é o [Jolt](https://github.com/rafaelaugustos/jolt). A página inicial cita `examples/expenses` a partir dos próprios arquivos, então o build falha quando uma linha citada deixa de existir.

```sh
npm run docs:dev     # the site, served while it is written
npm run docs:build   # the site as a host would serve it, in docs/.vitepress/dist
```

Versionar também atualiza o pubspec e o lockfile do Dart e exige o Dart SDK no PATH. Os pacotes são publicados juntos, em uma única versão, e um projeto é feito com o compilador do creator que o criou. Uma versão começa levando todos os pacotes à próxima versão, com os pins entre eles e o lockfile:

```sh
node scripts/release.ts version 0.4.0
```

Quando isso estiver na `main`, publicar uma release no GitHub cuja tag seja a versão, como `v0.4.0`, executa [`.github/workflows/release.yml`](https://github.com/rafaelaugustos/mavis-compiler/blob/main/.github/workflows/release.yml). Ele confere que a tag está na `main` e que todos os pacotes estão nessa versão, executa o build, as checagens de tipos, a formatação e a suíte, e publica cada pacote depois dos pacotes de que ele depende, com provenance. O npm aceita o próprio workflow como publicador por meio da [publicação confiável](https://docs.npmjs.com/trusted-publishers), assim que cada pacote indicar `release.yml` deste repositório no npmjs.com; até lá, ele publica com o segredo `NPM_TOKEN`. Uma versão que já está no npm é ignorada, então uma publicação que parou no meio termina ao executar o workflow de novo a partir da tag. Uma versão com hífen, como `0.4.0-rc.1`, sai sob `next`.

Os pacotes são públicos, no escopo `@rafaelaugusto` do npm: o compilador é `@rafaelaugusto/mavis-compiler`, as partes de que ele é feito são `@rafaelaugusto/mavis-compiler-*`, e `@rafaelaugusto/create-mavis-compiler` é o starter que `pnpm create @rafaelaugusto/mavis-compiler` executa. A conta do token precisa poder publicar nesse escopo: o npm responde `404 Not Found` para um pacote de um escopo em que a conta não pode publicar, e para um token que ele não conhece.
