# Compilando um app NativeScript

> Os formulários modais empilhados, os novos guards, o preparo concorrente de índices e as gravações v2 exigem a [versão candidata 0.10.0-rc.1](/pt/guide/status#rc). A versão estável é a 0.9.0.

O Mavis Compiler compila um app escrito com [NativeScript-Vue](https://nativescript-vue.org) em SwiftUI para iOS e macOS e em Compose para Android e desktop, sem reescrevê-lo. O app gerado usa a UI da plataforma diretamente e não tem runtime de JavaScript.

Um projeto cujo `package.json` depende de `nativescript-vue` é lido como um app NativeScript. Os templates dele usam os elementos do NativeScript, e o que ele importa de `nativescript-vue` é o que o Vue oferece, como `ref`, `computed` e `watch`:

```ts [src/app.ts]
import { createApp } from 'nativescript-vue'
import App from './App.vue'

createApp(App).start()
```

```vue [src/App.vue]
<script setup lang="ts">
import { ref } from 'nativescript-vue'

const title = ref('')
const tasks = ref(['Buy milk'])

function add() {
  tasks.value.push(title.value)
  title.value = ''
}
</script>

<template>
  <Frame>
    <Page>
      <ActionBar title="Tasks" />
      <GridLayout rows="auto, *" padding="16">
        <GridLayout columns="*, auto">
          <TextField v-model="title" hint="What to do" returnKeyType="done" @returnPress="add" />
          <Button col="1" text="Add" :isEnabled="title.length > 0" @tap="add" />
        </GridLayout>
        <ListView row="1" :items="tasks">
          <template #default="{ item }">
            <Label :text="item" />
          </template>
        </ListView>
      </GridLayout>
    </Page>
  </Frame>
</template>
```

```sh
npx @rafaelaugusto/mavis-compiler build src/app.ts --target swiftui --app Tasks --out build
```

## Iniciando o app {#starting-the-app}

O `app.ts` é compilado como o NativeScript o inicia: a partir do componente passado ao `createApp`, importado de um arquivo `.vue`. O `app.css` ao lado dele, na pasta que o `appPath` do `nativescript.config.ts` indica, ou em `app` quando ele não indica nenhuma, estiliza todas as views do app antes do `<style>` de cada componente.

## Elementos {#elements}

| NativeScript                                                         | No que se transforma                                                                                                                                                         |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Frame`                                                              | Uma [`Navigation`](/pt/guide/screens) que começa pela primeira `Page`                                                                                                        |
| `Page`, `actionBarHidden`                                            | Uma `Screen`, e `toolbarHidden`                                                                                                                                              |
| `ActionBar`, `ActionItem`                                            | A barra da tela com título e as ações dela; `ios.position` põe uma ação no início ou no fim, e `ios.systemIcon` ou `android.systemIcon` dá a ela uma ação padrão, como `add` |
| `StackLayout`, `orientation`                                         | Um `Stack` no eixo dele                                                                                                                                                      |
| `GridLayout`, `rows`, `columns`, `row`, `col`                        | Uma [grade](/pt/guide/layout-and-style) com colunas fixas ou proporcionais e linhas automáticas, fixas ou proporcionais                                                      |
| `TabView`, `TabViewItem`                                             | Abas com seleção numérica a partir de zero                                                                                                                                   |
| `ScrollView`, `ContentView`                                          | Um `Scroll` e um `Box`                                                                                                                                                       |
| `ListView`, `:items`, `@itemTap`                                     | Uma [`List`](/pt/guide/list-actions) com uma linha para cada item                                                                                                            |
| `Label`, `FormattedString`, `Span`                                   | Um `Text`; os `Span`s de uma `FormattedString` são escritos um depois do outro                                                                                               |
| `Button`, `@tap`                                                     | Um `Button`. Qualquer outro elemento com `@tap` é tocado por inteiro                                                                                                         |
| `TextField`, `hint`, `keyboardType`, `returnKeyType`, `@returnPress` | Um `Input` com placeholder, teclado, tecla de retorno e envio                                                                                                                |
| `TextView`                                                           | Uma `TextArea`                                                                                                                                                               |
| `Switch`, `Slider` (`minValue`, `maxValue`)                          | Um `Toggle` e um `Slider`, por `v-model`                                                                                                                                     |
| `Image`, `stretch`                                                   | Uma `Image`; `aspectFit` e `aspectFill` encaixam a imagem dentro do espaço ou o preenchem                                                                                    |
| `ActivityIndicator`, `busy`                                          | Um `Progress` que gira enquanto está ocupado                                                                                                                                 |
| `WebView`                                                            | Uma `WebView`                                                                                                                                                                |

`isEnabled` desativa um elemento enquanto for falso. Os atributos de estilo, como `margin`, `padding`, `horizontalAlignment`, `fontSize`, `color` e `textWrap`, as regras do `app.css` e as classes do `<style>` do componente, incluindo regras para um elemento, como `Label { font-size: 15 }`, e para um elemento dentro de outro, como `.card Image`, são lidos como em [layout e estilo](/pt/guide/layout-and-style). Uma mensagem sobre um elemento usa o nome com que ele foi escrito, como `maxLines is not supported on Label yet`.

Em `TextField` e `TextView`, `maxLength="500"` limita a edição a 500 unidades UTF-16. Use um inteiro positivo literal. O limite não divide um par substituto, então um emoji que ocuparia as duas últimas posições só entra se ambas estiverem livres. Em condições como `v-if="draft.length"`, zero, `NaN`, texto vazio e valores ausentes contam como falsos. Para exibir um texto padrão quando o nome estiver vazio, use `name || "Visitante"`.

## Abas {#tabs}

Use `TabView` na raiz ou como conteúdo de uma `Page`. Cada `TabViewItem` tem um título e um único filho, como um layout, uma `Page` ou um `Frame`. O índice começa em zero. Use `selectedIndex="1"` para abrir na segunda aba. Com `v-model:selectedIndex`, tocar numa aba atualiza o número e atribuir um número muda a aba visível.

```vue
<script setup lang="ts">
import { ref } from 'nativescript-vue'

const tab = ref(0)
</script>

<template>
  <TabView v-model:selectedIndex="tab">
    <TabViewItem title="Explore">
      <StackLayout>
        <Button class="primary" text="Show saved" @tap="tab = 1" />
      </StackLayout>
    </TabViewItem>
    <TabViewItem title="Saved">
      <Label text="Saved places" />
    </TabViewItem>
  </TabView>
</template>
```

```css [app.css]
TabView {
  tab-background-color: #fff;
  tab-text-color: #717171;
  selected-tab-text-color: #ff385c;
  tab-text-font-size: 12;
}
.primary {
  background: linear-gradient(to right, #e61e4d, #d70466);
  color: white;
}
```

## Navegação com vue-router-ns {#vue-router-ns}

Cada `RouterView` tem seu próprio histórico. Abra Kyoto em Explore, mude para Saved e abra Lisboa. Ao voltar para Explore, você verá Kyoto de novo. Com `backToRootOnReselect`, um segundo toque em Explore volta à primeira página da aba.

```vue
<template>
  <RouterTabs>
    <RouterTab name="explore" title="Explore">
      <RouterView name="explore" initial="/" backToRootOnReselect />
    </RouterTab>
    <RouterTab name="saved" title="Saved" :badge="2">
      <RouterView name="saved" initial="/saved" backToRootOnReselect />
    </RouterTab>
  </RouterTabs>
</template>
```

Importe `createRouter` de `vue-router-ns` em `router.ts` ou `router/index.ts` ao lado do componente raiz. Registre o roteador com `createApp(App).use(router).start()`. Declare um array estático de rotas com componentes importados ou `() => import('./Place.vue')`. Uma rota filha com `path: ':id'` dentro de `/saved` reconhece `/saved/Lisbon`. Leia `route.params.id`, `route.path` ou `route.fullPath` com `useRoute()`, ou use `props: true` e uma prop do tipo string.

- Use `useRouter()` ou importe o roteador. Chame `router.push({ name: 'place', params: { id: 'Kyoto' } })`, `replace`, `back` ou `backToRoot`. O `RouterLink` pode envolver um elemento, como em `<RouterLink to="/saved/Lisbon"><Button text="Visitar Lisboa" /></RouterLink>`.
- As ações usam a aba selecionada. Para escolher outra, passe o nome literal do `RouterView` em `frame`. No exemplo, `router.push('/saved/Porto/map', { frame: 'saved', withParents: true, clearHistory: true })` substitui o histórico de Saved pela lista, pela página de Porto e pelo mapa. Ao voltar, você verá a página de Porto.
- Use um ref de texto em `v-model:selected` ou omita o atributo para começar na primeira aba. Use `icon` para um SF Symbol, `androidIcon="sys://ic_menu_search"` para um ícone do Android e `badge` para um número ou texto. No Android, `:rail="600"` move a barra para a lateral a partir de 600 dp. Use `meta: { tabBarVisibility: 'hidden' }` para esconder a barra nessa rota e nas filhas. Uma filha pode voltar a mostrá-la com `'visible'`.

### Login antes de abrir uma página protegida

Em `examples/routes/nativescript`, toque em **My trip**. Cancele para ficar onde estava ou toque em **Continue as demo guest** para abrir a viagem. O exemplo usa um ref booleano compartilhado em `session.ts`. Um único `beforeEach` declarado no módulo pode redirecionar com base em um campo booleano de `meta` e no valor de um ref ou computed importado.

```ts
import { createRouter } from 'vue-router-ns'
import { signedIn } from './session'

export const router = createRouter({
  diagnostics: { maxEvents: 50, recording: { maxRecords: 100, maxBytes: 128 * 1024 } },
  routes: [
    { path: '/', component: () => import('./Explore.vue') },
    { path: '/login', modal: true, component: () => import('./SignIn.vue') },
    {
      path: '/trips/:id',
      meta: { requiresSession: true },
      children: [{ path: 'plan', component: () => import('./TripPage.vue') }],
    },
  ],
})

router.beforeEach((to) => {
  if (to.meta.requiresSession && !signedIn.value)
    return { path: '/login', query: { next: to.fullPath } }
})
```

A página inicial precisa ser pública e ficar fora de um modal. As filhas herdam a proteção. Quando o ref passa a ser falso, cada aba mantém o histórico anterior à primeira página protegida. O redirecionamento preserva a query e o fragmento da URL original em `next`. Na tela de login, leia `const next = route.query.next` antes de chamar `router.back()`. Depois de entrar, chame `router.push(next)` se `typeof next === 'string'`. Uma chave ausente, repetida ou escrita sem `=` fica sem valor na leitura de texto. O guard pode retornar `false` para manter a página atual. Aceita uma função local nomeada, uma função inline ou uma arrow function atribuída a uma constante. A condição pode testar primeiro a permissão e pode usar `signedIn.value === false`.

Para proteger uma rota sem usar `meta`, declare `beforeEnter` no registro. Os guards precisam usar a mesma permissão e a mesma resposta quando o acesso é negado. O exemplo abaixo impede a entrada. A função pode ser `async` se a decisão for imediata. O compilador recusa `await`, várias políticas e efeitos adicionais.

```ts
const router = createRouter({
  routes: [
    { path: '/', component: Home },
    {
      path: '/trip',
      component: Trip,
      beforeEnter: () => {
        if (!signedIn.value) return false
      },
    },
  ],
})
```

Depois de uma alteração aceita na pilha, `afterEach` pode gravar `path` ou `fullPath` em refs de texto importados de um módulo de estado. O código abaixo guarda o caminho atual e a URL anterior. Uma navegação recusada mantém os dois valores.

```ts
router.afterEach((to, from) => {
  last.value = to.path
  prior.value = from.fullPath
})
```

Use `modal: true` numa rota sem filhas para abrir um modal nativo. O exemplo também mostra como usar `ios: { detents: ['large'], grabber: true }` e `android: { sheet: { state: 'expanded', skipCollapsed: true } }` dentro de `modal`. Fechar o modal mantém o histórico da página que o abriu.

### Registros de navegação

Um componente pode usar `watch(tab, () => router.diagnostics?.checkpoint(), { flush: 'post' })` para registrar a troca de aba. Com a gravação ativa, **Trip notes → Capture navigation** lê `router.diagnostics?.recording()?.records.length`. As outras métricas disponíveis são `retainedBytes` e `droppedRecords`. O registro nativo guarda padrões de rota, nomes dos frames e quais estão selecionados. Valores de parâmetros, conteúdo da query e dados das páginas ficam de fora. Uma captura maior que o limite de bytes vira uma lacuna. Ao atingir o limite de registros ou de bytes, os registros mais antigos saem primeiro.

### Links, páginas salvas e respostas

O [exemplo Routes](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/routes/nativescript/src) registra um único esquema de URL em `router.ts`. Abra `mavisroutes://saved/Lisbon/map` para selecionar Saved e montar a pilha de páginas. Voltar mostra Lisboa. Abrir `mavisroutes://trips/Rio/plan` sem uma sessão ativa mostra a tela de login. O compilador aceita um frame fixo ou uma lista de segmentos iniciais do caminho e um frame padrão. Links malformados e rotas desconhecidas mantêm a tela atual.

O adaptador de `restore` em `history.ts` salva o histórico na versão 2 com `ApplicationSettings`. Ele usa uma chave e valida a versão, a data e os caminhos em texto. Cada frame recupera a própria pilha. O app descarta históricos vencidos, modais e páginas que exigem uma sessão ausente. A seleção da aba continua sob controle do app. Evite incluir segredos nas URLs e nos rascunhos.

Em `Place.vue`, digite uma nota de viagem e reinicie o app. A nota pertence àquela página naquela aba. Remover a página da pilha descarta a nota. O formato aceito de `usePageState` salva um ref de texto por chave e confere o tipo ao restaurá-lo. Você pode limitar o texto com `.slice(0, limite)` usando um número literal. Também é possível validar uma seleção com `destinations.some((row) => row.id === value.selection)` em um catálogo estático. Cada página pode guardar até 8 KiB. Rascunhos com objetos, migrações e funções de restauração arbitrárias ficam de fora.

Role até **Explore London**, mude de aba e volte. A mesma posição também volta ao reabrir o app. O exemplo usa o adaptador de `scroll.ts`. O compilador reconhece a estrutura dessa função e associa os três eventos da mesma instância a um único `ScrollView` vertical. Cada entrada na pilha guarda a própria posição em unidades independentes da densidade. A restauração espera que o conteúdo tenha altura suficiente. Ao remover a página da pilha, a posição é descartada.

```vue
<script setup lang="ts">
import { useTravelScroll } from './scroll'
const position = useTravelScroll()
</script>

<template>
  <ScrollView
    scrollBarIndicatorVisible="false"
    @loaded="position.measure"
    @layoutChanged="position.measure"
    @scroll="position.moved"
  >
    <StackLayout>…</StackLayout>
  </ScrollView>
</template>
```

```ts
const confirmed = await router.pushForResult<boolean>('/notes')
```

O destino pode chamar `router.back({ result: true })`. Fechar sem responder deixa o resultado vazio. A resposta pode ser um booleano, texto ou número. Um formulário também pode enviar props escalares opcionais para uma rota modal sem filhos e receber um escalar ou um objeto simples com os mesmos campos. O ref ou computed local pode ter outro nome. Em cada chamada, as props omitidas voltam ao padrão literal ou a `undefined`. Confira a resposta com `typeof` ou `!== undefined` para distinguir o cancelamento de uma resposta com `false`, zero ou texto vazio. O app mantém esses valores em memória, fora da URL e do histórico salvo. Cada chamada a `pushForResult` preserva as entradas do formulário naquela posição e aba. É possível abrir o mesmo formulário por cima dele e fechar apenas a instância interna.

Use as mesmas opções literais de apresentação em todas as chamadas de uma rota. O iOS aceita `detents: ['large']` e `detents: ['medium', 'large']` com alça opcional. O Android aceita `sheet: { state: 'expanded', skipCollapsed: true }`.

### Páginas interativas

- Um catálogo pode oferecer uma ação por `usePageActions` e uma chave de injeção compartilhada. O padrão aceito define o título pela presença de um ID na lista e permite adicioná-lo ou removê-lo. Todos os caminhos até o componente que usa a ação precisam de um provedor. Um toque longo no cartão abre a prévia com as ações. Arrastar além do limite do gesto cancela o preparo.
- A consulta a um catálogo local é síncrona, então `Deferred` mostra o conteúdo de imediato. Uma galeria pode guardar o índice em `usePageState`. Um editor pode guardar um rascunho tipado e pedir confirmação antes de voltar com alterações pendentes.
- `Utils.copyToClipboard` copia a captura que a tela de diagnóstico mostrou na última atualização. O visualizador do vue-router-ns lê a gravação v2, com eventos de navegação, pilhas lógicas, pontos de controle, seleção de aba e lacunas. Cada mudança da pilha gera um evento instantâneo. A gravação não mede fases internas de execução do JavaScript nem inspeciona a pilha do sistema.
- O layout aceita medidas a partir de `Screen.mainScreen.widthDIPs`, raios de canto individuais, trechos em negrito e indicação de seleção para acessibilidade. O adaptador de rolagem pode mudar os ícones da barra de status de claros para escuros quando o cabeçalho sai de vista. Em páginas curtas, o limite de troca vai até o último ponto de rolagem.
- Quando um registro tipado tem `title` de texto e um campo `image`, a imagem vinculada a esse campo pode usar o título como nome acessível. Use `accessibilityLabel` para fornecer uma descrição mais específica.

### Imagens compartilhadas

Coloque uma única imagem identificada dentro do link com zoom e repita a mesma etiqueta na imagem de destino. O menu e o preparo antecipado são opcionais.

```vue
<RouterLink to="/saved/Kyoto" zoom>
  <GridLayout height="180">
    <Image src="~/assets/kyoto.jpg" sharedTransitionTag="kyoto" accessibilityLabel="Kyoto" />
  </GridLayout>
</RouterLink>
```

A partir do iOS 18, o SwiftUI amplia a página a partir da imagem de origem. Versões anteriores do iOS e a opção Reduzir Movimento usam a navegação padrão. O Compose associa as imagens por destino, profundidade e etiqueta na pilha atual. A animação nativa não executa callbacks de transição em JavaScript.

Use `<Page @navigatedTo="arrive" @navigatedFrom="leave">` para executar funções locais síncronas sem argumentos quando a página aparece e desaparece. Os eventos seguem o ciclo de vida da interface nativa. Uma animação pode continuar depois de a página aparecer.

### Dados locais da rota

O exemplo declara `meta: { loaders: placeData }`. O carregador importa um catálogo estático e procura a primeira linha cuja chave de texto coincide com o parâmetro da rota. Desestruture `data` e `status` de `useRouteData(placeData)`. A busca nativa é síncrona e termina com status `success`, inclusive quando não encontra a linha e devolve dados nulos.

As telas e o catálogo já vêm no binário. `router.preload(to)` e `router.preloadData(to, placeData)` preparam índices em segundo plano. Chamadas para a mesma chave compartilham o trabalho em andamento. Cada cache limita os trabalhos pendentes por `maxEntries` e executa até `concurrency` por vez, com teto de 32. O `ttl` em milissegundos começa ao terminar a consulta. Limpar o cache descarta resultados atrasados. Se o índice ainda estiver indisponível, a navegação faz a consulta local imediatamente. A preparação dos dados exige rota pública, escopo estável e autorização pelo prefixo do caminho, como em `place-data.ts`. Carregadores de rede, recarga e políticas arbitrárias de execução ainda ficam de fora.

Para compilar o exemplo, rode os comandos na raiz do repositório depois de `npm run build`.

```sh
npm ci --ignore-scripts --prefix examples/routes/nativescript
node packages/compiler/bin/mavis-compiler.js build examples/routes/nativescript/src/app.ts --target compose --platform desktop --app Routes --out out
```

### Histórico e destinos que dependem de login

Um cabeçalho próprio pode mostrar o botão de voltar quando `(router.history.value?.entries.length ?? 0) > 1`. Em uma linha de `GridLayout` com `columns="44, *, 44"`, coloque um botão com `v-if` em cada coluna lateral. O título mantém a posição quando os botões desaparecem.

Use `useBackHistoryMenu({ title, cancelTitle, label })` e uma função que chama `menu.show(event.object as View)`. Um toque pode abrir o menu. Para oferecer o menu no toque longo, combine `@longPress="showHistory"` com `@tap="!menu.active.value && router.back()"`. O menu lista as páginas anteriores da aba selecionada, da mais recente para a mais antiga. Os títulos podem vir de comparações de caminho ou sufixo com textos fixos, seguidas de um texto padrão ou de uma busca no catálogo pelo parâmetro da rota.

O compilador também reconhece uma forma específica de função compartilhada que escolhe entre duas pilhas pelo prefixo do caminho. Ela abre o destino com as páginas anteriores ou suspende o pedido enquanto aguarda o resultado booleano do login. A retomada exige a mesma identidade de sessão, autorização válida, a aba original selecionada e um pedido dentro do prazo. O motivo do login fica apenas na memória. A função deve processar um pedido por vez, cancelar o pedido pendente no `finally` e tratar as falhas localmente. O adaptador aceita a notificação e o alerta de erro dessa função. Outros usos de intenções e de `Dialogs` continuam fora desse suporte.

### Filtros em um catálogo local

Para chaves de texto, `new Map(rows.map(row => [row.id, row]))` guarda o último registro de cada ID. A consulta abaixo mantém a ordem dos IDs pedidos, inclusive repetições, e pula registros ausentes.

```ts
const byId = new Map(rows.map((row) => [row.id, row]))
return ids.flatMap((id) => {
  const row = byId.get(id)
  return row ? [row] : []
})
```

Para manter apenas a primeira ocorrência de cada texto, use `[...new Set(ids)]`. Uma função local de busca pode normalizar o texto com `value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()`. O compilador reconhece essas expressões específicas. Expressões regulares arbitrárias e coleções mutáveis do JavaScript ficam fora desse conjunto.

Em `<Image :src="row.image" />`, um catálogo estático cujo campo de imagem contém apenas caminhos locais com `~/` fornece a lista de imagens que o compilador deve empacotar. Caminhos repetidos compartilham um único arquivo.

## Fontes e imagens do app {#app-assets}

Coloque os arquivos `.ttf` ou `.otf` na pasta `fonts` dentro de `appPath`. Para `appPath: 'src'`, uma fonte em `src/fonts/TravelIcons-Regular.otf` pode ser usada com `font-family: 'Travel Icons', 'TravelIcons-Regular'`. A busca segue a ordem da lista e aceita o nome da família, o nome completo, o nome PostScript ou o nome do arquivo. Entre as variantes da mesma família, o compilador escolhe o peso mais próximo do `font-weight` estático. Ele inclui cada arquivo usado uma vez e indica um erro se nenhum nome corresponder.

Em `<Image src="~/assets/cover.jpg" alt="Capa" />`, o `~/` aponta para a mesma pasta do app, mesmo quando o componente está em uma subpasta. O `id` de um `Label` vira um identificador de acessibilidade no SwiftUI e uma `testTag` no Compose. O texto falado continua independente.

## Listas {#lists}

O template de um `ListView` recebe `{ item, index }` para cada um dos `items`, e o que responde ao `@itemTap` recebe o mesmo em `$event`:

```vue
<ListView :items="expenses" @itemTap="$navigateTo(Detail, { props: { expense: $event.item } })">
  <template #default="{ item }">
    <Label :text="item.title" />
  </template>
</ListView>
```

Uma `List` mantém cada linha enquanto os itens mudam, então os itens são textos ou números, ou objetos com um campo `id` de um dos dois. Uma função passada ao `@itemTap` pelo nome não recebe nada: chame-a com o que ela precisa, como `@itemTap="open($event.item)"`.

## Indo de uma página para outra {#going-from-page-to-page}

O `$navigateTo` abre a página de um componente sobre as outras no `Frame`, com as props dela, e o `$navigateBack` tira a página do topo. Os dois são escritos num template, ou importados de `nativescript-vue` num script:

```vue [src/Detail.vue]
<script setup lang="ts">
import { $navigateBack, $navigateTo } from 'nativescript-vue'
import Editor from './Editor.vue'
import type { Expense } from './models'

const props = defineProps<{ expense: Expense }>()

function edit() {
  $navigateTo(Editor, { props: { expense: props.expense } })
}
</script>

<template>
  <Page>
    <ActionBar :title="expense.title">
      <ActionItem text="Edit" ios.position="right" @tap="edit" />
    </ActionBar>
    <Button text="Done" @tap="$navigateBack()" />
  </Page>
</template>
```

As props são conferidas com as que o componente declara, e uma que ele precisa e não recebe é recusada. O `Frame` é a raiz do app e guarda a página com que ele começa. Voltar pelo botão da barra, ou deslizando, tira a página como o `$navigateBack` faz.

## ApplicationSettings {#applicationsettings}

O que o `ApplicationSettings` do `@nativescript/core` guarda fica [guardado no aparelho](/pt/guide/storage), pela chave dele, e é lido de novo quando o app abre:

```ts
import { ApplicationSettings } from '@nativescript/core'

const name = ref(ApplicationSettings.getString('name', ''))

function save() {
  ApplicationSettings.setString('name', name.value)
}
```

`getString`, `getNumber` e `getBoolean`, com ou sem valor padrão, `setString`, `setNumber` e `setBoolean`, `hasKey` e `remove` são lidos, assim como as funções importadas de `@nativescript/core/application-settings`. Use como chave uma string literal ou uma `const` inicializada com ela. Mantenha o mesmo tipo em todas as leituras e gravações dessa chave. Uma view que lê uma chave é desenhada de novo quando ela muda.

Um store pode conferir se o valor salvo está na lista de opções antes de inicializar um ref. As constantes deste exemplo entram no cálculo do valor inicial. Para salvar uma mudança, chame `ApplicationSettings.setString` na ação que altera o ref.

```ts
const key = 'recent.tab'
const tabs = ['home', 'saved', 'settings']
const restored = ApplicationSettings.getString(key, 'home')
export const current = ref(tabs.includes(restored) ? restored : 'home')
```

### Restaurar e salvar um ref em um módulo TypeScript

O store executa a inicialização uma vez. Um `watch` no nível do módulo pode gravar um ref em `ApplicationSettings` quando você substitui o valor. Por exemplo, `saved.value = [...saved.value, id]` salva a nova lista. Outras páginas que importam o store compartilham a lista e o código que faz a gravação.

```ts [src/saved.ts]
import { ref, watch } from 'nativescript-vue'
import { ApplicationSettings } from '@nativescript/core'

function loadSaved(): string[] {
  try {
    const value: unknown = JSON.parse(ApplicationSettings.getString('saved', '[]'))
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
  } catch {
    return []
  }
}

export const saved = ref(loadSaved())
watch(saved, (ids) => ApplicationSettings.setString('saved', JSON.stringify(ids)))
```

Guarde o resultado de `JSON.parse` em uma `const` local dentro de um `try` com `catch`. Confira o tipo de cada campo com `typeof`, `Number.isFinite` ou `Number.isInteger` antes de usá-lo. Para uma lista de textos, confirme que o valor é um array e filtre primeiro pelo tipo. Com `Object.fromEntries(Object.entries(value).filter(...)) as Record<string, T>`, cada entrada é decodificada separadamente. O store descarta as entradas que falham na decodificação ou no filtro. Um `.slice(-n)` depois do filtro mantém as últimas `n` entradas aceitas.

O `watch` recebe um ref declarado no mesmo módulo e uma função com uma única chamada de gravação. Passe o parâmetro da função diretamente para `setBoolean`, `setNumber` ou `setString`, ou use `JSON.stringify` com `setString`. O código gerado atualiza o valor na atribuição. Você pode especificar `{ flush: 'sync' }`. Observação profunda, funções de gravação arbitrárias, conversões de tipo genéricas e leituras de JSON sem validação continuam sem suporte.

Para atualizar um registro com limite de tamanho, retire a chave anterior, acrescente o novo par e mantenha os últimos itens. A comparação e o novo par precisam usar o mesmo identificador. Os limites são inteiros positivos literais. Este exemplo mantém até 12 conversas com até 30 mensagens cada.

```ts
const messages = ref<Record<string, string[]>>({})

function send(id: string, text: string) {
  messages.value = Object.fromEntries(
    [
      ...Object.entries(messages.value).filter(([key]) => key !== id),
      [id, [...(messages.value[id] ?? []), text].slice(-30)],
    ].slice(-12),
  )
}
```

## O que ainda não tem suporte {#what-is-not-supported-yet}

O `$showModal`, as opções do `$navigateTo` além de `props`, como `transition`, `clearHistory` e `frame`, os outros módulos do `@nativescript/core`, como chamadas avulsas a `Dialogs`, `Http` e usos de `Utils` e `Screen` além dos casos acima, o `ApplicationSettings.clear`, `WrapLayout`, `FlexboxLayout`, `DockLayout`, `AbsoluteLayout`, `SegmentedBar`, `ListPicker`, `SearchBar`, o `DatePicker` e o `TimePicker` do NativeScript, um `Progress` com valor, estilos de `Span` além do peso de fonte aceito, `visibility`, regras com `>`, `+` ou `~`, chamadas às APIs do iOS e do Android e plugins são recusados. Um alerta é mostrado com um [`<Alert>`](/pt/guide/native-components) na `Page`. Uma view ou função que precisa das APIs de uma plataforma pode ser escrita em [Swift e Kotlin](/pt/guide/native-code).
