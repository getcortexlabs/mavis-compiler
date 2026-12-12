---
title: 'Checagem de tipos'
description: 'O script e o template são checados pelo TypeScript, com os erros na linha correspondente do arquivo .vue.'
---

# Checagem de tipos

O frontend React checa o TSX diretamente, incluindo atributos JSX tipados, props de componentes e argumentos de callbacks. Os diagnósticos apontam para o TSX original ou para a folha de estilo importada. Veja o [guia de React](/pt/guide/react).

No Vue, antes de qualquer tradução, o componente é checado pelo TypeScript: o script e cada expressão do template, com os refs desembrulhados como um template os desembrulha. Um componente com erro de tipo não é compilado, e o erro aponta para o arquivo `.vue`:

```vue
<Text :text="`Total: ${total}`" />
<Button text="Add" @click="count = 'one'" />
```

```
src/Total.vue:9:29: error: TS2304: Cannot find name 'total'. [typescript]
src/Total.vue:10:30: error: TS2322: Type 'string' is not assignable to type 'number'. [typescript]
```

Os tipos também são a base da qual a saída é construída. O tipo Swift de um estado é o tipo que o TypeScript deu ao seu `ref`.
