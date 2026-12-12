# Sliders, menus, horários, páginas web, vídeos e mapas

Cada um destes é o controle da própria plataforma: o do SwiftUI no iPhone, no iPad e no Mac, e o Material 3 ou a view do Android no Android.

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

| Elemento     | O que guarda ou mostra                                                   | SwiftUI                          | Android                 | Desktop (Compose)             |
| ------------ | ------------------------------------------------------------------------ | -------------------------------- | ----------------------- | ----------------------------- |
| `Slider`     | Um número de `min` (0) a `max` (1), em passos de `step` quando informado | `Slider`                         | Material 3 `Slider`     | Material 3 `Slider`           |
| `TimePicker` | Um horário do dia como `"09:30"`                                         | `DatePicker` com horas e minutos | Material 3 `TimePicker` | Material 3 `TimePicker`       |
| `Menu`       | Um botão que abre um menu com os nomes de `actions`                      | `Menu`                           | `DropdownMenu`          | `DropdownMenu`                |
| `WebView`    | A página em `src`, carregada de novo quando `src` muda                   | `WKWebView`                      | `WebView`               | Um botão que abre o navegador |
| `Video`      | O vídeo em `src`, com os controles da plataforma                         | `VideoPlayer` do AVKit           | Media3 `PlayerView`     | Um botão que abre o player    |
| `Map`        | O lugar em `latitude` e `longitude`, com um pino quando há um `title`    | MapKit `Map`                     | Google Maps             | Um botão que abre o mapa      |

O Dart chama o mapa de `GeoMap`, para que ele não conflite com um `MapView` nativo do app. Um número inteiro guardado por um `Slider` continua inteiro: o que é arrastado é arredondado. `zoom` vai de 1, o mundo inteiro, a 20, um prédio, e vale 14 quando não é informado. Um `WebView`, um `Video` e um `Map` ocupam o espaço que o estilo deles dá, como um `height`.

## Google Maps no Android {#google-maps-on-android}

Um `Map` no Android é o Google Maps, que precisa de uma chave do Maps SDK for Android, obtida no console do Google Cloud. O build pede essa chave até que o `mavis.json` a tenha:

```json
{
  "maps": { "androidKey": "AIza…" }
}
```

O iOS e o macOS mostram o Apple Maps, que não precisa de chave.

## Toasts {#toasts}

Um toast é uma mensagem curta que aparece sobre a tela e some sozinha. Ele é uma função, não um elemento: veja [`showToast`](/pt/guide/native-apis#toasts).
