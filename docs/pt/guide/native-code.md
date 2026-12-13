---
title: 'Código nativo'
description: 'Views e funções escritas à mão em Swift e Kotlin, declaradas uma vez e chamadas diretamente de componentes Vue, React e Dart.'
---

# Código nativo

Algumas coisas são melhores quando escritas para cada plataforma: um mapa, a câmera, o haptic, um SDK de terceiros. Declare essa view ou função uma vez, em TypeScript ou em Dart, escreva-a em Swift e em Kotlin ao lado da declaração e use-a nos seus componentes como qualquer outra coisa. O código gerado a chama diretamente. Não há ponte, e nada roda em JavaScript.

## Declarando {#declaring}

Um arquivo de declaração exporta o que `nativeView` e `nativeFunction` criam, cada um tipado pelas suas props ou pela sua assinatura:

```ts [src/native/maps.ts]
import { nativeFunction, nativeView } from '@rafaelaugusto/mavis-compiler/native'

export const MapView = nativeView<{
  latitude: number
  longitude: number
  zoom?: number
  onPinTap?: (id: string) => void
}>()

export const vibrate = nativeFunction<(strength: number) => void>()
export const greeting = nativeFunction<(name: string) => string>()
```

Uma prop cujo nome começa com `on`, como `onPinTap`, é um callback de evento. A view o chama, e o componente que mostra a view o escuta como um evento. Uma prop marcada com `?` pode ser omitida, e o código nativo tem seu próprio valor padrão para ela.

Em Dart, uma view nativa é uma classe que estende `NativeView`, e uma função nativa é uma função `external`. Um campo que pode ser nulo pode ser omitido:

```dart [lib/native/maps.dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class MapView extends NativeView {
  final double latitude;
  final double longitude;
  final double? zoom;
  final void Function(String id)? onPinTap;
  const MapView({
    required this.latitude,
    required this.longitude,
    this.zoom,
    this.onPinTap,
  });
}

external void vibrate(double strength);
external String greeting(String name);
```

## Usando {#using}

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { MapView, greeting, vibrate } from './native/maps'

const place = ref('')
function tapped(id: string) {
  place.value = id
  vibrate(1)
}
</script>

<template>
  <Column>
    <Text>{{ greeting(place) }}</Text>
    <MapView :latitude="-23.5" :longitude="-46.6" @pin-tap="tapped" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Column, Text } from '@rafaelaugusto/mavis-compiler-react/ui'
import { MapView, greeting, vibrate } from './native/maps'

export default function Places() {
  const [place, setPlace] = useState('')
  function tapped(id: string) {
    setPlace(id)
    vibrate(1)
  }
  return (
    <Column>
      <Text>{greeting(place)}</Text>
      <MapView latitude={-23.5} longitude={-46.6} onPinTap={tapped} />
    </Column>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';
import 'native/maps.dart';

class Places extends Component {
  String place = '';

  void tapped(String id) {
    place = id;
    vibrate(1);
  }

  @override
  View build() => Column(
    children: [
      Text(greeting(place)),
      MapView(latitude: -23.5, longitude: -46.6, onPinTap: tapped),
    ],
  );
}
```

:::

O TypeScript checa o que é passado contra a declaração, tanto em um template quanto em TSX. Uma string em `latitude`, ou um handler que recebe um número de `onPinTap`, é um erro na linha em que aparece. Uma prop obrigatória omitida também é.

## Escrevendo em Swift {#writing-it-in-swift}

`src/native/maps.swift`, ao lado da declaração, implementa todas as funções nativas que o arquivo de declaração declara:

```swift [src/native/maps.swift]
import MapKit
import SwiftUI

struct MapView: View {
    let latitude: Double
    let longitude: Double
    var zoom: Double = 12
    var onPinTap: ((String) -> Void)? = nil

    var body: some View {
        Map(initialPosition: .region(MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: latitude, longitude: longitude),
            span: MKCoordinateSpan(latitudeDelta: 1 / zoom, longitudeDelta: 1 / zoom)
        )))
        .onTapGesture { onPinTap?("center") }
    }
}

func vibrate(strength: Double) {
    #if os(iOS)
    UIImpactFeedbackGenerator(style: .medium).impactOccurred(intensity: strength)
    #endif
}

func greeting(name: String) -> String {
    name.isEmpty ? "Tap the map" : "You tapped \(name)"
}
```

Uma view nativa é uma struct `View`, que o código gerado cria com o inicializador memberwise dela: declare as propriedades na ordem em que o tipo TypeScript as escreve. Um callback é um closure opcional, `nil` por padrão. Uma função nativa é uma função do módulo, com os parâmetros rotulados como a declaração os nomeia. A view gerada as chama como estão:

```swift
MapView(
    latitude: -23.5,
    longitude: -46.6,
    onPinTap: { id in
        tapped(id)
    }
)
```

O mesmo arquivo atende iOS e macOS. Use `#if os(iOS)` onde eles diferem.

