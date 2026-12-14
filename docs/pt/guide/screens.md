# Telas e barras de ferramentas

`Navigation` contém a `Screen` raiz. Uma tela aceita uma `Toolbar` e um elemento de conteúdo. Cada `Action` recebe um título ou uma ação semântica, um posicionamento `start` ou `end` e um handler de clique. Condições do Vue podem mostrar ações diferentes conforme a tela muda.

```vue
<Navigation>
  <Screen>
    <Toolbar title="Expenses" large-title>
      <Action v-if="isAdding" action="close" placement="start" @click="close" />
      <Action v-if="isAdding" text="Save" placement="end" @click="save" />
      <Action v-else action="add" placement="end" @click="isAdding = true" />
    </Toolbar>
    <Scroll>
      <Column><Text>Expenses</Text></Column>
    </Scroll>
  </Screen>
</Navigation>
```

`Icon` recebe um nome semântico, largura e altura. Os nomes disponíveis são `add`, `close`, `check-circle`, `circle`, `bookmark`, `edit` e `star`. O SwiftUI os mapeia para SF Symbols e o Compose desenha o vetor correspondente. Uma ação da barra de ferramentas também pode exibir texto nas plataformas sem um gráfico correspondente.

## Abrindo uma tela de detalhe {#opening-a-detail-screen}

Ligue `Navigation` a uma lista. O primeiro filho é a tela inicial. Adicionar um valor empilha uma tela, que [desliza para dentro](/pt/guide/transitions#screens). Voltar remove a última entrada e revela a tela anterior com seu estado local e sua posição de rolagem. Para um único tipo de detalhe, o caminho pode ser uma lista de IDs em string ou numéricos.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
const path = ref<number[]>([])
</script>

<template>
  <Navigation v-model="path">
    <Screen>
      <Toolbar title="Expenses" />
      <Button @click="path.push(2)">Open Groceries</Button>
    </Screen>
    <Screen v-for="id in path" :key="id">
      <Toolbar title="Expense details" />
      <Text>Expense {{ id }}</Text>
    </Screen>
  </Navigation>
</template>
```

```tsx [React]
import { useState } from 'react'
import { Button, Navigation, Screen, Text, Toolbar } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Expenses() {
  const [path, setPath] = useState<number[]>([])
  return (
    <Navigation path={path} onChange={setPath}>
      <Screen>
        <Toolbar title="Expenses" />
        <Button onClick={() => setPath((previous) => [...previous, 2])}>Open Groceries</Button>
      </Screen>
      {path.map((id) => (
        <Screen key={id}>
          <Toolbar title="Expense details" />
          <Text>Expense {id}</Text>
        </Screen>
      ))}
    </Navigation>
  )
}
```

```dart [Dart]
import 'package:mavis_compiler/mavis_compiler.dart';

class Expenses extends Component {
  List<int> path = [];

  @override
  View build() => Navigation<int>(
    path: path,
    onChange: (next) => path = next,
    children: [
      Screen(children: [
        Toolbar(title: 'Expenses'),
        Button('Open Groceries', onClick: () => path.add(2)),
      ]),
      for (final id in path)
        Screen(key: id, children: [
          Toolbar(title: 'Expense details'),
          Text('Expense $id'),
        ]),
    ],
  );
}
```

:::

O SwiftUI usa `NavigationStack(path:)` e o controle Voltar do sistema no iOS e no macOS. O Compose fornece um botão Voltar, trata o Voltar do sistema Android e aceita Escape no desktop. Durante a edição de texto, o Android pode usar o Voltar para fechar o teclado e sair da edição antes de remover a tela da pilha. O botão Voltar da barra de ferramentas vai direto para a tela anterior.

## Com vue-router {#with-vue-router}

Um app escrito com [vue-router](https://router.vuejs.org) mantém suas rotas. `<RouterView />` é uma `Navigation` que começa com a tela de `/`, e cada `router.push` abre a tela da rota que o caminho dele corresponde:

```ts [router/index.ts]
import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ProfileView from '../views/ProfileView.vue'

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/profile/:id', component: ProfileView, props: true },
    { path: '/about', component: () => import('../views/AboutView.vue') },
  ],
})
```

```vue [views/HomeView.vue]
<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<template>
  <Screen>
    <Toolbar title="Home" />
    <Button text="Open Ana" @click="router.push('/profile/7')" />
  </Screen>
</template>
```

```vue [views/ProfileView.vue]
<script setup lang="ts">
const props = defineProps<{ id: string }>()
</script>

