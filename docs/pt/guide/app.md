# Um app que roda

`--app <Name>` cria um projeto nativo em torno do primeiro componente da linha de comando. A raiz dele não pode ter props obrigatórias. Componentes importados e modelos compartilhados ganham seus próprios arquivos gerados.

| Target             | Plataforma        | Projeto                                                                                           |
| ------------------ | ----------------- | ------------------------------------------------------------------------------------------------- |
| `swiftui` (padrão) | `mobile` (padrão) | `<Name>.swiftpm`, aberto no Xcode, ou um projeto Xcode para [entitlements](/pt/guide/release#ios) |
| `swiftui`          | `desktop`         | Pacote Swift com um executável para macOS                                                         |
| `compose`          | `mobile`          | Projeto Gradle para Android, com manifest e activity de lançamento                                |
| `compose`          | `desktop`         | Projeto Gradle JVM para desktop, com uma janela de aplicativo                                     |

A versão, o build, o ícone, a splash, o time da Apple e os entitlements vêm do [`mavis.json`](/pt/guide/release#mavis-json). Passe `--id com.example.expenses` para dar ao app um namespace de armazenamento estável. No mobile, isso também define o bundle identifier da Apple ou o identificador de aplicativo do Android, e no Compose é o pacote Kotlin do código gerado. O padrão é derivado do nome do aplicativo, sob `com.example`. O código-fonte de cada projeto é a entrada Vue, React ou Dart e os arquivos que ela importa.

Os arquivos seguem a estrutura própria de cada plataforma: `App/`, `Views/`, `Models/` e `Support/` em um pacote Swift, e os pacotes `ui`, `model`, `designsystem`, `data` e `util` em um projeto Compose. Os builds de release do Android são reduzidos com R8 e incluem um baseline profile. [Estrutura do projeto](/pt/guide/project-layout)

## Gerando de novo {#building-again}

Um build escreve apenas os arquivos cujo conteúdo mudou, então o Xcode e o Gradle recompilam só o que uma edição tocou. O comando imprime cada arquivo que criou, alterou ou removeu, e depois uma linha de resumo.

Cada build registra os arquivos que escreveu em `<out>/.mavis/`, um registro para cada app, target e plataforma. Os códigos-fonte gerados sem `--app` são registrados pelos seus arquivos de entrada. O próximo build remove os arquivos registrados que ele não gera mais, como a view de um componente apagado, e os diretórios que isso deixa vazios. Dois apps gerados no mesmo `--out` mantêm registros separados.

O primeiro build não tem registro. Ele remove apenas os arquivos que a versão 0.2 gerava em sua única pasta plana, reconhecidos pela primeira linha ou pelo nome de um helper.

O Mavis Compiler nunca remove um arquivo que não escreveu. Seus próprios arquivos, o `local.properties` e as pastas de build do Xcode e do Gradle ficam como estão. Um build com erros não escreve nem remove nada.

Adicione `--watch` para manter o comando rodando. Ele gera de novo sempre que um arquivo-fonte sob o diretório atual muda, e imprime uma linha de status para cada build. Depois de um erro, ele continua observando. Pressione Ctrl+C para parar.

## Rodando em um simulador ou dispositivo {#running-on-a-simulator-or-a-device}

Adicione `--run` para compilar o app com o Xcode ou o Gradle, instalá-lo e abri-lo, sem precisar de nenhuma IDE aberta:

```sh
mavis-compiler build src/App.vue --app Shop --out ios --watch --run
mavis-compiler build src/App.vue --app Shop --out android --target compose --watch --run
```

Com `--watch`, cada salvamento que muda os arquivos gerados compila o app de novo e o abre de novo onde ele roda. Um salvamento que não muda nada do que foi gerado não faz isso, e um build nativo que falhou é tentado de novo no próximo salvamento. O Xcode e o Gradle dizem o que falhou, e o comando continua observando.

| Target    | Onde abre                                                                                          | Precisa de                              |
| --------- | -------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `swiftui` | O simulador de iOS que já está aberto, ou então o primeiro iPhone do iOS mais novo, que é iniciado | Um Mac com Xcode                        |
| `compose` | O dispositivo ou emulador Android já conectado, ou então o primeiro emulador, que é iniciado       | O Android SDK, e o JDK 17 para o Gradle |

`--device` escolhe onde rodar, por um nome, parte dele ou um identificador: um simulador, como em `--device "17 pro"`; um iPhone ou iPad conectado ao Mac, que roda o app assinado pelo `ios.team` do `mavis.json`; ou um dispositivo Android, pelo serial ou modelo, ou um emulador, que é iniciado se ainda não estiver rodando. Quando parte de um nome pode corresponder a vários, o build diz quais. `mavis-compiler devices` lista o que `--device` pode nomear, e um projeto novo o executa como `pnpm devices`; `pnpm dev --device "17 pro"` passa o argumento ao script de dev.

Em um iPhone, o que o app registra em log aparece no app Console do Mac, e os flows só rodam em um simulador. O Android SDK é encontrado por `ANDROID_HOME`, ou no lugar onde o Android Studio o instala. O Xcode guarda o que compila em `<out>/.build/xcode`, e o Gradle na pasta `build` do projeto.

`--run` abre apps gerados com `--platform mobile`. Um app desktop roda com `swift run` ou `./gradlew run`.

`--flow` executa um [flow de UI](/pt/guide/flows) no app que `--run` abriu, uma vez para cada arquivo informado, e falha quando um passo não passa.
