# HTTP and typed JSON

Declare a `Request` directly inside a `Screen`. Bind the state that will receive the result. A Vue `ref<Book[]>`, a React `useState<Book[]>` and a Dart `List<Book>` all describe an array of book records. Mavis Compiler generates the matching Swift and Kotlin decoders, including nested models and arrays. This feature is available in the repository build.

::: code-group

```vue [Vue]
<Request
  v-model="books"
  :url="endpoint"
  :query="query"
  :trigger="revision"
  refreshable
  @start="startRead"
  @success="loading = false"
  @error="readFailed"
/>
```

```tsx [React]
<Request
  value={books}
  onChange={setBooks}
  url={endpoint}
  query={query}
  trigger={revision}
  refreshable
  onStart={startRead}
  onSuccess={() => setLoading(false)}
  onError={readFailed}
/>
```

```dart [Dart]
Request<List<Book>>(value: books, onChange: (value) => books = value,
  url: endpoint, query: query, trigger: revision, refreshable: true,
  onStart: startRead, onSuccess: () => loading = false, onError: readFailed)
```

:::

## Calling a request from a function

Use `request()` when an event or component method owns the operation. The call sends immediately and takes the URL, query and body from that invocation. A button, toolbar action or submit handler can call the method directly. Import `request` from `@rafaelaugusto/mavis-compiler/http` in Vue and React. Dart exports it from `package:mavis_compiler/mavis_compiler.dart`.

::: code-group

```ts [Vue]
function loadBook(id: string) {
  request<Book>(endpoint.value + '/' + id, {
    onData: (book) => {
      selectedTitle.value = book.title
    },
    onError: (message) => {
      error.value = message
    },
  })
}
```

```tsx [React]
function loadBook(id: string) {
  request<Book>(endpoint + '/' + id, {
    onData: (book) => setSelectedTitle(book.title),
    onError: setError,
  })
}
```

```dart [Dart]
void loadBook(String id) {
  request<Book>('$endpoint/$id',
    onData: (book) => selectedTitle = book.title,
    onError: (message) => error = message);
}
```

:::

`onData` receives a successfully decoded value. A GET requires that callback. Writes can omit it for an empty response such as `204`. A successful typed call runs `onData` before `onSuccess`. `onStart`, `onError` and `onFieldError` work like the component events below. Callbacks run on the UI thread. The function returns immediately and delivers completion through the callbacks.

| Method             | Function options           |
| ------------------ | -------------------------- |
| `GET` (default)    | `onData`, optional `query` |
| `POST` and `PATCH` | `body`, optional `onData`  |
| `DELETE`           | Optional `onData`          |

```ts
function saveTitle(id: string, draft: Draft) {
  request(endpoint + '/' + id, {
    method: 'PATCH',
    body: draft,
    onSuccess: saved,
    onError: writeFailed,
    onFieldError: fieldError,
  })
}
```

Calling the same source location twice in one component instance supersedes the earlier response. Separate call sites and component instances run independently. Superseding a write cannot undo work the server already accepted. The declarative `Request` remains convenient for automatic loads, reactive search and native pull to refresh. The Catalog uses it for browsing and calls `request()` from its create form. [Catalog sources](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/catalog)

In an async function, `await fetchJson<T>(url, options)` gives the answer itself, and fails where it is awaited, as [async functions and errors](/guide/async-and-errors) describe. Dart writes it `await fetchJson<List<Book>>(url, method: 'POST', body: book)`, with its options as named arguments.

## Methods and responses

| Method          | Starts when                                         | JSON body | Response binding |
| --------------- | --------------------------------------------------- | --------- | ---------------- |
| `GET` (default) | First appearance or change to URL, query or trigger | None      | Required         |
| `POST`          | Its numeric trigger changes                         | Required  | Optional         |
| `PATCH`         | Its numeric trigger changes                         | Required  | Optional         |
| `DELETE`        | Its numeric trigger changes                         | None      | Optional         |

Use an absolute HTTP(S) URL. For a search, `query` sets the URL parameter `q` with percent encoding. A request sends `Accept: application/json` and sets `Content-Type: application/json` when sending a body. An object body uses the declared field names. For a partial update declare a model with just the fields to send.

A bound response accepts a 2xx status and JSON matching the full declared type. Required fields, nested array elements and primitive kinds are checked. Extra object fields are ignored. A missing field, a quoted number in a numeric field, malformed JSON, an empty bound response or a network failure calls the error handler and preserves the previous result. Omit the binding when a successful write returns no content, including `204`.

## Headers and signing in

