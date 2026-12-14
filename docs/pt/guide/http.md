# HTTP e JSON tipado

Declare uma `Request` diretamente dentro de uma `Screen`. Ligue o estado que vai receber o resultado. Um `ref<Book[]>` do Vue, um `useState<Book[]>` do React e uma `List<Book>` do Dart descrevem, todos, um array de records de livros. O Mavis Compiler gera os decoders correspondentes em Swift e Kotlin, incluindo modelos aninhados e arrays. Este recurso está disponível no build do repositório.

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

## Chamando uma requisição a partir de uma função {#calling-a-request-from-a-function}

Use `request()` quando um evento ou um método do componente é dono da operação. A chamada envia na hora e pega a URL, a query e o corpo dessa invocação. Um botão, uma ação da barra de ferramentas ou um handler de envio pode chamar o método diretamente. Importe `request` de `@rafaelaugusto/mavis-compiler/http` em Vue e React. O Dart a exporta de `package:mavis_compiler/mavis_compiler.dart`.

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

`onData` recebe um valor decodificado com sucesso. Um GET exige esse callback. As escritas podem omiti-lo quando a resposta é vazia, como um `204`. Uma chamada tipada bem-sucedida executa `onData` antes de `onSuccess`. `onStart`, `onError` e `onFieldError` funcionam como os eventos do componente descritos abaixo. Os callbacks rodam na thread da UI. A função retorna imediatamente e entrega a conclusão pelos callbacks.

| Método           | Opções da função           |
| ---------------- | -------------------------- |
| `GET` (padrão)   | `onData`, `query` opcional |
| `POST` e `PATCH` | `body`, `onData` opcional  |
| `DELETE`         | `onData` opcional          |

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

Chamar o mesmo ponto do código duas vezes em uma instância de componente faz a resposta anterior ser substituída. Pontos de chamada diferentes e instâncias de componente diferentes rodam de forma independente. Substituir uma escrita não desfaz o trabalho que o servidor já aceitou. A `Request` declarativa continua conveniente para cargas automáticas, busca reativa e o pull to refresh nativo. O Catalog a usa para navegar e chama `request()` no formulário de criação. [Fontes do Catalog](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/catalog)

Em uma função async, `await fetchJson<T>(url, options)` devolve a própria resposta e falha no ponto em que é aguardada, como descrevem [funções async e erros](/pt/guide/async-and-errors). O Dart a escreve como `await fetchJson<List<Book>>(url, method: 'POST', body: book)`, com as opções como argumentos nomeados.

## Métodos e respostas {#methods-and-responses}

| Método         | Começa quando                                         | Corpo JSON  | Binding da resposta |
| -------------- | ----------------------------------------------------- | ----------- | ------------------- |
| `GET` (padrão) | Primeira aparição ou mudança de URL, query ou trigger | Nenhum      | Obrigatório         |
| `POST`         | O trigger numérico dele muda                          | Obrigatório | Opcional            |
| `PATCH`        | O trigger numérico dele muda                          | Obrigatório | Opcional            |
| `DELETE`       | O trigger numérico dele muda                          | Nenhum      | Opcional            |

Use uma URL HTTP(S) absoluta. Em uma busca, `query` define o parâmetro de URL `q` com codificação por porcentagem. Uma requisição envia `Accept: application/json` e define `Content-Type: application/json` quando envia um corpo. Um corpo de objeto usa os nomes de campo declarados. Para uma atualização parcial, declare um modelo só com os campos a enviar.

Uma resposta ligada aceita um status 2xx e um JSON que corresponda ao tipo completo declarado. Campos obrigatórios, elementos de arrays aninhados e tipos primitivos são verificados. Campos extras do objeto são ignorados. Um campo ausente, um número entre aspas em um campo numérico, um JSON malformado, uma resposta ligada vazia ou uma falha de rede chama o handler de erro e preserva o resultado anterior. Omita o binding quando uma escrita bem-sucedida não devolve conteúdo, incluindo `204`.

## Cabeçalhos e login {#headers-and-signing-in}