## Escrevendo em Kotlin {#writing-it-in-kotlin}

`src/native/maps.kt` atende Android e desktop. Um `maps.android.kt` ou um `maps.desktop.kt` tem prioridade sobre ele naquela plataforma.

```kotlin [src/native/maps.kt]
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun MapView(
    latitude: Double,
    longitude: Double,
    zoom: Double? = null,
    onPinTap: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Box(modifier.fillMaxWidth().height(240.dp).clickable { onPinTap?.invoke("center") }) {
        BasicText("$latitude, $longitude at zoom ${zoom ?: 12.0}")
    }
}

fun vibrate(strength: Double) {}

fun greeting(name: String): String = if (name.isEmpty()) "Tap the map" else "You tapped $name"
```

Uma view nativa é um composable que recebe `modifier: Modifier = Modifier`, como os composables costumam fazer: o código gerado passa a ele o modifier do lugar onde ela é mostrada. Os argumentos são nomeados, então a ordem não importa. O arquivo vai para o pacote `platform` do app, que enxerga os modelos do app. Uma linha `package` própria é substituída.

## Funções nativas que terminam depois {#natives-that-finish-later}

Uma função nativa que devolve uma `Promise` termina depois, como acontece com um scan ou uma requisição a um SDK de terceiros. Use `await` nela em uma função assíncrona do componente:

```ts [src/native/scanner.ts]
export const scanBarcode = nativeFunction<() => Promise<string>>()
```

Em Dart, é uma função `external` que devolve um `Future`, esperada em um método `async` que devolve um `Future<void>`:

```dart
external Future<String> scanBarcode();

Future<void> scan() async {
  code = await scanBarcode();
}
```

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { scanBarcode } from './native/scanner'

const code = ref('')
const busy = ref(false)
async function scan() {
  busy.value = true
  code.value = await scanBarcode()
  busy.value = false
}
</script>
```

```tsx [React]
async function scan() {
  setBusy(true)
  setCode(await scanBarcode())
  setBusy(false)
}
```

:::

O Swift a escreve como uma função `async` e o Kotlin como uma função `suspend`. A função assíncrona do componente roda em uma task, na thread principal, a partir de onde foi chamada, e quem a chamou segue em frente na hora:

::: code-group

```swift [Swift]
func scanBarcode() async -> String { … }

private func scan() {
    Task {
        busy = true
        code = await scanBarcode()
        busy = false
    }
}
```

```kotlin [Kotlin]
suspend fun scanBarcode(): String { … }

fun scan() {
    __mvScope.launch mvAsync@{
        this@ScanState.busy = true
        this@ScanState.code = scanBarcode()
        this@ScanState.busy = false
    }
}
```

:::

A corrotina roda no escopo do composable, então ela para quando o composable sai da tela. Uma função nativa que termina depois é esperada em uma função assíncrona, e uma chamada sem `await` é recusada. Uma função assíncrona também pode devolver um resultado e falhar: veja [funções assíncronas e erros](/pt/guide/async-and-errors).

## Slots {#slots}

Uma view nativa pode mostrar views que recebe, onde ela escolher. Uma prop do tipo `Slot` é um slot: `children` é o que está escrito entre as tags, e qualquer outro nome é um slot nomeado.

```ts [src/native/card.ts]
import { nativeView, type Slot } from '@rafaelaugusto/mavis-compiler/native'

export const Card = nativeView<{ title: string; header?: Slot; children?: Slot }>()
```

Em Dart, um campo `View` é um slot, e `List<View> children` é o slot padrão:

```dart
class Card extends NativeView {
  final String title;
  final View header;
  final List<View> children;
  const Card({required this.title, required this.header, required this.children});
}
```

::: code-group

```vue [Vue]
<Card title="Today">
  <template #header><Text>Header</Text></template>
  <Text>{{ total }}</Text>
</Card>
```

```tsx [React]
<Card title="Today" header={<Text>Header</Text>}>
  <Text>{total}</Text>
