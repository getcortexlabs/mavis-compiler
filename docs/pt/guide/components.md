---
title: 'Componentes'
description: 'Props viram constantes da view, eventos viram closures, e um import vira uma view dentro de outra.'
---

# Componentes

Um componente mostra outro importando o arquivo dele. O que ele entrega a esse outro são props, e o que ele ouve de volta são eventos:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  position: number
  title: string
  done: boolean
}>()
const emit = defineEmits<{
  toggle: [done: boolean]
  rename: [title: string]
  remove: []
}>()

const isEditing = ref(false)
const draft = ref('')

function save() {
  isEditing.value = false
  if (draft.value !== props.title) emit('rename', draft.value)
}
</script>
```

```swift
struct ChecklistItem: View {
    let position: Int
    let title: String
    let done: Bool
    var onToggle: (Bool) -> Void = { _ in }
    var onRename: (String) -> Void = { _ in }
    var onRemove: () -> Void = {}

    @State private var isEditing: Bool = false
    @State private var draft: String = ""

    private func save() {
        isEditing = false
        if draft != title {
            onRename(draft)
        }
    }
}
```

## Props e eventos {#props-and-events}

Uma prop é uma constante da view. Um evento é uma closure que não faz nada até que uma seja informada, como um evento que ninguém escuta. O componente que importa `ChecklistItem.vue` informa as duas coisas:

```vue
<ChecklistItem
  v-for="(item, index) in items"
  :key="item.id"
  :position="index + 1"
  :title="item.title"
  :done="item.done"
  @toggle="item.done = $event"
  @rename="(title) => rename(item, title)"
  @remove="remove(item)"
/>
```

```swift
ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
    ChecklistItem(
        position: index + 1,
        title: item.title,
        done: item.done,
        onToggle: { done in
            item.done = done
        },
        onRename: { title in
            rename(item, title)
        },
        onRemove: {
            remove(item)
        }
    )
}
```

Um handler pode ser instruções, uma função escrita no próprio lugar ou o nome de uma função do script. Em instruções, `$event` é o primeiro valor do evento, com o nome que o componente deu a ele, ou `event` quando um `v-for` já usa esse nome. O TypeScript confere o que é informado com o que o componente declara: uma prop do tipo errado, ou um handler que recebe uma string no lugar de um número, é um erro na linha dele.

## Imports {#imports}

O `build` segue os imports, então só `Checklist.vue` já traz `ChecklistItem.vue` junto. Compile os componentes de um app juntos: `position` é um `Int` porque todo `:position` informado é um, e o que `toggle` entrega é tipado por todo `emit`.

Os componentes e os arquivos dos tipos deles podem ficar em qualquer pasta. Um import é relativo, como em `./ChecklistItem.vue`, ou passa por um alias do `tsconfig.json` mais próximo da entrada, como em `@/components/ChecklistItem.vue` com `"paths": { "@/*": ["./src/*"] }`. O `extends` desse arquivo é seguido, e o `baseUrl` que ele define é usado. Quando ele só lista `references`, como os templates do Vite e do `create-vue` o escrevem, os aliases vêm do primeiro projeto referenciado que declara algum, como o `tsconfig.app.json`. Um alias que o Vite declara só no `vite.config.ts` também precisa ser declarado no `tsconfig.json`, como os templates do Vite já fazem para os editores.

Os arquivos gerados são agrupados pelo que são, não pelas pastas do código-fonte, e uma view é um tipo com o nome do componente dela. Dois componentes ainda podem ter o mesmo nome de arquivo. Cada um então recebe o nome da pasta mais próxima que os diferencia, e todos os outros componentes mantêm o nome:

| Fonte                                       | Tipo em Swift e Kotlin |
| ------------------------------------------- | ---------------------- |
| `src/features/tasks/components/TaskRow.vue` | `TasksTaskRow`         |
| `src/features/notes/components/TaskRow.vue` | `NotesTaskRow`         |
| `src/components/Header.vue`                 | `Header`               |

Quando nenhuma pasta sozinha os diferencia, como em `a/x/Row.vue`, `a/y/Row.vue` e `b/x/Row.vue`, o caminho inteiro de pastas é usado: `AXRow`, `AYRow` e `BXRow`. Os nomes dependem só dos arquivos que um build alcança, então continuam os mesmos de um build para o outro enquanto esses arquivos ficarem onde estão. Um nome que ainda colidiria com o de outro componente é recusado. No Dart, duas classes com o mesmo nome são diferenciadas da mesma forma, pelas pastas dos arquivos delas, e uma delas é importada com um prefixo, como em `import 'notes/task_row.dart' as notes;`.

## Valores padrão {#defaults}

Uma prop com valor padrão pode ser omitida. O Vue escreve o valor padrão de duas formas, e as duas compilam:

```vue
<script setup lang="ts">
const { step = 1, label = 'Count' } = defineProps<{ step?: number; label?: string }>()
</script>
```

```vue
<script setup lang="ts">
const props = withDefaults(defineProps<{ rate?: number; marks?: string[] }>(), {
  rate: 1,
  marks: () => ['*', '*'],
})
</script>
```

```swift
var step: Int = 1
var label: String = "Count"
var rate: Double = 1.0
var marks: [String] = ["*", "*"]
```

```kotlin
step: Long = 1L,
label: String = "Count",
rate: Double = 1.0,
marks: List<String> = listOf<String>("*", "*"),
```

Uma prop desestruturada é lida pelo nome dela, no script e no template. Um valor padrão é um literal ou um array de literais. O Vue pede que o padrão de um array em `withDefaults` seja uma função que o devolve. O valor padrão conta quando um número é tipado: `rate` é um `Double` porque um componente informa `1.5` para ela, e `step` continua um `Int` porque `1` e todo `:step` informado são inteiros.

Um valor padrão que lê qualquer coisa, um valor padrão de objeto e uma prop desestruturada renomeada são recusados. Uma prop opcional sem valor padrão [pode faltar](/pt/guide/optionals).

## v-model em um componente {#v-model-on-a-component}

`defineModel` declara uma prop que o componente atribui. O pai dá a ela um lugar com `v-model`, ou com `v-model:name` para um modelo nomeado:

```vue
<!-- Counter.vue -->
<script setup lang="ts">
const count = defineModel<number>({ required: true })
const { step = 1 } = defineProps<{ step?: number }>()

