# Async functions and errors

An `async` function of a component, or of a `.ts` file that components import, can await a request, another async function and a native that finishes later. It can give back a result and fail, and `try`, `catch` and `finally` take what fails.

## Awaiting a request

`fetchJson` sends a request and reads its JSON answer as the type it is given. It is imported from `@getcortexlabs/mavis-compiler/http`, as `request` is:

```ts [api.ts]
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'
import type { Book } from './book'

export async function loadBooks(): Promise<Book[]> {
  return fetchJson<Book[]>('https://example.com/books')
}

export async function saveBook(book: Book): Promise<void> {
  await fetchJson('https://example.com/books', { method: 'POST', body: book })
}
```

It takes `method` (`GET` by default, `POST`, `PATCH` or `DELETE`), `query` for a GET and `body` for a POST or a PATCH. They work as they do for [`request`](/guide/http#calling-a-request-from-a-function). The request fails when the answer is not a 2xx: its message is the `message` field of the answer, or `HTTP 404` and the like. It also fails when the JSON does not match the type, or when the network fails.

## Catching what fails

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import type { Book } from './book'
import { loadBooks } from './api'

const books = ref<Book[]>([])
const error = ref('')
const busy = ref(false)

async function refresh() {
  busy.value = true
  try {
    books.value = await loadBooks()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
</script>
```

```tsx [React]
async function refresh() {
  setBusy(true)
  try {
    setBooks(await loadBooks())
  } catch (e) {
    setError(e instanceof Error ? e.message : String(e))
  } finally {
    setBusy(false)
  }
}
```

:::

The error that `catch` is given is read through its message: `e.message`, `(e as Error).message`, `e instanceof Error ? e.message : …` and `String(e)`. `throw new Error(message)` fails with a message of your own, and `throw e` fails again with the error that `catch` was given.

`finally` runs last, however the block is left. It cannot return, throw, await or leave a loop around it, as Swift runs it as a `defer`.

## What the targets write

An async function that is awaited somewhere, or that gives a result, is a Swift `async throws` function and a Kotlin `suspend` one. Called without `await`, as a button does, it runs in a task of its own, and whoever called it goes on at once. A failure that nothing catches is printed, as a browser prints a promise that nothing caught.

::: code-group

```swift [Swift]
private func refresh() async throws {
    busy = true
    do {
        defer {
            busy = false
        }
        do {
            books = try await loadBooks()
        } catch let __mvError {
            let e = __mvError.localizedDescription
            error = e
        }
    }
}

Button {
    mvLaunch { try await refresh() }
} label: { … }
```

```kotlin [Kotlin]
suspend fun refresh() {
    busy = true
    try {
        books = loadBooks()
    } catch (__mvError: kotlin.coroutines.cancellation.CancellationException) {
        throw __mvError
    } catch (__mvError: Exception) {
        val e = __mvError.message ?: __mvError.toString()
        error = e
    } finally {
        busy = false
    }
}
```

:::

An async function that is never awaited and gives nothing back keeps the shape it had: it starts a `Task` in Swift and launches a coroutine in Kotlin, in the scope of the composable.

## Answering offline

`offline: true` keeps the last answer of a GET, and answers with it when the network fails, as when the device has no connection or the server cannot be reached. An answer with an error status is not kept and does not fall back:

```ts
const found = await fetchJson<Article[]>('https://api.example.com/articles', { offline: true })
```

Each answer is kept in a file named after the request, its headers included, so that a request made with one session's token never answers with another's. Apple apps keep them in the Caches folder, Android apps in the app's cache folder, and desktop apps in the user's cache folder under the app identifier. The system may clear these folders when it needs room, so keep in a [stored state](/guide/storage) what must outlive them. `offline: true` is written as it is, and it is refused on anything but a GET.

## Waiting for several at once

`await Promise.all([…])` starts the calls together and waits until each has finished. Its results are taken apart into a variable each:

```ts
async function refresh() {
  const [profile, orders] = await Promise.all([loadProfile(), loadOrders()])
  name.value = profile.name
  count.value = orders.length
}
```

```swift
let mvTask3_3_0 = Task { [self] in
    return try await loadProfile()
}
let mvTask3_3_1 = Task { [self] in
    return try await loadOrders()
}
let profile: Profile = try await mvTask3_3_0.value
let orders: [Order] = try await mvTask3_3_1.value
```

```kotlin
var mvTask3_3_0: Profile? = null
var mvTask3_3_1: List<Order>? = null
kotlinx.coroutines.coroutineScope {
    launch { mvTask3_3_0 = this@ShopState.loadProfile() }
    launch { mvTask3_3_1 = this@ShopState.loadOrders() }
}
val profile: Profile = mvTask3_3_0 as Profile
val orders: List<Order> = mvTask3_3_1 as List<Order>
```

Each call is a request or an async function of the app, written in the array. When one fails, the whole fails, with the error of that call. In Kotlin the others are cancelled then. In Swift they finish on their own, as JavaScript leaves them running.

## then, catch and finally

A chain of `then`, `catch` and `finally` on what finishes later is waited for, as `await` is, when it closes the function it is in. The function becomes async, and so does an `onMounted` or a `useEffect` that ends in one:

```ts
function refresh() {
  busy.value = true
  loadTasks()
    .then((loaded) => {
      tasks.value = loaded
    })
    .catch((error) => {
      problem.value = error instanceof Error ? error.message : String(error)
    })
    .finally(() => {
      busy.value = false
    })
}
```

It is written as a `try` with what `catch` and `finally` run. A chain followed by other statements is refused, as they would run before it finishes: await what finishes later there.

## fetch

`fetch` is read as [`fetchJson`](/guide/http) is. Its options are `method`, `headers` and a `body` of `JSON.stringify(value)`. The answer is read by `await response.json()`, given to something whose type says what it holds:

```ts
export async function loadTasks(): Promise<Task[]> {
  const response = await fetch('https://example.com/tasks')
  if (!response.ok) throw new Error('Could not load the tasks')
  const tasks: Task[] = await response.json()
  return tasks
}

export async function saveTask(task: Task): Promise<Task> {
  return (await (
    await fetch('https://example.com/tasks', { method: 'POST', body: JSON.stringify(task) })
  ).json()) as Task
}
```

The request is sent where the answer is read, and fails there when the server answers with an error, so `response.ok` always holds after it. A response that is never read is sent where `fetch` is awaited. `response.status`, `response.text()` and the other options of `fetch` are refused: `fetchJson` takes a query and files.

## Synchronous validation in a TypeScript file {#shared-validation}

A synchronous function imported from a `.ts` file can raise a validation error with `throw new Error(message)` when it returns no value. Call it inside a `try` with a `catch` or in an async function. The error stops the action at that point and reaches its caller. For a button, use a handler that catches the error.

## What is refused

An async function, and `fetchJson`, are awaited where a value is read: `const books = loadBooks()` is refused. `Promise.all` over a native or over anything but calls written in an array, a `then` that does not close its function, and async arrow functions given to other functions are not supported yet.