</Card>
```

:::

O Swift recebe cada slot como um view builder, chamado `content` para `children`, e o Kotlin como uma lambda composable:

::: code-group

```swift [Swift]
struct Card<Header: View, Content: View>: View {
    let title: String
    @ViewBuilder let header: () -> Header
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading) {
            header()
            Text(title).font(.headline)
            content()
        }
    }
}
```

```kotlin [Kotlin]
@Composable
fun Card(
    title: String,
    header: @Composable () -> Unit,
    content: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier) {
        header()
        BasicText(title)
        content()
    }
}
```

:::

Um slot que não recebe nada é um closure vazio, então o código nativo sempre tem algo para chamar. O que um slot recebe é disposto em toda a sua largura e com a altura de que precisa, e o código nativo o posiciona. Marque um slot com `?` quando ele puder ficar vazio: o TypeScript faz o TSX seguir a declaração.

## Pacotes e permissões {#packages-and-permissions}

Uma função nativa que usa um SDK de terceiros, ou pede acesso à câmera, diz isso no arquivo que a declara, com uma chamada a `requirements` escrita com literais:

```ts [src/native/scanner.ts]
import { nativeFunction, requirements } from '@rafaelaugusto/mavis-compiler/native'

requirements({
  permissions: { camera: 'Scans the barcode of a product' },
  swift: {
    packages: [
      {
        url: 'https://github.com/googlemaps/ios-maps-sdk',
        from: '10.0.0',
        products: ['GoogleMaps'],
      },
    ],
  },
  kotlin: {
    dependencies: ['org.jetbrains.kotlinx:kotlinx-datetime:0.6.1'],
    repositories: ['https://jitpack.io'],
  },
  android: {
    dependencies: ['com.google.maps.android:maps-compose:6.4.1'],
    permissions: ['android.permission.VIBRATE'],
    metadata: { 'com.google.android.geo.API_KEY': 'your key' },
  },
  desktop: { dependencies: ['org.jetbrains.kotlinx:kotlinx-coroutines-swing:1.9.0'] },
})

export const scanBarcode = nativeFunction<() => Promise<string>>()
```

Em Dart, o arquivo declara uma constante `requirements`, com as mesmas partes como argumentos nomeados:

```dart [lib/native/scanner.dart]
const requirements = Requirements(
  permissions: Permissions(camera: 'Scans the barcode of a product'),
  swiftPackages: [
    SwiftPackage(
      url: 'https://github.com/googlemaps/ios-maps-sdk',
      from: '10.0.0',
      products: ['GoogleMaps'],
    ),
  ],
  kotlinDependencies: ['org.jetbrains.kotlinx:kotlinx-datetime:0.6.1'],
  kotlinRepositories: ['https://jitpack.io'],
  androidDependencies: ['com.google.maps.android:maps-compose:6.4.1'],
  androidPermissions: ['android.permission.VIBRATE'],
  androidMetadata: {'com.google.android.geo.API_KEY': 'your key'},
);
```

Todo build escreve esses dados no projeto que gera, então eles se mantêm de um build para o outro:

| Pedido        | iPhone e iPad                                                   | Mac                                | Android                                                | Desktop                                    |
| ------------- | --------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| `permissions` | Uma capability com sua string de finalidade, em `Package.swift` | Um `Info.plist` ligado ao programa | `<uses-permission>` em `AndroidManifest.xml`           | O `infoPlist` do app empacotado para macOS |
| `swift`       | Um pacote do `Package.swift`, com seus produtos no target       | O mesmo                            |                                                        |                                            |
| `kotlin`      |                                                                 |                                    | `implementation` em `build.gradle.kts`, `repositories` | O mesmo                                    |
| `android`     |                                                                 |                                    | Dependências, permissões e `<meta-data>` do app        |                                            |
| `desktop`     |                                                                 |                                    |                                                        | Dependências                               |

As permissões são as mesmas em todas as plataformas: `camera`, `microphone`, `location`, `photos`, `contacts`, `calendar`, `bluetooth`, `motion`, `biometrics` e `speech`. O iOS e o macOS mostram o motivo quando pedem a permissão. Um calendário também recebe a chave que o iOS 17 lê para acesso total. No Android, uma permissão que substituiu uma mais antiga, como `READ_MEDIA_IMAGES` substituiu `READ_EXTERNAL_STORAGE`, traz a mais antiga para as versões anteriores a ela.

O Gradle busca bibliotecas no repositório do Google, no Maven Central e nos `repositories` informados, cada um com uma URL `https://`. Um pacote Swift pode vir de qualquer URL git.

Só contam os arquivos cujas funções nativas o app usa. Dois deles podem pedir o mesmo pacote, que então é obtido uma só vez, mas não em duas versões: o build diz onde cada versão é pedida. Uma permissão também não pode ser pedida com dois motivos.

## Pedindo uma permissão {#asking-for-a-permission}

