# Relay no Android

O Relay abre uma caixa de entrada em inglês com 2.000 conversas locais, incluindo seis chats arquivados. Abra **Saturday Hike** para ver as 10.000 mensagens, os 126 separadores de dia e as 324 mensagens com foto. A última mensagem é o “See you Saturday! 🌿” da Bea. O app monta os resumos da caixa de entrada na inicialização e constrói o histórico completo de mensagens quando uma conversa abre. Cada lista nativa renderiza as linhas da área visível.

A busca alcança a caixa de entrada inteira. Não lidas, favoritas, grupos e o arquivo filtram os mesmos records. New chat abre o seletor de contatos. Enviar atualiza a prévia e move a conversa para o topo. As mensagens e os rascunhos duram o processo atual. O medidor abre **First**, **Latest** e uma medição de seis segundos dos quadros nativos do Android.

O exemplo em Vue escrito à mão usa laços contados, leituras indexadas e resto da divisão para reproduzir o gerador da comparação original. O teste de regressão dos dados confere a caixa de entrada inteira e três históricos completos com digests do original, incluindo datas ao redor de 29 de fevereiro. Todas as 12 fotos e os quatro recursos XML de splash do Android coincidem byte a byte com os arquivos de referência. [Fonte em Vue](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/relay) · [Gerador original do Relay](https://github.com/getcortexlabs/nitroui-vue/blob/33d20d8/examples/chat/src/data.ts) · [Laços contados e posições](/pt/guide/variables-and-arrays#counted-loops-and-indexed-reads)

## Execute o exemplo {#run-the-example}

A partir de um checkout do Mavis Compiler já com build, com o Android SDK e um dispositivo conectado, gere o projeto Compose. O wrapper adiciona à saída da CLI o splash de sistema Android original do Relay e o medidor de quadros nativo dele.

```sh
node examples/relay/android.mjs /tmp/relay-project
cd /tmp/relay-project/Relay
./gradlew installDebug
adb -s "$ANDROID_SERIAL" shell am start -n dev.mavis.relay/.MainActivity
```

Para as medições, faça o build da variante release e assine-a com uma chave de teste local. No mesmo diretório do Gradle, com as build tools do SDK no seu path, execute os comandos a seguir.

```sh
./gradlew assembleRelease
apksigner sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android \
  --out /tmp/relay-release.apk build/outputs/apk/release/*unsigned.apk
adb -s "$ANDROID_SERIAL" install --no-incremental -r /tmp/relay-release.apk
```

Com o app instalado, a verificação no dispositivo exercita a busca, os filtros, o seletor de contatos, os dois saltos no histórico, o medidor de quadros, o envio e os rascunhos por chat. Execute-a a partir do checkout. Ela termina em uma conversa Saturday Hike nova.

```sh
python3 examples/relay/check_android.py "$ANDROID_SERIAL"
```

A fonte em Vue também gera um app SwiftUI com a CLI padrão.

```sh
node packages/compiler/dist/cli.js build examples/relay/Relay.vue \
  --target swiftui --app Relay --out /tmp/relay-apple
```

## Reproduza a comparação {#reproduce-the-comparison}

Instale os outros três apps release e a Activity preta compartilhada de gravação do benchmark do Relay. Use um dispositivo dedicado em modo retrato, com a depuração USB ativada, e selecione o serial dele. O driver usa ADB, FFmpeg, Python, NumPy e OpenCV. A partir do checkout do Mavis Compiler, selecione o mesmo modo de compilação do ART para cada pacote e execute o driver. [Apps de referência](https://github.com/getcortexlabs/nitroui-vue/tree/main/benchmarks/relay) · [Fundo de gravação](https://github.com/getcortexlabs/nitroui-vue/tree/main/benchmarks/relay/recording-backdrop)

```sh
for pkg in dev.mavis.relay com.getcortexlabs.papo com.getcortexlabs.relaynitro com.getcortexlabs.relaynative
do
  adb -s "$ANDROID_SERIAL" shell cmd package compile -f -m speed "$pkg"
done
python3 examples/relay/benchmark.py "$ANDROID_SERIAL" /tmp/relay-measurements
```

- **Inicialização a frio** parte da Activity preta compartilhada. Depois de uma inicialização não contada por app, cada tentativa força a parada do pacote, verifica que o processo dele saiu e grava a tela do Android enquanto o inicia. As animações do sistema rodam normalmente. Os processos iniciam a frio com os caches do sistema de arquivos aquecidos. Doze rodadas alternam os quatro apps por todas as posições.
- **Caixa de entrada visível** vai do timestamp de início do processo no kernel até o primeiro quadro do compositor que contém um título “Saturday Hike” reconhecível. O relógio do kernel neste celular tem ticks de 10 ms. A verificação visual exige glifos correspondentes e pelo menos 20 níveis de contraste em dois quadros consecutivos, e então informa o tempo do primeiro. Uma segunda medição usa 80% do contraste final do título. O tempo de exibição inicial do próprio Android vem do activity manager.
- **Rolagem** começa na mensagem mais nova. Quatro tentativas por app zeram, cada uma, as estatísticas de quadros do Android e aplicam dez arrastos idênticos de 230 ms em direção às mensagens mais antigas. O driver verifica que o texto mais antigo apareceu. O p95 dos quadros é a mediana dos quatro percentis 95 de cada tentativa. As contagens de quadros com jank usam todos os quadros renderizados. O gravador e o medidor opcional dentro do app ficam desligados nesta medição.
- **Vídeo** usa a inicialização a frio gravada mais próxima da mediana de cada app. Os cronômetros dele param no primeiro título visível. A filmagem separada da rolagem usa os oito deslizes de 95 ms do vídeo original em direção às mensagens mais antigas, e depois três em direção às mais novas.

Os hashes dos APKs instalados do React Native e do NitroUI React coincidem com o vídeo comparando os três. O APK instalado do NitroUI Vue coincide com o build otimizado do benchmark posterior, que cria os resumos das conversas sob demanda. O exemplo do Mavis Compiler recria a carga antecipada do app original dos três. Use as medições da mesma sessão para fazer comparações. [Hashes dos APKs originais](https://github.com/getcortexlabs/nitroui-vue/blob/main/benchmarks/relay/android-splash-results.json) · [Build otimizado em Vue](https://github.com/getcortexlabs/nitroui-vue/blob/main/benchmarks/relay/android-cold-inbox-visual.json)

## Resultados no POCO M3 Pro 5G {#poco-m3-pro-5g-results}

Medido em 9 de dezembro de 2026, em um POCO M3 Pro 5G (modelo `M2103K19PG`). O sistema informa Android 16 (`ro.build.version.release`). O build fingerprint registrado com ele, `Redmi/camellia/camellia:13/TP1A.220624.014/V14.0.6.0.TKSMIXM`, é o do firmware original do Android 13. A tela rodava a 90 Hz. Cada app concluiu 12 inicializações a frio e quatro tentativas de rolagem. O detector de imagem original do Relay, executado nas mesmas gravações, devolveu os mesmos dois pontos visuais finais nas 48 inicializações.

Cada célula de inicialização traz a mediana das 12 inicializações, ± o desvio padrão amostral delas, e a inicialização mais rápida e a mais lenta. Os tempos estão em milissegundos.

| App            | Primeiro título visível | Título com 80% de contraste | Exibição inicial do Android |
| -------------- | ----------------------- | --------------------------- | --------------------------- |
| React Native   | 459 ± 7 (449–473)       | 560 ± 10 (545–583)          | 241 ± 8 (229–262)           |
| NitroUI React  | 371 ± 13 (353–399)      | 610 ± 15 (589–645)          | 213 ± 10 (204–240)          |
| NitroUI Vue    | 429 ± 19 (401–468)      | 429 ± 19 (401–468)          | 386 ± 18 (353–419)          |
| Mavis Compiler | 430 ± 11 (408–445)      | 585 ± 10 (564–600)          | 264 ± 10 (249–279)          |

O Mavis Compiler e o NitroUI Vue mostram o primeiro título com medianas de 430 e 429 ms, e com médias de 429 e 434 ms. As duas diferenças ficam bem dentro da dispersão de qualquer um dos apps, e o relógio de início do kernel tem ticks de 10 ms. Nesta medida, os dois empatam. O NitroUI React foi mais rápido que os dois em todas as inicializações. O React Native foi mais lento, com uma mediana 29 ms acima da do Mavis Compiler.

| App            | p95 dos quadros de rolagem, quatro tentativas | p95 mediano | Com jank / renderizados |
| -------------- | --------------------------------------------- | ----------: | ----------------------: |
| React Native   | 9, 11, 9, 11                                  |          10 |               4 / 1.739 |
| NitroUI React  | 7, 7, 7, 7                                    |           7 |               0 / 1.594 |
| NitroUI Vue    | 7, 7, 7, 7                                    |           7 |               0 / 1.595 |
| Mavis Compiler | 8, 8, 8, 11                                   |           8 |               0 / 1.561 |

No build otimizado em Vue, o primeiro título detectado também atingiu o limite de 80% de contraste. Os outros três builds aparecem com um fade, então a ordem muda quando o limite muda. A física de rolagem de cada lista afeta quantos quadros ela renderiza. [Amostras individuais, hashes dos APKs e configuração do dispositivo](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/relay/benchmarks/poco-android16.json)