<template>
  <Screen>
    <Toolbar title="Profile" />
    <Text :text="'Profile ' + props.id" />
  </Screen>
</template>
```

As rotas são as do `createRouter` em `router.ts` ou `router/index.ts`, ao lado do componente que mostra `<RouterView />`, que é a raiz dele. O componente de cada rota tem `Screen` como raiz, e uma rota com `props: true` entrega a ele os params do caminho como props de texto. Uma rota lazy, `() => import('./AboutView.vue')`, é mostrada como qualquer outra.

| vue-router             | O que faz                                                              |
| ---------------------- | ---------------------------------------------------------------------- |
| `router.push(path)`    | Abre a tela do caminho, sobre as outras                                |
| `router.replace(path)` | Coloca a tela do caminho no lugar da que está no topo                  |
| `router.back()`        | Remove a tela do topo, como o botão Voltar e o gesto de deslizar fazem |

`push` e `replace` também aceitam um lugar: `{ path: '/about' }`, ou `{ name: 'profile', params: { id } }`, que escreve os params no caminho da rota com aquele `name`. `<RouterLink to="/about">About</RouterLink>` é um botão que abre o lugar dele, e `replace` faz ele tomar o lugar da tela do topo. `to` é um caminho ou um lugar, como em `:to="{ name: 'profile', params: { id: person.id } }"`, e o texto dele fica entre as tags.

Uma tela lê os params do caminho dela como props quando a rota tem `props: true`, ou por `useRoute()`:

```vue [views/ProfileView.vue]
<script setup lang="ts">
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <Screen>
    <Text :text="'Profile ' + route.params.id" />
  </Screen>
</template>
```

Cada `route.params.id` que o script ou o template lê é uma prop de texto que o roteador entrega à tela. O caminho é uma store própria, `RouterStore`. Um caminho que nenhuma rota corresponde abre a tela de `/`. A query, o hash e os outros campos de `useRoute()`, rotas aninhadas, redirecionamentos e guards ainda não têm suporte. Instale o `vue-router` no projeto, para que os tipos dele estejam lá.

## Com React Router {#with-react-router}

Um app escrito com [React Router](https://reactrouter.com) também mantém suas rotas. `<RouterProvider router={router} />` mostra as rotas do `createBrowserRouter` em `router.tsx` ou `router/index.tsx`, ao lado do componente que o mostra, que é a raiz dele:

```tsx [router.tsx]
import { createBrowserRouter } from 'react-router'
import Home from './screens/Home'
import Profile from './screens/Profile'

export const router = createBrowserRouter([
  { path: '/', element: <Home /> },
  { path: '/profile/:id', Component: Profile },
])
```

```tsx [screens/Profile.tsx]
import { useNavigate, useParams } from 'react-router'
import { Button, Screen, Text, Toolbar } from '@rafaelaugusto/mavis-compiler-react/ui'

export default function Profile() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <Screen>
      <Toolbar title="Profile" />
      <Text>{'Profile ' + id}</Text>
      <Button onClick={() => navigate(-1)}>Go back</Button>
    </Screen>
  )
}
```

`navigate(path)` abre a tela de um caminho, `navigate(path, { replace: true })` a coloca no lugar da que está no topo e `navigate(-1)` volta. Uma tela separa os params do caminho com `useParams`, que viram props de texto que a rota entrega a ela. `react-router-dom` é lido como `react-router`. `useLocation`, rotas aninhadas, loaders, actions e `Link` ainda não têm suporte.

## Com React Navigation {#with-react-navigation}

Um native stack do [React Navigation](https://reactnavigation.org) também é uma `Navigation`. A primeira tela dele, ou a que `initialRouteName` nomeia, é a que ele mostra primeiro, e cada tela recebe os params que o tipo de params dela declara:

```ts [types.ts]
export type RootStackParamList = { Home: undefined; Profile: { id: string } }
```

```tsx [App.tsx]
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import Home from './screens/Home'
import Profile from './screens/Profile'
import type { RootStackParamList } from './types'

const Stack = createNativeStackNavigator<RootStackParamList>()

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home">
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Profile" component={Profile} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
```

```tsx [screens/Home.tsx]
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Button, Screen } from '@rafaelaugusto/mavis-compiler-react/ui'
import type { RootStackParamList } from '../types'