`requestPermission` pergunta à pessoa, uma vez, e devolve se a permissão foi concedida. O motivo vai para o app como `requirements` o escreveria, então não é preciso código nativo:

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { requestPermission } from '@rafaelaugusto/mavis-compiler/native'

const status = ref('')
async function scan() {
  if (!(await requestPermission('camera', 'Scans the barcode of a product'))) {
    status.value = 'The camera is off'
    return
  }
  status.value = 'Scanning'
}
</script>
```

```tsx [React]
import { requestPermission } from '@rafaelaugusto/mavis-compiler/native'

async function scan() {
  if (!(await requestPermission('camera', 'Scans the barcode of a product'))) {
    setStatus('The camera is off')
    return
  }
  setStatus('Scanning')
}
```

```dart [Dart]
Future<void> scan() async {
  if (!await requestPermission(Permission.camera, 'Scans the barcode of a product')) {
    status = 'The camera is off';
    return;
  }
  status = 'Scanning';
}
```

:::

A permissão e o motivo são escritos como literais. O compilador escreve `requestPermission` para cada destino, só para as permissões que o app declara e nenhuma outra, já que a App Store rejeita um app que liga uma API sem um motivo para ela:

- O iOS e o macOS pedem pelo framework de cada permissão, como `AVCaptureDevice` para a câmera, `CLLocationManager` para a localização e `EKEventStore` para acesso total ao calendário. O movimento é pedido apenas em iPhone e iPad, e um Mac devolve `false`.
- O Android pede pela activity do app, que `MainActivity` repassa, com as permissões de cada versão: no Android 12 e anteriores, o Bluetooth é concedido quando o app é instalado. Uma localização conta como concedida quando a aproximada foi.
- Um desktop feito com Compose as concede na hora. O macOS pergunta quando um dispositivo é usado pela primeira vez, com o motivo do app empacotado.

`requestPushToken`, do mesmo módulo, pede para mostrar notificações e devolve o token para o qual um servidor envia [notificações push](/pt/guide/push). `pickPhoto` e `takePhoto` escolhem e tiram [fotos](/pt/guide/photos). `scheduleNotification` e `cancelNotification` agendam e cancelam [notificações locais](/pt/guide/notifications). `authenticate`, `signInWithApple` e `signInWithGoogle` fazem o [login](/pt/guide/sign-in). `productPrice`, `purchase`, `isPurchased` e `restorePurchases` vendem [dentro do app](/pt/guide/purchases), `reportError` envia um erro ao [Sentry](/pt/guide/sentry), e `windowWidth` devolve a largura da janela, para [layouts adaptáveis](/pt/guide/adaptive-layouts). `openUrl`, `share`, `copyToClipboard`, `readClipboard`, `haptic`, `confirmWithBiometrics`, `currentLocation`, `showToast` e `announce` acessam [o dispositivo](/pt/guide/native-apis).

## Tipos que atravessam {#types-that-cross}

| TypeScript                     | Swift            | Kotlin           |
| ------------------------------ | ---------------- | ---------------- |
| `number`                       | `Double`         | `Double`         |
| `string`                       | `String`         | `String`         |
| `boolean`                      | `Bool`           | `Boolean`        |
| `T[]`                          | `[T]`            | `List<T>`        |
| Uma interface de modelo        | A classe dela    | A classe dela    |
| `onEvent?: (value: A) => void` | `((A) -> Void)?` | `((A) -> Unit)?` |

Um número sempre atravessa como `Double`. Um estado que o app mantém como número inteiro é convertido onde é passado, como `Double(zoom)` em Swift e `zoom.toDouble()` em Kotlin.

## O que um build checa {#what-a-build-checks}

Cada build copia o arquivo Swift para `Sources/Native/` e o arquivo Kotlin para o pacote `platform`. Altere-os ao lado da declaração, não no projeto gerado. Com `--watch`, salvar um arquivo `.swift` ou `.kt` faz um novo build.

Antes disso, o build checa se o arquivo do destino existe e se ele declara cada função nativa, como `struct MapView` ou `func greeting(` em Swift, ou `fun MapView(` em Kotlin. Quando algo falta, o erro diz o que escrever:

```
src/native/maps.ts:11:14: error: src/native/maps.swift has no greeting: write func greeting(name: String) -> String [missing-native]
```

O Swift e o Kotlin checam o resto quando o app é compilado.

## Limites {#limits}

- Uma view nativa define o próprio tamanho no seu código, ou pelo que a contém.
- Um pacote Swift é obtido a partir de uma versão até a próxima versão major.
- Uma função nativa é nomeada como um componente, então nenhum componente do app pode ter o mesmo nome.
