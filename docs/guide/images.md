# Images

Use `Image` for a picture. Pass a string `src`, a descriptive `alt` for meaningful images, and a size for a stable layout while the image loads. A picture that only decorates is marked `decorative`, or given an empty `alt=""` as on the web, so VoiceOver and TalkBack skip it; without either, the build warns. See [Accessibility](/guide/accessibility#images-and-icons). The default `fit="contain"` shows the whole image. `fit="cover"` fills the frame and crops the overflow.

::: code-group

```vue [Vue]
<Image src="./assets/cover.png" alt="Book cover" width="96" height="120" />
<Image :src="coverUri" alt="Cover preview" fit="cover" width="96" height="120" />
```

```tsx [React]
<Image src="./assets/cover.png" alt="Book cover" width={96} height={120} />
<Image src={coverUri} alt="Cover preview" fit="cover" width={96} height={120} />
```

```dart [Dart]
Image(src: './assets/cover.png', alt: 'Book cover', style: Style(width: 96, height: 120)),
Image(src: coverUri, alt: 'Cover preview', fit: 'cover', style: Style(width: 96, height: 120)),
```

:::

### Packaged assets

A literal file path is relative to the component that declares it. Supply a PNG or JPEG. The compiler reports a missing or unsupported asset at that line. With `--app` it copies the bytes into the Swift package, Android assets or JVM resources. The generated resource name is based on content, so two different pictures called `cover.png` can coexist.

### URI sources

Use a literal URI or bind a string containing one. HTTPS, readable `file:` URLs and Base64 `data:image/...` URLs work on all four destinations. Android also accepts `content:` URIs the app can read. Network loading follows the host's transport policy, including restrictions on plain HTTP. The generated Android app declares internet access for network and dynamic URI sources.

A change of URI starts a new load. An unavailable or undecodable image leaves the frame empty and retains its accessibility label. For built-in interface symbols, use `Icon`. [Symbol names](/guide/screens) · [Library example](/guide/library)

### Decoding and caching

Images are decoded off the main thread, at the size they are displayed at rather than at the full size of the file. Decoded images stay in a memory cache shared by the whole app, so a row that scrolls back into view shows its picture at once. Apple targets use `NSCache`, which the system empties when memory runs short. Compose uses a least-recently-used cache bounded to an eighth of the heap. A larger frame for the same source decodes it again at the larger size.

## Choosing a bundled image per item

Bind `src` to the row value and declare every eligible relative path in a literal `assets` array. Paths are relative to the component file. The compiler reads each PNG or JPEG at build time and packages identical bytes once. The generated app matches the complete source string to that set. An unmatched value displays the empty image placeholder with its supplied accessibility label. It never becomes a network request.

::: code-group

```vue [Vue]
<Image :src="person.avatar" :assets="['./mara.png', './jules.png']" width="40" height="40" />
```

```tsx [React]
<Image src={person.avatar} assets={['./mara.png', './jules.png']} width={40} height={40} />
```

```dart [Dart]
Image(src: person.avatar, assets: ['./mara.png', './jules.png'], style: Style(width: 40, height: 40))
```

:::
