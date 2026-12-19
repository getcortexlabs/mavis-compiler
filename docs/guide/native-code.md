---
title: 'Native code'
description: 'Views and functions written by hand in Swift and Kotlin, declared once and called directly from Vue, React and Dart components.'
---

# Native code

Some things are better written for each platform: a map, the camera, haptics, a vendor SDK. Declare such a view or function once, in TypeScript or in Dart, write it in Swift and in Kotlin beside the declaration, and use it from your components like anything else. The generated code calls it directly. There is no bridge, and nothing runs in JavaScript.

## Declaring

A declaration file exports what `nativeView` and `nativeFunction` make, each typed by its props or by its signature:

```ts [src/native/maps.ts]
import { nativeFunction, nativeView } from '@getcortexlabs/mavis-compiler/native'

export const MapView = nativeView<{
  latitude: number
  longitude: number
  zoom?: number
  onPinTap?: (id: string) => void
}>()

export const vibrate = nativeFunction<(strength: number) => void>()
export const greeting = nativeFunction<(name: string) => string>()
```

A prop named `on` and an event, as `onPinTap`, is a callback. The view calls it, and the component that shows the view listens to it as an event. A prop marked `?` may be left out, and the native code has its own default for it.

In Dart, a native view is a class that extends `NativeView`, and a native function is an `external` one. A nullable field may be left out:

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

## Using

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
import { Column, Text } from '@getcortexlabs/mavis-compiler-react/ui'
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

TypeScript checks what is given against the declaration, in a template as in TSX. A string for `latitude`, or a handler that takes a number from `onPinTap`, is an error at its line. A required prop that is left out is one too.

## Writing it in Swift

`src/native/maps.swift`, beside the declaration, implements every native that the declaration file declares:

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

A native view is a `View` struct, which the generated code makes with its memberwise initializer: declare its properties in the order that the TypeScript type writes them. A callback is an optional closure that is `nil` by default. A native function is a function of the module, with its parameters labeled as the declaration names them. The generated view calls them as they are:

```swift
MapView(
    latitude: -23.5,
    longitude: -46.6,
    onPinTap: { id in
        tapped(id)
    }
)
```

The same file serves iOS and macOS. Use `#if os(iOS)` where they differ.

## Writing it in Kotlin

`src/native/maps.kt` serves Android and the desktop. A `maps.android.kt` or a `maps.desktop.kt` is taken over it on that platform.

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

A native view is a composable that takes `modifier: Modifier = Modifier`, as composables do: the generated code gives it the modifier of the place it is shown in. Arguments are named, so their order does not matter. The file goes into the app's `platform` package, which sees the app's models. A `package` line of its own is replaced.

## Natives that finish later

A native function that gives a `Promise` finishes later, as a scan or a request to a vendor SDK does. Await it in an async function of the component:

```ts [src/native/scanner.ts]
export const scanBarcode = nativeFunction<() => Promise<string>>()
```

In Dart, it is an `external` function that gives a `Future`, awaited in an `async` method that gives a `Future<void>`:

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

Swift writes it as an `async` function and Kotlin as a `suspend` one. The async function of the component runs in a task, on the main thread, from where it is called, and whoever calls it goes on at once:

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

The coroutine runs in the scope of the composable, so it stops when the composable leaves the screen. A native that finishes later is awaited in an async function, and one called without `await` is refused. An async function can also give a result and fail: see [async functions and errors](/guide/async-and-errors).

## Slots

A native view can show views that it is given, where it chooses. A prop of the `Slot` type is a slot: `children` is what is written between the tags, and any other name is a named slot.

```ts [src/native/card.ts]
import { nativeView, type Slot } from '@getcortexlabs/mavis-compiler/native'

export const Card = nativeView<{ title: string; header?: Slot; children?: Slot }>()
```

In Dart, a `View` field is a slot, and `List<View> children` is the default one:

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

Swift takes each slot as a view builder, named `content` for `children`, and Kotlin as a composable lambda:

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

A slot that is given nothing is an empty closure, so the native code always has one to call. What a slot is given is laid out across its width and as tall as it needs, and the native code places it. Mark a slot `?` when it may be left empty: TypeScript holds TSX to the declaration.

## Packages and permissions

A native that uses a vendor SDK, or asks for the camera, says so in the file that declares it, with a `requirements` call written in literals:

```ts [src/native/scanner.ts]
import { nativeFunction, requirements } from '@getcortexlabs/mavis-compiler/native'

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

In Dart, the file declares a `requirements` constant, with the same parts as named arguments:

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

Every build writes them into the project it generates, so they are kept from one build to the next:

| Asked for     | iPhone and iPad                                          | Mac                                     | Android                                                | Desktop                                       |
| ------------- | -------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------ | --------------------------------------------- |
| `permissions` | A capability with its purpose string, in `Package.swift` | An `Info.plist` linked into the program | `<uses-permission>` in `AndroidManifest.xml`           | The `infoPlist` of the packaged app for macOS |
| `swift`       | A package of `Package.swift`, its products in the target | The same                                |                                                        |                                               |
| `kotlin`      |                                                          |                                         | `implementation` in `build.gradle.kts`, `repositories` | The same                                      |
| `android`     |                                                          |                                         | Dependencies, permissions and `<meta-data>` of the app |                                               |
| `desktop`     |                                                          |                                         |                                                        | Dependencies                                  |

The permissions are the same on every platform: `camera`, `microphone`, `location`, `photos`, `contacts`, `calendar`, `bluetooth`, `motion`, `biometrics` and `speech`. iOS and macOS show the reason when they ask. A calendar is given the key that iOS 17 reads for full access as well. On Android, a permission that replaced an older one, as `READ_MEDIA_IMAGES` replaced `READ_EXTERNAL_STORAGE`, brings the older one for the versions before it.

Gradle takes libraries from Google's repository, Maven Central and the `repositories` named, each an `https://` url. A Swift package can come from any git url.

Only the files whose natives the app uses count. Two of them may ask for the same package, which is then taken once, but not at two versions: the build says where each version is asked for. A permission is not asked for with two reasons either.

## Asking for a permission

`requestPermission` asks the person, once, and gives whether the permission is granted. Its reason goes into the app as `requirements` would write it, so no native code is needed:

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { requestPermission } from '@getcortexlabs/mavis-compiler/native'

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
import { requestPermission } from '@getcortexlabs/mavis-compiler/native'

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

The permission and the reason are written as literals. The compiler writes `requestPermission` for each target, for the permissions the app declares and no other, since the App Store turns away an app that links an API without a reason for it:

- iOS and macOS ask through the framework of each permission, such as `AVCaptureDevice` for the camera, `CLLocationManager` for the location and `EKEventStore` for full access to the calendar. Motion is asked for on an iPhone and an iPad only, and a Mac gives `false`.
- Android asks through the activity of the app, which `MainActivity` hands over, for the permissions of each version: on Android 12 and earlier, Bluetooth is granted when the app is installed. A location counts as granted when the approximate one is.
- A desktop built with Compose grants them at once. macOS asks when a device is first used, with the reason of the packaged app.

`requestPushToken`, from the same module, asks to show notifications and gives the token that a server sends [push notifications](/guide/push) to. `pickPhoto` and `takePhoto` choose and take [photos](/guide/photos). `scheduleNotification` and `cancelNotification` schedule and take back [local notifications](/guide/notifications). `authenticate`, `signInWithApple` and `signInWithGoogle` [sign in](/guide/sign-in). `productPrice`, `purchase`, `isPurchased` and `restorePurchases` sell [in the app](/guide/purchases), `reportError` sends an error to [Sentry](/guide/sentry), and `windowWidth` gives the width of the window, for [adaptive layouts](/guide/adaptive-layouts). `openUrl`, `share`, `copyToClipboard`, `readClipboard`, `haptic`, `confirmWithBiometrics`, `currentLocation`, `showToast` and `announce` reach [the device](/guide/native-apis).

## Types that cross

| TypeScript                     | Swift            | Kotlin           |
| ------------------------------ | ---------------- | ---------------- |
| `number`                       | `Double`         | `Double`         |
| `string`                       | `String`         | `String`         |
| `boolean`                      | `Bool`           | `Boolean`        |
| `T[]`                          | `[T]`            | `List<T>`        |
| A model interface              | Its class        | Its class        |
| `onEvent?: (value: A) => void` | `((A) -> Void)?` | `((A) -> Unit)?` |

A number is always a `Double` on its way across. A state that the app keeps as a whole number is converted where it is given, as `Double(zoom)` in Swift and `zoom.toDouble()` in Kotlin.

## What a build checks

Each build copies the Swift file to `Sources/Native/` and the Kotlin file to the `platform` package. Change them beside the declaration, not in the generated project. With `--watch`, saving a `.swift` or a `.kt` file builds again.

Before that, the build checks that the file of the target exists and that it declares each native, as `struct MapView` or `func greeting(` in Swift, or `fun MapView(` in Kotlin. When one is missing, the error says what to write:

```
src/native/maps.ts:11:14: error: src/native/maps.swift has no greeting: write func greeting(name: String) -> String [missing-native]
```

Swift and Kotlin check the rest when the app is built.

## Limits

- A native view sizes itself in its own code, or by what holds it.
- A Swift package is taken from a version up to the next major one.
- A native is named as a component is, so no component of the app may share its name.