export default function Home({ navigation }: NativeStackScreenProps<RootStackParamList, 'Home'>) {
  return (
    <Screen>
      <Button onClick={() => navigation.navigate('Profile', { id: '7' })}>Open Ana</Button>
    </Screen>
  )
}
```

Uma tela recebe `navigation` e `route` como props, ou por `useNavigation()` e `useRoute()`. `navigate` e `push` abrem uma tela sobre as outras, `replace` a coloca no lugar da tela do topo, `goBack` e `pop` tiram a tela do topo, e `popToTop` volta para a primeira. Cada `route.params.id` que uma tela lê é uma prop que o stack entrega a ela. Por enquanto um param é texto, e `navigation` recebe os params escritos ali mesmo, tipados pelo tipo de params dela, como em `useNavigation<NativeStackNavigationProp<RootStackParamList>>()`. As views de uma tela são as do Mavis Compiler, com `Screen` na raiz e uma `Toolbar` para o título. As `options` de uma tela, tabs e drawers, navigators aninhados e os outros hooks ainda não têm suporte.

## Escolhendo entre componentes de tela {#choosing-between-screen-components}

Use um modelo de rota quando entradas diferentes devem abrir telas diferentes. No Expenses, cada entrada guarda o nome de uma tela e um `Expense` tipado. Selecionar uma linha adiciona uma entrada de detalhe. Escolher **Edit amount** na tela de detalhe adiciona uma entrada de edição para essa despesa.

`ExpenseRoute` é um modelo comum. Em TypeScript, o campo `screen` aceita `'detail' | 'edit'`. A classe Dart usa uma `String` para a mesma escolha. O campo `expense` nas três versões tem o tipo `Expense`.

| Frontend | Declare o caminho                                      | Empilhe uma rota                            |
| -------- | ------------------------------------------------------ | ------------------------------------------- |
| Vue      | `const path = ref<ExpenseRoute[]>([])`                 | `path.value.push(route)`                    |
| React    | `const [path, setPath] = useState<ExpenseRoute[]>([])` | `setPath(previous => [...previous, route])` |
| Dart     | `List<ExpenseRoute> path = [];`                        | `path.add(route);`                          |

A declaração dos destinos vem logo depois da tela inicial, dentro de `Navigation`. Cada ramo pode renderizar uma `Screen` inline ou importar um componente que tenha `Screen` como raiz. As props e os eventos dele são checados como os de qualquer outro componente. A tela inicial também pode ser um componente de tela importado.

::: code-group

```vue [Vue]
<template v-for="route in path">
  <ExpenseDetail
    v-if="route.screen === 'detail'"
    :expense-id="route.expense.id"
    :expenses="expenses"
    @edit="(expense) => showExpense('edit', expense)"
    @pay="pay"
  />
  <ExpenseEditor
    v-else
    :original-amount="route.expense.amount"
    @save="(value) => saveAmount(route.expense, value)"
    @cancel="goBack"
  />
</template>
```

```tsx [React]
{
  path.map((route) =>
    route.screen === 'detail' ? (
      <ExpenseDetail
        expenseId={route.expense.id}
        expenses={expenses}
        onEdit={(expense) => showExpense('edit', expense)}
        onPay={(expense) => setPaid(expense.id, true)}
      />
    ) : (
      <ExpenseEditor
        originalAmount={route.expense.amount}
        onSave={(value) => saveAmount(route, value)}
        onCancel={() => dismiss(route)}
      />
    ),
  )
}
```

```dart [Dart]
for (final route in path)
  if (route.screen == 'detail')
    ExpenseDetail(
      expenseId: route.expense.id,
      expenses: expenses,
      onEdit: (expense) => showExpense('edit', expense),
      onPay: (expense) => expense.isPaid = true,
    )
  else
    ExpenseEditor(
      originalAmount: route.expense.amount,
      onSave: (value) => saveAmount(route.expense, value),
      onCancel: goBack,
    ),
```

:::

Cada entrada do caminho deve produzir exatamente uma tela. Termine uma declaração condicional com um fallback. Em um caminho de modelos, a pilha usa a identidade do objeto da rota, então alterar um campo da despesa mantém a tela dela na pilha. Adicione uma rota nova ao abrir outra tela.

O editor é dono do próprio rascunho. Salvar envia o valor ao pai e remove a entrada do editor. Cancelar e o Voltar nativo descartam o rascunho. Voltar da tela de detalhe retorna à lista filtrada com os totais atuais. [Exemplos completos em Vue, React e Dart](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/expenses)

Um destino com seu próprio controle de Voltar acessível pode definir `back-button-hidden` no Vue, `backButtonHidden` no React ou `backButtonHidden: true` no Dart. O Relay o usa na sua conversa, mantendo o caminho de navegação e o Voltar do sistema Android.