`fetchJson` e `request()` aceitam `headers`, um record de textos. Um cabeçalho definido ali substitui o que o Mavis Compiler define, como `Accept`. Guarde o token de uma sessão em um [estado guardado seguro](/pt/guide/storage#secrets) e monte os cabeçalhos dele em uma função que toda requisição chama:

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

Um valor que não seja um record de textos é recusado, e um modelo também, porque os campos dele não seriam enviados como cabeçalhos.

`fetchJson` também aceita `files`, as URLs `file:` dos arquivos a [enviar](/pt/guide/photos#uploading) pelo nome do campo deles, e então envia a requisição como multipart.

## Com axios {#with-axios}

Um app Vue ou React que já chama o [axios](https://axios-http.com) mantém as chamadas dele. O Mavis Compiler lê `get`, `post`, `put`, `patch` e `delete` do axios, aguardados em uma função async, como lê o `fetchJson`: o runtime nativo envia a requisição, e o axios em si não entra no app.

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

O argumento de tipo diz o que a resposta traz, como em `get<Book[]>`. A resposta é lida pelo `data` dela: `(await api.get<Book>(url)).data`, `const { data } = await …` ou uma variável cujo `data` é lido. O `status` e os `headers` dela são recusados por enquanto. Um status fora de 2xx, uma falha de rede ou um JSON que não bate com o tipo falha onde a chamada é aguardada, como no `fetchJson`, e o `catch` recebe a mensagem.

O `axios.create` é uma `const` de um arquivo `.ts` ou do componente, com `baseURL` e `headers` escritos ali mesmo. Cada caminho é juntado ao `baseURL`, a não ser que seja uma URL absoluta. Uma chamada aceita `params`, que entram na URL como o `encodeURIComponent` os escreve, e `headers`, que se somam aos do `create`. O que `post`, `put` e `patch` enviam é um valor de um tipo declarado, como o body do `fetchJson`. Interceptors, `timeout`, `axios.request` e as outras opções são recusados por enquanto. O Dart não tem axios: ele usa o `fetchJson`.

## Carregamento, busca e pull to refresh {#loading-search-and-pull-to-refresh}

Defina um flag de carregamento em `start`. Limpe-o em `success` e `error`. Use `Progress` enquanto espera e ofereça uma `Action` ou um `Button` de nova tentativa que incremente o trigger do GET. Mantenha a requisição como filha direta da tela enquanto troca o conteúdo visível.

```vue
<Toolbar title="Books"><Action action="refresh" @click="revision++" /></Toolbar>
```

Defina `refreshable` em um GET da tela. Puxe uma superfície rolável, como uma List ou um Form nativo, para iniciar uma nova carga. O indicador de atualização acompanha a requisição até a conclusão. A ação da barra de ferramentas também funciona com mouse ou teclado. Buscas e atualizações compartilham a mesma instância da requisição. Só a resposta mais recente pode atualizar o estado ou reportar um erro. Empilhar e desempilhar uma tela de detalhe mantém a lista e a busca originais. Abrir uma nova instância da tela inicia um novo GET.

## Salvando e erros de campo {#saving-and-field-errors}

Uma escrita observa o trigger dela. Abrir uma tela, usar Back ou editar um campo ligado não envia uma escrita. Incremente o trigger a partir do envio ou de um botão. Ligue `disabled` ao estado de ocupado da escrita para evitar toques repetidos. Substituir uma escrita em andamento só controla a entrega dos callbacks dela. O servidor pode já ter processado essa escrita.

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

| Evento       | Argumentos              | Quando executa                                                                                                          |
| ------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `start`      | Nenhum                  | Antes de codificar e enviar a requisição                                                                                |
| `success`    | Nenhum                  | Depois que o binding da resposta recebe um valor decodificado, ou quando uma escrita sem binding termina com sucesso    |
| `fieldError` | Nome do campo, mensagem | Uma vez por campo com uma string, ou com a primeira string de um array de mensagens, no objeto `errors` do servidor     |
| `error`      | Mensagem                | Uma vez na falha, depois de qualquer erro de campo. Usa o `message` do servidor, ou o status HTTP quando ele não existe |

Um servidor pode responder com o status `422` e `{"message":"Check the title","errors":{"title":"Enter a book title"}}`. Limpe os erros antigos em `start`, ligue `Input.error` à mensagem correspondente e mostre o erro geral perto do formulário. React e Dart escrevem os callbacks como `onStart`, `onSuccess`, `onFieldError` e `onError`. O Vue aceita `@field-error`. [Formulários e validação](/pt/guide/forms)

## Execute o catalog {#run-the-catalog}

O exemplo Catalog inclui uma API local. A partir da raiz do repositório, execute `node examples/catalog/server.mjs`. Em outro terminal, depois de `npm ci` e `npm run build`, gere e execute o app de desktop:

```sh
node packages/compiler/dist/cli.js build examples/catalog/vue/Catalog.vue --target compose --platform desktop --app Catalog --out /tmp/mavis-catalog
cd /tmp/mavis-catalog/Catalog
./gradlew run
```

A API escuta na interface de loopback do host e mantém as mudanças em memória durante a vida do processo. Para um emulador Android ou um dispositivo Android conectado por USB, encaminhe a porta da API local e inclua o overlay de debug do exemplo. A partir da raiz do repositório, com o servidor rodando:

```sh
node packages/compiler/dist/cli.js build examples/catalog/vue/Catalog.vue --target compose --app Catalog --out /tmp/mavis-catalog-android
mkdir -p /tmp/mavis-catalog-android/Catalog/src/debug
cp -R examples/catalog/android-debug/. /tmp/mavis-catalog-android/Catalog/src/debug/
adb reverse tcp:8787 tcp:8787
cd /tmp/mavis-catalog-android/Catalog
./gradlew installDebug
adb shell am start -n com.example.catalog/.MainActivity
```

O overlay permite HTTP para `localhost` na variante de debug deste exemplo. Em um app publicado, use um endpoint HTTPS que o dispositivo consiga alcançar. Os projetos Android gerados declaram a permissão de internet e usam os padrões de segurança de transporte da plataforma. [Exemplo em Vue](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/vue/Catalog.vue) · [Exemplo em React](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/react/Catalog.tsx) · [Exemplo em Dart](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/catalog/dart/catalog.dart)
