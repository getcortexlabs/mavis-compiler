# Funções assíncronas e erros

Uma função `async` de um componente, ou de um arquivo `.ts` que os componentes importam, pode aguardar uma requisição, outra função assíncrona e uma função nativa que termina depois. Ela pode devolver um resultado e falhar, e `try`, `catch` e `finally` tratam o que falha.

## Aguardando uma requisição {#awaiting-a-request}

`fetchJson` envia uma requisição e lê a resposta em JSON como o tipo que lhe é dado. Ele é importado de `@getcortexlabs/mavis-compiler/http`, assim como `request`:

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

Ele aceita `method` (`GET` por padrão, `POST`, `PATCH` ou `DELETE`), `query` para um GET e `body` para um POST ou um PATCH. Eles funcionam como em [`request`](/pt/guide/http#calling-a-request-from-a-function). A requisição falha quando a resposta não é 2xx: a mensagem é o campo `message` da resposta, ou `HTTP 404` e similares. Ela também falha quando o JSON não corresponde ao tipo, ou quando a rede falha.

## Capturando o que falha {#catching-what-fails}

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

O erro que o `catch` recebe é lido pela sua mensagem: `e.message`, `(e as Error).message`, `e instanceof Error ? e.message : …` e `String(e)`. `throw new Error(message)` falha com uma mensagem sua, e `throw e` falha de novo com o erro que o `catch` recebeu.

`finally` roda por último, seja qual for a forma como o bloco termina. Ele não pode retornar, lançar, aguardar nem sair de um laço que o envolve, porque o Swift o executa como um `defer`.

## O que cada target escreve {#what-the-targets-write}

Uma função assíncrona que é aguardada em algum lugar, ou que devolve um resultado, é uma função `async throws` no Swift e uma função `suspend` no Kotlin. Chamada sem `await`, como um botão faz, ela roda em uma task própria, e quem a chamou segue em frente imediatamente. Uma falha que ninguém captura é impressa, como um navegador imprime uma promise que ninguém capturou.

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

Uma função assíncrona que nunca é aguardada e não devolve nada mantém a forma que tinha: ela inicia uma `Task` no Swift e lança uma corrotina no Kotlin, no escopo do composable.

## Respondendo offline {#answering-offline}

`offline: true` guarda a última resposta de um GET e responde com ela quando a rede falha, como quando o dispositivo está sem conexão ou o servidor não pode ser alcançado. Uma resposta com status de erro não é guardada e não serve de alternativa:

```ts
const found = await fetchJson<Article[]>('https://api.example.com/articles', { offline: true })
```

Cada resposta é guardada em um arquivo com o nome da requisição, headers incluídos, para que uma requisição feita com o token de uma sessão nunca responda com o de outra. Os apps da Apple os guardam na pasta Caches, os apps Android na pasta de cache do app, e os apps desktop na pasta de cache do usuário, sob o identificador do app. O sistema pode limpar essas pastas quando precisar de espaço, então guarde em um [estado armazenado](/pt/guide/storage) o que precisa durar mais que elas. `offline: true` é escrito como está, e é recusado em qualquer coisa que não seja um GET.

## Aguardando várias ao mesmo tempo {#waiting-for-several-at-once}

`await Promise.all([…])` inicia as chamadas juntas e espera até que cada uma termine. Seus resultados são separados em uma variável para cada um:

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

Cada chamada é uma requisição ou uma função assíncrona do app, escrita no array. Quando uma falha, o conjunto todo falha, com o erro dessa chamada. No Kotlin, as outras são canceladas nesse momento. No Swift, elas terminam por conta própria, como o JavaScript as deixa rodando.

## then, catch e finally {#then-catch-and-finally}

Uma cadeia de `then`, `catch` e `finally` sobre o que termina depois é aguardada, como `await` faz, quando ela fecha a função em que está. A função se torna assíncrona, assim como um `onMounted` ou um `useEffect` que termina em uma cadeia:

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

Ela é escrita como um `try` com o que `catch` e `finally` executam. Uma cadeia seguida de outras instruções é recusada, porque elas rodariam antes de ela terminar: aguarde ali o que termina depois.

## fetch {#fetch}

`fetch` é lido como [`fetchJson`](/pt/guide/http) é. Suas opções são `method`, `headers` e um `body` de `JSON.stringify(value)`. A resposta é lida por `await response.json()`, entregue a algo cujo tipo diz o que ela contém:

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

A requisição é enviada onde a resposta é lida, e falha ali quando o servidor responde com um erro, então `response.ok` sempre vale depois dela. Uma resposta que nunca é lida é enviada onde o `fetch` é aguardado. `response.status`, `response.text()` e as outras opções do `fetch` são recusados: `fetchJson` aceita uma query e arquivos.

## Validação síncrona em um arquivo TypeScript {#shared-validation}

Uma função síncrona importada de um arquivo `.ts` pode lançar um erro de validação com `throw new Error(message)` quando não devolve um valor. Chame-a dentro de um `try` com `catch` ou numa função assíncrona. O erro interrompe a ação antes da atualização e chega ao chamador. Se um botão iniciar a ação, faça a chamada em uma função que trate o erro.

## O que é recusado {#what-is-refused}

Uma função assíncrona, e `fetchJson`, são aguardadas onde um valor é lido: `const books = loadBooks()` é recusado. `Promise.all` sobre uma função nativa ou sobre qualquer coisa que não sejam chamadas escritas em um array, um `then` que não fecha a sua função, e arrow functions assíncronas entregues a outras funções ainda não têm suporte.
