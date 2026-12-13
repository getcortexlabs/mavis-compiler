# DatePicker

Use `DatePicker` para editar um dia do calendário. Informe um `label` em string e vincule uma string no formato `YYYY-MM-DD`, por exemplo `2028-02-29`. O dia não tem hora do dia nem campo de fuso horário. A mesma string representa 29 de fevereiro em um dispositivo em Tóquio ou em Los Angeles.

::: code-group

```vue [Vue]
<DatePicker v-model="due" label="Due date" />
```

```tsx [React]
<DatePicker value={due} onChange={setDue} label="Due date" />
```

```dart [Dart]
DatePicker(value: due, onChange: (day) => due = day, label: 'Due date')
```

:::

Inicialize `due` com `ref('2028-02-29')` no Vue, `useState('2028-02-29')` no React ou `String due = '2028-02-29'` no Dart. Um valor vazio ou inválido abre o calendário no dia atual do dispositivo. **Done** grava o dia selecionado, enquanto **Cancel** ou dispensar o calendário preserva o valor anterior.

O SwiftUI apresenta o `DatePicker` gráfico nativo. O Android e o Compose Desktop apresentam um diálogo de seleção de data do Material. Vincule um [valor armazenado](/pt/guide/storage) para manter o dia entre as aberturas do app.

## Trabalhando com o dia {#working-with-the-day}

Guarde a string, envie como JSON e compare do jeito que ela é: dois dias nesse formato se comparam como texto na ordem do calendário, como em `'2028-02-29' < '2028-03-01'`.

Para mostrar o dia ou fazer contas com ele, crie uma [data](/pt/guide/dates-and-times) a partir dele. `new Date(due)` é a meia-noite UTC desse dia, como o JavaScript lê um dia sozinho, e a oeste de Greenwich ainda é a noite anterior. Leia, altere e escreva a data em UTC, e ela continua sendo o mesmo dia em qualquer fuso horário:

```ts
const shown = computed(() =>
  new Date(due.value).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }),
)

function nextMonth() {
  const next = new Date(due.value)
  next.setUTCMonth(next.getUTCMonth() + 1)
  due.value = next.toISOString().slice(0, 10)
}
```

- `timeZone: 'UTC'` mostra 29 de fevereiro em Tóquio e em Los Angeles. Sem ele, Los Angeles mostra 28 de fevereiro.
- `setUTCDate`, `setUTCMonth` e `setUTCFullYear` movem o dia e levam adiante o que transborda, como o JavaScript faz: um mês depois de 31 de janeiro de 2028 é 2 de março.
- `toISOString()` escreve a data em UTC, então os dez primeiros caracteres são o dia de novo. O SwiftUI fatia o texto de `toISOString()` onde ele é escrito, como aqui, porque ele só tem ASCII. Ele recusa [fatiar outros textos](/pt/guide/strings-and-numbers#splitting-and-slicing).

O frontend Dart mantém o dia como string por enquanto: `DateTime.parse` é recusado, porque o Dart lê um dia sozinho no horário local e o JavaScript lê em UTC.