function decrement() {
  if (count.value - step >= 0) count.value -= step
}
</script>

<!-- Booking.vue -->
<Counter v-model="nights" :step="7" />
<NameField v-model:name="stay.guest" />
```

```swift
struct Counter: View {
    @Binding var modelValue: Int
    var step: Int = 1

    private func decrement() {
        if modelValue - step >= 0 {
            modelValue -= step
        }
    }
}

Counter(modelValue: $nights, step: 7)
NameField(name: $stay.guest)
```

```kotlin
@Composable
fun Counter(
    modelValue: Long,
    onModelValueChange: (Long) -> Unit,
    step: Long = 1L,
)
```

O lugar é um ref, um campo de um ref ou de um objeto reativo, ou um modelo do pai. Atribuir o modelo o atribui lá, e um `watch` ou um `computed` no filho vê o valor que o pai guarda. No Compose, o pai entrega o valor e uma função que atribui o lugar dele. Um número tem o mesmo tipo dos dois lados: um filho que divide o modelo ao meio faz o ref do pai virar um `Double`.

O Vue só entrega o novo valor ao filho quando o pai já o guarda, então uma leitura logo depois de uma atribuição ainda vê o valor antigo. Essa leitura é recusada: guarde o novo valor em uma variável. Informar `:modelValue` e `@update:modelValue` à mão, um modelo com `default`, modificadores, e `push` ou `splice` em um modelo são recusados.

## reactive {#reactive}

`reactive` guarda um objeto que o script lê e escreve pelos campos dele, sem `.value`:

```vue
<script setup lang="ts">
import { reactive } from 'vue'

const stay = reactive({ guest: 'Ana', guests: 2, breakfast: true })

function reset() {
  stay.guests = 1
}
</script>
```

```swift
@State private var stay: Stay = Stay(guest: "Ana", guests: 2, breakfast: true)
```

Ele compila como um `ref` do mesmo objeto compila. `reactive` de um array ou de qualquer outro valor, um `reactive` declarado com `let` e observar o objeto inteiro são recusados.

## Slots {#slots}

Um componente mostra o que recebe com `<slot />`. Um slot nomeado é `<slot name="footer" />`. O que fica entre as tags de um slot é o fallback dele, que aparece quando nada é informado para ele:

```vue
<template>
  <Column class="panel" spacing="8">
    <Text class="title" :text="title" />
    <slot />
    <Row spacing="8">
      <slot name="footer">
        <Text text="Nothing to do" />
      </slot>
    </Row>
  </Column>
</template>
```

O componente que o mostra coloca views entre as tags dele, e as views de um slot nomeado em um `<template #footer>`. Essas views pertencem a esse componente: elas leem o estado dele e chamam as funções dele.

```vue
<Panel title="Tasks">
  <Row v-for="task in tasks" :key="task.id" spacing="8">
    <Toggle v-model="task.done" />
    <Text :text="task.title" />
  </Row>
  <template #footer>
    <Button text="Clear done" @click="clear()" />
  </template>
</Panel>
```

No SwiftUI, cada slot é um tipo sobre o qual a view é genérica, construído por uma closure `@ViewBuilder`, como nos próprios contêineres do SwiftUI. Um slot com fallback é opcional. Onde um slot é omitido, uma extension oferece um initializer sem ele:

```swift
struct Panel<Content: View, Footer: View>: View {
    let title: String
    let content: Content
    let footer: Footer?

    init(title: String, @ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer) {
        self.title = title
        self.content = content()
        self.footer = footer()
    }
}

extension Panel where Footer == EmptyView {
    init(title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
        self.footer = nil
    }
}
```

```swift
Panel(title: "Tasks") {
    ForEach(tasks, id: \.id) { task in
        HStack(spacing: 8) {
            Toggle(isOn: Bindable(task).done) {}
                .labelsHidden()
            Text(verbatim: task.title)
                .lineLimit(1)
        }
    }
} footer: {
    Button {
        clear()
    } label: {
        Text(verbatim: "Clear done")
    }
}
```

No Compose, cada slot é uma lambda composable. A padrão vem por último, para poder ficar depois da chamada. Um slot com fallback é `null` até ser informado:

```kotlin
@Composable
fun Panel(
    title: String,
    __mvModifier: Modifier = Modifier,
    footer: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
)
```

O que é informado a um slot é disposto no espaço que o slot tem, como se estivesse escrito ali. Em um `Row`, um `Text` tem a largura das palavras dele. No Compose, a lambda executa no `ColumnScope`, `RowScope` ou `BoxScope` do layout ao redor do slot quando o que é informado se alinha ali.

Um slot pode estar sob um `v-if` ou um `v-for`, e um componente pode mostrá-lo mais de uma vez no mesmo tipo de lugar. Cada lugar tem a própria cópia do que é informado, como no Vue. Um componente também pode repassar um slot próprio a um componente que ele mostra.

### Slots com escopo {#scoped-slots}

Um slot pode entregar valores ao que é informado a ele, como faz `<slot name="row" :task="task" :position="index" />`. O que o componente que o mostra informa a esse slot os recebe por nome, em `<template #row="{ task, position }">`, ou em `v-slot="{ label }"` na tag do slot padrão. Um valor pode ser renomeado, como em `{ task: item }`. Eles são lidos como um `v-for` lê o item dele:

```vue
<!-- TaskList.vue -->
<template>
  <Column>
    <template v-for="(task, index) in tasks" :key="task.id">
      <slot name="row" :task="task" :position="index">
        <Text :text="task.title" />
      </slot>
    </template>
  </Column>
</template>

<!-- App.vue -->
<TaskList :tasks="tasks">
  <template #row="{ task, position }">
    <Row>
      <Text>{{ position + 1 }}. {{ task.title }}</Text>
      <Button @click="toggle(task.id)">Done</Button>
    </Row>
  </template>
</TaskList>
```

O slot então é uma função do que ele entrega. O SwiftUI guarda a closure, `let row: ((Task, Int) -> Row)?`, e a chama onde o slot está: `row(task, index)`. O Compose recebe `row: (@Composable (Task, Long) -> Unit)? = null`. Todo `<slot>` de um mesmo nome entrega os mesmos valores, dos mesmos tipos.

Estes casos são recusados:

- Um slot que recebe o que um slot entrega tomado por inteiro, como `#row="props"`, ou com um valor padrão ou o resto, como `{ item = fallback }` e `{ ...rest }`. `$slots`, `useSlots()` e `defineSlots()` também são recusados.
- Um slot nomeado por uma expressão, e um `<template #name>` sob `v-if` ou `v-for`.
- Um slot que não está entre os filhos de um `Column`, um `Row`, um `Stack`, um `Box`, um `Grid` sem linhas ou colunas, ou um `Pressable`. Isso inclui um slot na raiz do componente dele, e um slot em um componente cuja raiz é uma `Screen`, uma `Navigation` ou `Tabs`.
- Um slot mostrado em dois tipos de lugar, como em um `Column` e em um `Row`: o que é informado a ele é disposto uma só vez.
- O que pode não mostrar nada, como um `v-for` ou um `v-if` sem `v-else`, informado a um slot com fallback. O Vue mostraria o fallback nesse caso.
- O que mostra de novo o componente ao qual é informado.
- Um layout que tem só o tamanho do que guarda, quando parte do que é informado ao slot dele o preenche e parte não.

## O que uma prop pode ser {#what-a-prop-can-be}

Props e eventos são declarados com os tipos deles. Um objeto é uma prop, ou o valor de um evento, quando a interface dele está em [um arquivo que os dois componentes importam](/pt/guide/objects-and-functions). Um `watchEffect` que dispara um evento é recusado: ele o dispararia de novo sempre que qualquer coisa que ele possa ler mudasse, o que acontece mais vezes do que no Vue. Um `watch` o dispara exatamente quando a fonte dele muda.
