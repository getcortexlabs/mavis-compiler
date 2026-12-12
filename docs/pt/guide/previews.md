---
title: 'Previews e recarregamentos'
description: 'Cada view de um app vem com um preview para o Xcode e o Android Studio, e --watch --run abre o app de novo, como ele estava, após cada mudança.'
---

# Previews e recarregamentos

## Previews {#previews}

Cada view de um app vem com um preview: um `PreviewProvider` para o canvas do Xcode, somente em builds de debug, e um composable `@Preview` para o Android Studio. Uma prop sem valor padrão recebe um exemplo do seu tipo: o nome dela como texto, como `"Due label"` para `dueLabel`, um para um número, falso, agora para uma data, uma lista com um elemento de exemplo e um objeto com um exemplo de cada campo. Um valor que pode faltar fica faltando.

```swift
#if DEBUG
struct TaskRow_Previews: PreviewProvider {
    static var previews: some View {
        TaskRow(task: Task(id: 1, title: "Title", isDone: false), dueLabel: "Due label")
    }
}
#endif
```

```kotlin
@Preview(showBackground = true)
@Composable
private fun TaskRowPreview() {
    TaskRow(task = Task(id = 1L, title = "Title", isDone = false), dueLabel = "Due label")
}
```

Uma view que mostra o que o pai coloca em um slot não tem preview próprio e aparece no preview do pai. O Android Studio desenha os previews com `ui-tooling`, que o app tem apenas nos builds de debug, e um build de release deixa os previews de fora. Um app Compose Desktop não tem previews, e as views geradas isoladamente, sem `--app`, também não.

## Recarregamentos que mantêm o estado {#reloads-that-keep-state}

`build --watch --run` refaz o build do app a cada mudança e o abre de novo como estava: o estado do componente em que ele abre e das suas stores é mantido de uma execução para a outra, como acontece com o estado armazenado. Um caminho de telas também é estado, então o app abre de novo na tela em que estava.

O estado começa dos valores iniciais no começo de cada `--watch --run` e quando `r` é pressionado no terminal. Um estado cujo valor inicial o código-fonte muda recomeça do novo valor, e o mesmo vale para o [estado armazenado](/pt/guide/storage): quando os posts com que `stored('posts', [...])` começa são alterados, o app mostra esses, e não o que armazenou antes. O que não mudou mantém seu valor. O estado dos outros componentes, como uma tela que foi empilhada, recomeça dos valores iniciais, como acontece quando a tela é mostrada de novo.

O estado mantido é gravado junto com os outros estados armazenados do app, sob chaves próprias que começam com `__mvDev`, e somente por `--watch --run`: um build sem essa opção, e um release, não mantêm nada. Um build sem ela, e um release, também leem o estado armazenado sob a chave dele, seja qual for o valor inicial, como um app atualizado por uma loja precisa fazer.