`fetchJson` and `request()` take `headers`, a record of texts. A header set there replaces the one Mavis Compiler sets, such as `Accept`. Keep the token of a session in a [secure stored state](/guide/storage#secrets), and build its headers in a function that every request calls:

```ts
const token = ref(stored('token', '', { secure: true }))

function auth(): Record<string, string> {
  return { Authorization: `Bearer ${token.value}` }
}

async function login() {
  const credentials: Credentials = { email: email.value, password: password.value }
  const session = await fetchJson<Session>('https://api.example.com/login', {
    method: 'POST',
    body: credentials,
  })
  token.value = session.token
  profile.value = await fetchJson<Profile>('https://api.example.com/me', { headers: auth() })
}

function logout() {
  token.value = ''
}
```

```swift
let session = try await MvFetch.json(Session.self, method: "POST", url: "https://api.example.com/login", query: nil, body: try Foundation.JSONEncoder().encode(credentials))
token = session.token
profile = try await MvFetch.json(Profile.self, method: "GET", url: "https://api.example.com/me", query: nil, body: nil, headers: auth().entries)
```

A value that is not a record of texts is refused, and so is a model, whose fields would not be sent as headers.

`fetchJson` also takes `files`, the `file:` URLs of the files to [upload](/guide/photos#uploading) by the name of their field, and then sends the request as multipart.

## With axios

A Vue or React app that already calls [axios](https://axios-http.com) keeps its calls. Mavis Compiler reads `get`, `post`, `put`, `patch` and `delete` of axios, awaited in an async function, as it reads `fetchJson`: the native runtime sends the request, and axios itself is not part of the app.

```ts [api.ts]
import axios from 'axios'

export const api = axios.create({
  baseURL: 'https://api.example.com/v1',
  headers: { 'X-Client': 'books' },
})
```

```ts
import { api } from './api'

async function search() {
  const { data } = await api.get<Book[]>('/books', {
    params: { q: query.value, page: page.value },
  })
  books.value = data
}

async function add(draft: Draft) {
  const response = await api.post<Book>('/books', draft)
  books.value.push(response.data)
}
```

```swift
let data = try await MvFetch.json([Book].self, method: "GET", url: "https://api.example.com/v1/books?q=\(query.uriComponent)&page=\("\(page)".uriComponent)", query: nil, body: nil, headers: MvMap<String>([("X-Client", "books")]).entries)
```

The type argument says what the answer holds, as in `get<Book[]>`. The answer is read through its `data`: `(await api.get<Book>(url)).data`, `const { data } = await …`, or a variable whose `data` is read. Its `status` and `headers` are refused for now. A status outside 2xx, a network failure or JSON that does not match the type fails where the call is awaited, as `fetchJson` does, and `catch` receives its message.

`axios.create` is a `const` of a `.ts` file or of the component, with a `baseURL` and `headers` written in place. Each path is joined to the `baseURL`, unless it is an absolute URL. A call takes `params`, which are added to the URL as `encodeURIComponent` writes them, and `headers`, which are added to those of `create`. What `post`, `put` and `patch` send is a value of a declared type, as the body of `fetchJson` is. Interceptors, `timeout`, `axios.request` and the other options are refused for now. Dart has no axios: it uses `fetchJson`.

## Loading, search and pull to refresh

Set a loading flag in `start`. Clear it in `success` and `error`. Use `Progress` while waiting and offer an `Action` or retry `Button` that increments the GET trigger. Keep the request as a direct child of the screen while switching its visible content.

```vue
<Toolbar title="Books"><Action action="refresh" @click="revision++" /></Toolbar>
```

Set `refreshable` on one GET in the screen. Pull a scrollable surface such as a native List or Form to start a fresh load. The refresh indicator follows the request through completion. The toolbar action also works with a mouse or keyboard. Searches and refreshes share the same request instance. Only its latest response can update state or report an error. Pushing and popping a detail screen retains the original list and search. Opening a fresh screen instance starts a new GET.

## Saving and field errors

A write observes its trigger. Opening a screen, invoking Back or editing a bound field does not send a write. Increment the trigger from submit or a button. Bind `disabled` to the write's busy state to prevent repeat taps. Replacing an in-flight write only controls delivery of its callbacks. The server may already have processed that write.

```vue
<Request
  method="PATCH"
  :url="url"
  :body="draft"
  :trigger="saves"
  @start="startWrite"
  @success="saved"
  @error="writeFailed"
  @field-error="fieldError"
/>
```

| Event        | Arguments           | When it runs                                                                                         |
| ------------ | ------------------- | ---------------------------------------------------------------------------------------------------- |
| `start`      | None                | Before encoding and sending the request                                                              |
| `success`    | None                | After the response binding has received a decoded value, or a successful unbound write completes     |
| `fieldError` | Field name, message | Once per field with a string or a first string in a message array in the server's `errors` object    |
| `error`      | Message             | Once on failure, after any field errors. Uses the server's `message`, or the HTTP status when absent |

A server can respond with status `422` and `{"message":"Check the title","errors":{"title":"Enter a book title"}}`. Clear old errors on `start`, bind `Input.error` to the matching message and show the general error near the form. React and Dart spell the callbacks `onStart`, `onSuccess`, `onFieldError` and `onError`. Vue accepts `@field-error`. [Forms and validation](/guide/forms)

## Run the catalog

The Catalog example includes a local API. From the repository root run `node examples/catalog/server.mjs`. In another terminal after `npm ci` and `npm run build`, generate and run the desktop app:

```sh
node packages/compiler/dist/cli.js build examples/catalog/vue/Catalog.vue --target compose --platform desktop --app Catalog --out /tmp/mavis-catalog
cd /tmp/mavis-catalog/Catalog
./gradlew run
```

The API listens on the host loopback interface and keeps changes in memory for the life of the process. For an Android emulator or USB-connected Android device, forward the local API port and include the example's debug overlay. From the repository root, with the server running:

```sh
node packages/compiler/dist/cli.js build examples/catalog/vue/Catalog.vue --target compose --app Catalog --out /tmp/mavis-catalog-android
mkdir -p /tmp/mavis-catalog-android/Catalog/src/debug
cp -R examples/catalog/android-debug/. /tmp/mavis-catalog-android/Catalog/src/debug/
adb reverse tcp:8787 tcp:8787
cd /tmp/mavis-catalog-android/Catalog
./gradlew installDebug
adb shell am start -n com.example.catalog/.MainActivity
```

The overlay permits HTTP to `localhost` in this example's debug variant. For a deployed app, use an HTTPS endpoint the device can reach. Generated Android projects declare the internet permission and use the platform's transport security defaults. [Vue example](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/vue/Catalog.vue) · [React example](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/react/Catalog.tsx) · [Dart example](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/dart/catalog.dart)
