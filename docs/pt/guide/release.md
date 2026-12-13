# Publicando nas lojas

Um app vai para o TestFlight e para os testes internos do Google Play a partir do mesmo projeto. O `mavis.json`, na raiz do projeto, diz o que as lojas mostram dele, e `--release` gera o que cada loja aceita.

## mavis.json {#mavis-json}

```json [mavis.json]
{
  "identifier": "com.acme.shop",
  "version": "1.2.0",
  "build": 7,
  "icon": "assets/icon.png",
  "splash": { "image": "assets/logo.png", "background": "#0B1F33" },
  "links": { "scheme": "shop", "domains": ["shop.example.com"] },
  "push": { "firebase": "google-services.json" },
  "ios": {
    "team": "ABCDE12345",
    "entitlements": {
      "com.apple.developer.applesignin": ["Default"]
    }
  }
}
```

| Configuração       | O que é                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `identifier`       | O bundle identifier no iOS e o application ID no Android, quando `--id` não informa um                                       |
| `version`          | O que as lojas mostram, de um a três números: `CFBundleShortVersionString` e `versionName`                                   |
| `build`            | Um número inteiro que cresce a cada envio: `CFBundleVersion` e `versionCode`                                                 |
| `icon`             | Um PNG de 1024 por 1024 pixels sem transparência, como a App Store exige                                                     |
| `splash`           | Uma `image`, um PNG de qualquer tamanho, mostrada no centro, e um `background` no formato `#RRGGBB`                          |
| `links`            | Os [links que abrem o app](/pt/guide/links): o `scheme` dele e os `domains` cujos links https ele abre                       |
| `push.firebase`    | O `google-services.json` do projeto Firebase com o qual o Android registra [notificações push](/pt/guide/push)               |
| `theme`            | Um arquivo CSS cujas [propriedades personalizadas](/pt/guide/themes) todas as folhas de estilo do app leem                   |
| `translations`     | A pasta do [arquivo JSON de cada idioma](/pt/guide/translations), ou `{ "folder", "fallback" }`                              |
| `sentry`           | O `dsn` de um [projeto Sentry](/pt/guide/sentry) para onde vão os crashes e o `reportError`, e o `environment` dele          |
| `ios.team`         | As dez letras e dígitos do time de desenvolvedor da Apple que assina o app                                                   |
| `ios.entitlements` | Mais entitlements do app, como o Sign in with Apple, escritos como em um arquivo `.entitlements`                             |
| `ios.storekit`     | A configuração do StoreKit da qual [os fluxos de compra em um simulador](/pt/guide/purchases#testing-on-a-simulator) compram |

Toda configuração pode ser omitida. Um build lê o `mavis.json` de novo a cada vez, e `--watch` refaz o build quando ele muda. Um erro é indicado no lugar em que a configuração está escrita:

```
mavis.json:4:3: error: The icon is a PNG of 1024 by 1024 pixels, and assets/icon.png is 512 by 512 [invalid-config]
```

## iOS {#ios}

O app é um pacote Swift, `ios/Shop.swiftpm`, com versão, build, time e ícone no `Package.swift`, e a tela de abertura em um asset catalog. Um pacote Swift não consegue assinar entitlements, então um app com `ios.entitlements` é um projeto Xcode, `ios/Shop/Shop.xcodeproj`, com os mesmos arquivos em `ios/Shop/Sources`. O Xcode mantém essa pasta sincronizada com o disco, então um build que adiciona ou remove uma view não altera o projeto. `--run` e `--release` geram qualquer um dos dois.

```sh
mavis-compiler build src/App.vue --app Shop --out ios --release
```

`--release` arquiva o app e assina um `.ipa` para o App Store Connect em `ios/release/`. Ele assina automaticamente com o time: o Xcode precisa de uma conta desse time, em Settings, Accounts. Em uma máquina sem ela, como na CI, informe uma chave de API do App Store Connect por `MAVIS_ASC_KEY_PATH`, `MAVIS_ASC_KEY_ID` e `MAVIS_ASC_ISSUER_ID`. Envie o `.ipa` com o Transporter ou com `xcrun altool --upload-app`, e ele chega ao TestFlight quando o App Store Connect o processar.

## Android {#android}

O projeto Gradle tem a versão e o build em `build.gradle.kts`. O ícone é adaptativo: a imagem preenche o que todo launcher mostra, sobre branco. A partir do Android 12, o app inicia com a cor da tela de abertura, com a imagem dela no centro, e a tela de abertura sai no primeiro quadro do app, sem o esmaecimento que o sistema acrescenta.

```sh
MAVIS_UPLOAD_KEYSTORE=~/keys/upload.jks \
MAVIS_UPLOAD_STORE_PASSWORD=… \
MAVIS_UPLOAD_KEY_ALIAS=upload \
mavis-compiler build src/App.vue --app Shop --out android --target compose --release
```

`--release` gera `android/Shop/build/outputs/bundle/release/Shop-release.aab`, assinado com a chave de upload do Google Play. A chave é lida de `MAVIS_UPLOAD_KEYSTORE`, `MAVIS_UPLOAD_STORE_PASSWORD`, `MAVIS_UPLOAD_KEY_ALIAS` e `MAVIS_UPLOAD_KEY_PASSWORD`, ou de `mavis.upload.keystore` e das demais em `~/.gradle/gradle.properties`, então nenhuma senha fica escrita no projeto. A senha da chave é a senha do keystore quando não é informada. Sem uma chave, o bundle não é assinado, e o Google Play o recusa. Envie-o para os testes internos no Play Console.

Crie uma chave de upload uma única vez com `keytool -genkeypair -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000` e mantenha-a fora do repositório.
