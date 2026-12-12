# Sliders, menus, times, web pages, videos and maps

Each of these is the control of the platform: SwiftUI's on iPhone, iPad and Mac, and Material 3 or the Android view on Android.

::: code-group

```vue [Vue]
<Slider v-model="volume" :min="0" :max="10" :step="1" />
<TimePicker v-model="alarm" label="Alarm" />
<Menu label="More" :actions="['Edit', 'Delete']" @action="(name) => run(name)" />
<WebView src="https://example.com" class="page" />
<Video :src="movie.url" class="player" />
<Map :latitude="-23.55" :longitude="-46.63" :zoom="12" title="São Paulo" class="map" />
```

```tsx [React]
<Slider value={volume} onChange={setVolume} min={0} max={10} step={1} />
<TimePicker value={alarm} onChange={setAlarm} label="Alarm" />
<Menu label="More" actions={['Edit', 'Delete']} onAction={(name) => run(name)} />
<WebView src="https://example.com" style={{ height: 400 }} />
<Video src={movie.url} style={{ height: 220 }} />
<Map latitude={-23.55} longitude={-46.63} zoom={12} title="São Paulo" style={{ height: 300 }} />
```

```dart [Dart]
Slider(value: volume, onChange: (v) => volume = v, min: 0, max: 10, step: 1),
TimePicker(value: alarm, onChange: (v) => alarm = v, label: 'Alarm'),
Menu(label: 'More', actions: ['Edit', 'Delete'], onAction: (name) => run(name)),
WebView(src: 'https://example.com', style: Style(height: 400)),
Video(src: movie.url, style: Style(height: 220)),
GeoMap(latitude: -23.55, longitude: -46.63, zoom: 12, title: 'São Paulo', style: Style(height: 300)),
```

:::

| Element      | What it keeps or shows                                                    | SwiftUI                          | Android                 | Desktop (Compose)               |
| ------------ | ------------------------------------------------------------------------- | -------------------------------- | ----------------------- | ------------------------------- |
| `Slider`     | A number from `min` (0) to `max` (1), by `step` when it is given          | `Slider`                         | Material 3 `Slider`     | Material 3 `Slider`             |
| `TimePicker` | A time of day as `"09:30"`                                                | `DatePicker` with hours, minutes | Material 3 `TimePicker` | Material 3 `TimePicker`         |
| `Menu`       | A button that opens a menu of the names in `actions`                      | `Menu`                           | `DropdownMenu`          | `DropdownMenu`                  |
| `WebView`    | The page at `src`, loaded again when `src` changes                        | `WKWebView`                      | `WebView`               | A button that opens the browser |
| `Video`      | The video at `src`, with the controls of the platform                     | `VideoPlayer` of AVKit           | Media3 `PlayerView`     | A button that opens the player  |
| `Map`        | The place at `latitude` and `longitude`, with a pin when it has a `title` | MapKit `Map`                     | Google Maps             | A button that opens the map     |

Dart names the map `GeoMap`, so that it does not clash with a native `MapView` of the app. A whole number kept by a `Slider` stays whole: what is dragged is rounded. `zoom` goes from 1, the whole world, to 20, a building, and is 14 when it is not given. A `WebView`, a `Video` and a `Map` take the room their style gives them, as a `height`.

## Google Maps on Android

A `Map` on Android is Google Maps, which needs a key of the Maps SDK for Android from the Google Cloud console. The build asks for it until `mavis.json` has it:

```json
{
  "maps": { "androidKey": "AIza…" }
}
```

iOS and macOS show Apple Maps, which needs no key.

## Toasts

A toast is a short message that shows over the screen and goes away by itself. It is a function, not an element: see [`showToast`](/guide/native-apis#toasts).
