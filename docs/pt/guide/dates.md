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
