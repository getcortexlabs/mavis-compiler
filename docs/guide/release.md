# Releasing to the stores

An app goes to TestFlight and to the internal testing of Google Play from the same project. `mavis.json`, at the root of the project, says what the stores show of it, and `--release` builds what each store takes.

## mavis.json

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

| Setting            | What it is                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `identifier`       | The bundle identifier on iOS and the application ID on Android, when `--id` does not give one                    |
| `version`          | What the stores show, one to three numbers: `CFBundleShortVersionString` and `versionName`                       |
| `build`            | A whole number that grows with each upload: `CFBundleVersion` and `versionCode`                                  |
| `icon`             | A PNG of 1024 by 1024 pixels with no transparency, as the App Store asks                                         |
| `splash`           | An `image`, a PNG of any size, shown in the middle, and a `background` as `#RRGGBB`                              |
| `links`            | The [links that open the app](/guide/links): its own `scheme`, and the `domains` whose https links it opens      |
| `push.firebase`    | The `google-services.json` of the Firebase project that Android registers [push notifications](/guide/push) with |
| `theme`            | A CSS file whose [custom properties](/guide/themes) every stylesheet of the app reads                            |
| `translations`     | The folder of the [JSON file of each language](/guide/translations), or `{ "folder", "fallback" }`               |
| `sentry`           | The `dsn` of a [Sentry project](/guide/sentry) that crashes and `reportError` go to, and its `environment`       |
| `ios.team`         | The ten letters and digits of the Apple developer team that signs the app                                        |
| `ios.entitlements` | More entitlements of the app, such as Sign in with Apple, written as in a `.entitlements` file                   |
| `ios.storekit`     | The StoreKit configuration that [flows on a simulator buy from](/guide/purchases#testing-on-a-simulator)         |

Every setting can be left out. A build reads `mavis.json` again each time, and `--watch` builds again when it changes. A mistake is said where its setting is written:

```
mavis.json:4:3: error: The icon is a PNG of 1024 by 1024 pixels, and assets/icon.png is 512 by 512 [invalid-config]
```

## iOS

The app is a Swift package, `ios/Shop.swiftpm`, with its version, build, team and icon in `Package.swift`, and its launch screen in an asset catalog. A Swift package cannot sign entitlements, so an app with `ios.entitlements` is an Xcode project, `ios/Shop/Shop.xcodeproj`, with the same files in `ios/Shop/Sources`. Xcode keeps that folder in step with the disk, so a build that adds or removes a view does not change the project. `--run` and `--release` build either one.

```sh
mavis-compiler build src/App.vue --app Shop --out ios --release
```

`--release` archives the app and signs an `.ipa` for App Store Connect in `ios/release/`. It signs automatically with the team: Xcode needs an account of that team, under Settings, Accounts. On a machine without one, as in CI, give an App Store Connect API key through `MAVIS_ASC_KEY_PATH`, `MAVIS_ASC_KEY_ID` and `MAVIS_ASC_ISSUER_ID`. Upload the `.ipa` with Transporter or `xcrun altool --upload-app`, and it reaches TestFlight once App Store Connect has processed it.

## Android

The Gradle project has the version and build in `build.gradle.kts`. The icon is adaptive: the image fills what every launcher shows, on white. From Android 12 the app starts on the color of the splash, with its image in the middle, and the splash goes away at the app's first frame, without the fade the system adds.

```sh
MAVIS_UPLOAD_KEYSTORE=~/keys/upload.jks \
MAVIS_UPLOAD_STORE_PASSWORD=… \
MAVIS_UPLOAD_KEY_ALIAS=upload \
mavis-compiler build src/App.vue --app Shop --out android --target compose --release
```

`--release` builds `android/Shop/build/outputs/bundle/release/Shop-release.aab`, signed with the upload key of Google Play. The key is read from `MAVIS_UPLOAD_KEYSTORE`, `MAVIS_UPLOAD_STORE_PASSWORD`, `MAVIS_UPLOAD_KEY_ALIAS` and `MAVIS_UPLOAD_KEY_PASSWORD`, or from `mavis.upload.keystore` and the others in `~/.gradle/gradle.properties`, so no password is written in the project. The key password is the store password when it is not given. Without a key the bundle is not signed, and Google Play refuses it. Upload it to internal testing in the Play Console.

Create an upload key once with `keytool -genkeypair -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`, and keep it out of the repository.
