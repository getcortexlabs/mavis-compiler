# Escrevendo componentes em React

Uma entrada `.tsx` seleciona o frontend React. Ele checa JSX e hooks com TypeScript e gera SwiftUI para iOS e macOS ou Compose para Android e desktop. Importe os elementos nativos de `@getcortexlabs/mavis-compiler-react/ui` e os hooks de `react`. Um arquivo declara uma função de componente síncrona ou várias, cada uma exibida pelo nome com que é importada. Um arquivo exibido diretamente, como a entrada, é conhecido pelo export padrão, pelo único componente que exporta ou pelo que tem o nome do arquivo.

<<< ../../../fixtures/counter/react/Counter.tsx [Counter.tsx]

## Comece um app em React {#start-a-react-app}

```sh
pnpm create @getcortexlabs/mavis-compiler my-app --framework react --platforms mobile,android --yes
cd my-app
pnpm install
pnpm ios
```

Edite `src/App.tsx`. Escolha um simulador e pressione **Run** no Xcode, ou rode `pnpm android` com um emulador ou dispositivo Android conectado. A mesma entrada funciona nos quatro destinos. [Início rápido](/pt/guide/quick-start) · [Despesas em Vue, React e Dart](/pt/guide/example)

## Estado e eventos {#state-and-events}

| Em um componente Vue          | Em um componente React                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `ref(initial)`                | `const [value, setValue] = useState(initial)`                                                 |
| `computed(() => expression)`  | Uma `const` derivada ou `useMemo(() => expression, [dependencies])`                           |
| `defineProps` e `defineEmits` | Props tipadas e props de callback `onEvent` obrigatórias que devolvem `void`                  |
| `@click="save"`               | `onClick={save}`                                                                              |
| `v-model`                     | `<Input value={name} onChange={setName} />` ou `<Toggle checked={done} onChange={setDone} />` |
| `v-if` e `v-else`             | Uma expressão booleana com `&&` ou um ternário com ramos em JSX                               |
| `v-for` e `:key`              | `items.map(item => <Row key={item.id}>…</Row>)` ou `range(count).map(…)`                      |
| `watch` e `watchEffect`       | `useEffect(() => { … }, [dependencies])` com dependências explícitas                          |
| `<style scoped>`              | Importe um arquivo CSS relativo no componente e use `className`                               |

Uma leitura direta de estado dentro de um handler pertence à renderização que criou o handler. Por exemplo, começando em zero, duas chamadas a `setCount(count + 1)` deixam a contagem em um. Duas chamadas a `setCount(n => n + 1)` deixam em dois. A mesma regra vale para handlers passados a filhos. Substitua arrays com spreads, `map` ou `filter`. Substitua um modelo com `{ ...previous, field: value }`. Os tipos de modelos compartilhados ficam em um arquivo `.ts` importado.

Um efeito roda na montagem e de novo quando uma das dependências listadas muda. Uma lista vazia roda o efeito na montagem. Um memo guarda o resultado em cache usando sua lista explícita de dependências. Use `useRef` para um valor anterior ou uma flag de montagem em um handler ou efeito. Liste um campo escalar quando um efeito observa esse campo. Um array no estado, uma prop ou um memo pode ser, ele mesmo, uma dependência. Substituí-lo por um array novo dispara o efeito mesmo quando o conteúdo é igual. Um filho que recebe esse array observa a mesma mudança.

## Limites dos componentes {#component-boundaries}

Use componentes de função tipados, uma view raiz, hooks no nível superior sem condições e estado inicial constante. O JSX aceita fragments dentro de layouts e elementos `Fragment` com chave para grupos de linhas. Os estilos usam as mesmas propriedades, seletores e unidades do [guia de layout](/pt/guide/layout-and-style). `onChange` recebe diretamente a nova string ou o novo booleano.

O compilador informa o arquivo e a posição no código-fonte das construções sem suporte. Os limites atuais incluem props opcionais, hooks personalizados, contexto, limpeza de efeitos, render props e elementos do DOM. As views do React Native são lidas em [um app React Native](/pt/guide/react-native). Para um array recém-derivado usado como dependência de um hook, use memo no cálculo dele ou liste os valores escalares que o hook observa. Cada build recebe seus componentes de um único frontend de escrita.

O [exemplo de navegação](/pt/guide/screens#opening-a-detail-screen) mostra como ligar um caminho, passar um ID tipado para uma tela de detalhe e voltar com Voltar.

[HTTP e JSON tipado](/pt/guide/http) · [Formulários, ações do teclado e validação](/pt/guide/forms)
