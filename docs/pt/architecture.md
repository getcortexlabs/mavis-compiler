# Arquitetura

O Mavis Compiler é feito para vários frameworks de origem e vários destinos. Uma origem nunca sabe para
qual destino o seu código vai, e um destino nunca sabe de onde o código veio. Eles se encontram em uma
representação intermediária (IR).

```
source files
  │  frontend: one per source framework
  ▼
IR: components with their models, state, computed values, functions, watchers and view tree, as plain data
  │  backend: one per target
  ▼
target source files
```

Com N origens e M destinos, há N frontends e M backends para escrever, e não N × M tradutores.

## Pacotes {#packages}

| Pacote                                     | O que contém                                                                                                  | Pode importar                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `@getcortexlabs/mavis-compiler-ir`         | A IR, spans, diagnósticos e os contratos `Frontend` e `Backend`                                               | nada                                 |
| `@getcortexlabs/mavis-compiler-typescript` | TypeScript tipado convertido em IR, para qualquer frontend escrito nele                                       | `ir`                                 |
| `@getcortexlabs/mavis-compiler-frontend`   | Grafo de componentes, modelos e resolução de layout compartilhados                                            | `ui`, `ir`, `typescript`             |
| `@getcortexlabs/mavis-compiler-dart`       | Analisador de Dart, declarações de componentes e views nativas tipadas                                        | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-react`      | TSX, hooks do React e primitivos JSX tipados                                                                  | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-vue`        | Sintaxe de SFC do Vue e checagem de tipos                                                                     | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-ui`         | Componentes, layout e estilo portáveis                                                                        | `ir`                                 |
| `@getcortexlabs/mavis-compiler-compose`    | Hosts de Kotlin e Gradle                                                                                      | `ir`                                 |
| `@getcortexlabs/mavis-compiler-swiftui`    | Backend: SwiftUI                                                                                              | `ir`                                 |
| `@getcortexlabs/mavis-compiler`            | O pipeline e a linha de comando                                                                               | todos os anteriores                  |
| `@getcortexlabs/create-mavis-compiler`     | O starter executado por `pnpm create @getcortexlabs/mavis-compiler`: as perguntas e do que um projeto é feito | nada                                 |

`test/layers.test.ts` falha quando um pacote importa outro que não pode, e quando um pacote novo não
está listado ali.

## A IR {#the-ir}

`packages/ir/src` é todo o contrato entre frontends e backends.

- **Dados simples.** Um módulo é JSON, com uma `version` que muda sempre que a forma da IR
  muda. Um frontend pode ser escrito em outra linguagem e entregar seu módulo como um arquivo.
- **Nada implícito.** Um valor que muda o que é mostrado é escrito na IR. Uma `stack` carrega
  seu `spacing`, porque as stacks do Mavis Compiler têm espaçamento zero por padrão e um `VStack` do SwiftUI
  tem algum por padrão.
- **Tipada.** Toda expressão carrega o seu tipo. O tipo único de número do JavaScript já está dividido em
  `integer` e `double` (veja [Números](#numbers)), então um backend só escreve o que recebe.
- **Um conjunto fechado de views.** `View` é uma união. Um backend que não trata um novo tipo
  não compila. O mesmo vale para instruções e expressões.
- **Condições e repetições são views.** Um `when` mostra uma entre duas listas de views, e um `each`
  mostra seus filhos uma vez para cada elemento de um array. Um `else if` é um `when` sozinho dentro de um `else`.
- **Componentes por nome.** Um módulo guarda componentes, cada um sob um nome próprio. Um mostra
  outro com uma view `instance` que o nomeia, dá um valor para cada uma de suas `props` e um
  handler para os `events` que ele escuta. Uma prop com `default` pode ser omitida. Um componente
  atribui apenas uma prop `bound`, para a qual a instância dá um lugar em vez de um valor, e uma
  instrução `emit` dispara um de seus eventos com os valores que o evento declara.
- **Os slots pertencem a quem os preenche.** Uma view `slot` mostra o que uma instância dá para ela em `slots`,
  ou o seu `fallback`. Um componente lista seus `slots`. O que uma instância dá lê o estado do
  componente que guarda a instância e é disposto no espaço do `slot` que ele preenche.
- **Quatro tipos de nomes.** Uma expressão lê um `state`, um valor `computed`, uma `prop` ou uma `local`.
  Uma local é vinculada pelo que cerca a expressão: o item e a posição de um `each` ou de
  um `traverse`, o valor novo e o anterior de um watcher, o parâmetro de uma função ou de
  um handler, e um `let` para as instruções depois dele.
- **As variáveis dizem se mudam.** Um `let` carrega `mutable`, então um backend que distingue
  uma constante de uma variável não precisa procurar as atribuições.
- **Os objetos são compartilhados.** Um modelo é um nome com seus campos, e um tipo `object` nomeia um. Um
  módulo declara os modelos que todo componente conhece, o que permite que um objeto seja uma prop
  ou o valor de um evento, e um componente declara os seus, um dos quais esconde um modelo do
  módulo que tenha o mesmo nome. Dois portadores de um objeto guardam o mesmo, como no JavaScript, e dois
  objetos são comparados por identidade. Um array é um valor: cada portador tem o seu.
- **Lugares.** O que recebe uma atribuição, um acréscimo, uma retirada ou um vínculo com um input é um `Place`: um estado,
  uma variável ou um `member` de um objeto, em qualquer profundidade.
- **Os métodos de array são poucos nós.** `filter`, `map`, `some`, `every` e `findIndex` são um único
  `traverse`: um array, os nomes do elemento e de sua posição, e a expressão calculada
  para cada um. `reduce` é um `fold`, que também nomeia o que os elementos anteriores somaram e tem
  o valor com que começa. `includes` e `indexOf` são um `search`, e um literal de array com spread é um
  `concat` de arrays. Uma posição que não é encontrada é -1 na IR, como no JavaScript. `push` é um
  `append` e `splice` um `remove`, ambos instruções, com as regras do JavaScript para um início ou uma contagem
  fora do array.
- **As funções próprias do JavaScript são nós.** `trim` e as duas caixas são um `rewrite`, `includes`,
  `startsWith` e `endsWith` em uma string são um `match`, `Number(text)` é um `parse`, `toFixed` é um `fixed`
  e as formas do `Math` de chegar a um número inteiro são um `round`. Cada um significa o que a função faz no JavaScript,
  também nos casos extremos, então um backend que tem uma função de mesmo nome ainda precisa checar o que a sua
  faz com uma string vazia, com uma metade ou com uma string que não escreve nenhum número.
- **O layout é dito, não deixado para o destino.** Uma view tem um `style`: em cada eixo ela preenche o
  espaço que recebe, ou tem o tamanho que lhe dizem ou o que o seu conteúdo precisa, e então fica em uma
  ponta desse espaço ou no meio. Uma stack dá a cada filho toda a sua extensão no sentido transversal como
  espaço, e o que preenche ao longo do eixo divide o que os outros deixam. Nenhum destino dispõe suas views
  assim por conta própria, e nenhum framework de origem tem esses padrões também, então um frontend escreve
  o que o seu framework faz sem que lhe peçam e um backend acrescenta o que os seus próprios layouts deixam
  de fora. Cores, fontes, padding e margin estão no mesmo `style`, em pontos e sRGB.
- **Uma tela é uma view, e sua barra são dados.** Uma `screen` guarda o que ela mostra, com a tela
  inteira como espaço, e uma `bar`: um título, se ele é grande, e itens que têm cada um um rótulo, um
  ícone, um lado e uma ação, qualquer um deles sob uma condição. Uma `navigation` são as telas uma sobre a outra, e mostra aquela com que
  começa. Uma tela que é a raiz do seu componente não está em nenhuma navegação própria, para que
  outra tela possa vir por cima dela na que a mostra. Um ícone é um símbolo por nome ou uma ação
  `standard`, `close` ou `add`, que cada destino desenha do seu jeito.
- **Glass é um material, não um efeito de um só sistema.** `style.glass` diz sobre o que uma view é desenhada:
  sua variante, seu tint, seus cantos e se ela responde ao toque. `glassSpacing` no que
  guarda essas views diz o quanto elas chegam perto antes de se juntarem. Um backend sem esse material desenha
  a coisa mais próxima que tem.
- **As funções têm assinaturas.** Uma função declara seus parâmetros e o tipo do seu resultado. Uma
  chamada que usa o resultado é uma expressão `invoke`, e uma que o descarta é uma instrução `call`.
- **Watchers e efeitos.** Um watcher lista suas fontes e executa seu corpo quando qualquer uma delas muda.
  Um efeito é só um corpo: o que o faz executar de novo é o que o corpo lê, e um backend
  descobre isso.
- **A identidade é dita.** Um `each` carrega a `key` que distingue seus elementos entre atualizações,
  como uma expressão sobre suas locals. Sem uma, eles são distinguidos pela posição.
- **Localizada.** Componentes, estado, funções, instruções e views carregam o span da origem de onde
  vieram.

## Recusas {#refusals}

O Mavis Compiler traduz um subconjunto. Para tudo que está fora dele, o build para na construção com seu
arquivo, linha e coluna. Ele nunca escreve código que se comporte diferente da origem.

- Um frontend lança uma `Refusal` onde encontra a construção. `recover` a captura na instrução,
  declaração ou atributo mais próximo, então um build reporta todas as recusas de um componente.
- Um componente com uma recusa fica de fora do módulo.
- Um backend registra em seu `Site` o que não consegue escrever e não escreve nenhum arquivo quando registrou
  qualquer coisa.

Um diagnóstico tem um `code` estável (`unsupported-directive`, `unknown-element`), uma mensagem e um span.

## Um frontend {#a-frontend}

`packages/vue/src/vue/` lê SFCs, script setup, imports, templates, interpolação de texto e diretivas. Os vínculos de componentes e o estado do Vue passam por checagem de tipos contra os tipos de Vue do projeto. Sua saída é uma árvore de elementos, instâncias, ramos e laços. O adaptador passa isso e a folha de estilo com escopo para `@getcortexlabs/mavis-compiler-ui`.

`packages/dart/lib/src/` resolve as bibliotecas Dart importadas e converte as classes de componentes. O adaptador Node lê o CSS com escopo, posiciona as views resultantes e aplica as checagens compartilhadas de pureza e de alias.

`packages/ui/src/element.ts` define esse contrato de entrada. `elements/` resolve os atributos, filhos e eventos de cada componente. `Toolbar` e `Action` são interpretados dentro de uma `Screen`. `style/` resolve o CSS com escopo e as propriedades de layout. `vocabulary.ts` tipa os atributos de cada elemento. Os primitivos do React e as tipagens do editor do Vue (`@getcortexlabs/mavis-compiler/vue`) são construídos a partir dele. O adaptador do React em `packages/react/src` fornece os mesmos nós a partir de JSX. Os dois adaptadores compartilham a descoberta do grafo, a resolução de modelos e o pacote de UI. Os callbacks do React capturam os valores de uma renderização. Um atualizador de estado funcional lê o valor pendente. A IR registra essas distinções para que os dois backends as preservem.

### Layout {#layout}

O que um elemento declara ainda não é como ele é disposto. `horizontalAlignment` é `stretch` a menos que
seja dado outro valor, e o que esticar faz depende do layout em volta do elemento: no sentido transversal de uma
`Stack` ele preenche, ao longo dela não há nada para preencher, e em uma coluna `1fr` ele ocupa a coluna.
Então toda definição resolve seus filhos com o `Room` que oferece a eles (`elements/room.ts`), e
`ElementReader.box()` transforma o que foi declarado, nesse espaço, no `style` da IR: uma extensão
e uma posição para cada eixo. Um elemento
que recebe um tamanho e a ordem de esticar mantém o seu tamanho e fica no meio, e um alinhamento
ao longo de uma stack é ignorado.

Um `Grid` com uma linha ou uma coluna é uma stack cujos filhos `1fr` preenchem ao longo dela. Sem
linhas e sem colunas ele é `layers`: seus filhos um sobre o outro, cada um com todo o grid como
espaço. Um grid com os dois não é nenhum dos dois e é recusado até que a IR tenha uma view para ele.

Um `Scroll` oferece ao que guarda a sua própria extensão no sentido transversal à rolagem e só o que
isso precisa ao longo dela, então ele precisa ter uma extensão própria ali: a definição recusa o que
exigiria medir conteúdo ilimitado ao longo do seu eixo de rolagem.

Uma raiz ou destino de `Navigation` aceita uma `Screen` inline ou um componente cuja raiz resolve para `Screen`. Cada caminho vinculado contém strings, números ou instâncias de um modelo de rota. O resolvedor de elementos vincula a entrada atual e exige que todo ramo condicional forneça uma tela. Uma segunda passada de posicionamento checa as raízes de tela importadas. As props e os eventos usam as checagens de tipos comuns do frontend.

A raiz de um componente tem o espaço de quem o mostra. Por isso `packages/frontend/src/index.ts` dá às tags
o seu significado em uma segunda passada, cada componente depois dos que o mostram: um rascunho guarda o que o
script declara e o que o template diz, e ele é concluído quando o espaço é conhecido. Um componente
que nada mostra tem a tela. Um que é mostrado em espaços diferentes precisaria de uma view para
cada um e é recusado.

O que um componente recebe para um slot espera até que o espaço desse slot seja conhecido, e um componente
que ele mostra espera junto. Um slot mostrado em espaços diferentes é recusado como um componente é. O mesmo vale para
um slot cujo espaço depende de mais do que o layout em volta dele: um na raiz do seu componente, ou
em uma view que guarda uma única view ou linhas próprias. Um backend que decide como um layout se ajusta
a partir de seus filhos faz a mesma pergunta a cada preenchimento de um slot entre eles (`viewAnswers` em
`packages/ir/src/slots.ts`) e recusa quando as respostas diferem.

### Vários componentes {#several-components}

`packages/frontend/src/index.ts` parte dos arquivos que recebe e lê todo componente que eles importam, de um
até o seguinte. Cada arquivo é lido primeiro sem tipos (`src/vue/source.ts`): seus blocos, a estrutura do
seu template e um esboço do seu script (`src/vue/outline.ts`) com os nomes que ele declara, os
arquivos `.vue` que importa e onde estão escritos os tipos dados a `defineProps` e `defineEmits`.
Isso basta para escrever o seu módulo TypeScript, então um programa guarda os módulos de todos os
componentes, e um import resolve para outro.

O TypeScript lê por conta própria os outros arquivos que os componentes importam. Os do app que não
são componentes são de onde vêm os modelos compartilhados: toda interface neles é declarada antes de
qualquer componente ser convertido, e os modelos próprios de um componente recorrem a eles. Um módulo mantém os que
algum componente guarda, ele mesmo ou em um campo de outro, e só esses podem ser recusados, então um
arquivo de tipos pode conter o que o Mavis Compiler não suporta, desde que nenhum componente o use.

Um componente é convertido depois dos que ele mostra, contra as props e os eventos para os quais eles foram convertidos.
Um que foi recusado fica no programa como um módulo que aceita qualquer coisa, e o que o mostra
fica de fora do resultado sem uma recusa própria. Componentes que se importam em
círculo são recusados, e também dois com o mesmo nome, já que o nome é como a IR e um destino conhecem um
componente.

### Como um componente é tipado {#how-a-component-is-typed}

O template é lido duas vezes. `src/vue/template-tree.ts` lê primeiro a sua estrutura, sem tipos:
quais elementos existem, quais `v-if`, `v-else-if` e `v-else` formam uma cadeia, o que cada `v-for`
nomeia. O que está errado ou sem suporte na estrutura é reportado ali.

O checador do TypeScript também precisa ver as expressões do template. `src/vue/virtual.ts` escreve um
módulo TypeScript por componente: o script como escrito e depois cada expressão do template dentro de uma
função em que os nomes do script são desembrulhados como um template os desembrulha. Um `v-for` é um laço
nessa função, então o checador dá ao seu item e à sua posição os seus tipos, e o que está dentro do
`v-for` os enxerga. Cada trecho copiado do arquivo `.vue` é registrado, então um nó do módulo virtual
volta à sua linha no arquivo. Os erros de tipo são reportados como recusas.

A exportação padrão do módulo tem os tipos das props e dos eventos do componente, copiados do que foi dado a
`defineProps` e `defineEmits`. Onde um template mostra um componente, cada valor que ele dá
é o argumento de uma função que espera o tipo da prop, e cada handler o argumento de uma
que espera uma função dos valores do evento, então o checador reporta um errado onde ele está
escrito. Um `v-model` dado a um componente atribui ao seu lugar um valor do tipo do modelo. Um nome que o componente não declara é tipado como `any` ali e recusado depois,
pelo nome.

`@getcortexlabs/mavis-compiler-typescript` converte os nós. Ele não conhece o Vue: o frontend lhe dá `Bindings`,
que dizem quais nós leem estado, um valor computado ou uma prop (`count.value` e `props.title` no
script, `count` e `title` no template), quais nomeiam uma função e quais chamadas disparam um
evento. As locals são declaradas por quem converte a construção que as vincula
e são encontradas de novo pelo seu símbolo do TypeScript, então um nome que esconde outro nunca é
confundido com ele.

Uma condição precisa ser booleana. O JavaScript pergunta a qualquer valor se ele é truthy, e a resposta para
um número, uma string ou um array é uma regra própria a cada vez, então `lowerCondition` recusa e
deixa a comparação para ser escrita.

### Objetos {#objects}

Uma interface, um `type` escrito como objeto e o objeto dado a um `ref` sem tipo declaram cada um
um modelo. `Models` (`packages/typescript/src/lower/models.ts`) encontra de novo o modelo de um
tipo do TypeScript onde quer que ele apareça. Esse nem sempre é o tipo declarado: o Vue desembrulha os
refs dentro de um `ref`, então o item de um `ref<Todo[]>` é um tipo anônimo com os campos de `Todo`.
Um tipo é um modelo quando todas as suas propriedades foram declaradas na declaração desse modelo e os dois são
atribuíveis nos dois sentidos.

O TypeScript é estrutural e a IR não é. `conform` checa cada valor contra o tipo do
lugar para onde ele vai e recusa um objeto de um modelo onde outro é esperado, mesmo quando o
TypeScript o aceita.

`sharedArrays` cobre o outro lado do compartilhamento. Dois portadores de um array JavaScript enxergam as mudanças um do
outro, e um array da IR pertence ao seu portador. Os dois só diferem quando um array é alterado
no lugar. Um array vai de um componente para outro como prop ou com um evento, então, quando qualquer
componente do módulo acrescenta a um array ou retira elementos dele, guardar um array que
outra coisa já guarda é recusado em todos eles. Um array novo é um que acabou de ser escrito: um literal,
um `concat`, o que `filter` ou `map` devolve, o que uma função cria e devolve. Uma variável que
criou o seu array o repassa quando o armazenamento é a última vez que a variável é lida.

`changingReads` mantém as leituras separadas das mudanças. Um valor computado, a fonte de um watcher, o que uma view
mostra e a função dada a um método de array podem executar qualquer número de vezes em um backend, e em uma
ordem que ele não escolhe, então nenhum deles pode chamar uma função que altera estado.

O pacote usa a API de compilador do TypeScript 6. O TypeScript 7 não oferece `createProgram` e o
checador para o JavaScript, então a versão é fixada até que a sua própria API esteja estável.

### Números {#numbers}

`narrowIntegers` executa sobre a IR depois que todo componente é convertido. Um número começa como `double`.
O que guarda um número vira `integer` quando todo valor que recebe é um. Os portadores são um
estado, um valor computado, uma prop, um valor de evento, um campo de modelo, um parâmetro de
função, o resultado de uma função e uma variável atribuída de novo: um campo recebe um valor
de cada objeto escrito e de cada atribuição a ele, um parâmetro de cada chamada, uma prop do seu
default e de cada componente que mostra o seu, e um valor de evento de cada `emit`. Uma prop vinculada
e o lugar que a recebe guardam os mesmos valores. Um campo de um modelo do
módulo recebe seus valores de todos os componentes. É por isso que um módulo é estreitado como um todo. Uma
variável que nunca é atribuída de novo não é portadora, ela tem o tipo do seu primeiro valor. Um array é estreitado pelos seus elementos, e o item de um `each`
ou de um `traverse` segue o seu array. O que um `fold` resulta é um inteiro quando ele começa de um
e todo passo dá um, tomando os passos anteriores como inteiros. Um comprimento, uma posição e o item
de um `each` contado são inteiros desde o início.

Um portador depende de outro, como quando um estado recebe um valor computado, então a passada parte
da suposição de que todo número é inteiro, reescreve o componente, descarta os portadores que a
reescrita refutou e recomeça até que não reste nenhum. Onde um inteiro encontra um double, a passada insere uma
conversão, também dentro de uma comparação.

## Um backend {#a-backend}

`@getcortexlabs/mavis-compiler-compose` lê a mesma IR. `src/kotlin.ts` emite expressões e instruções. `src/view.ts` mapeia layout e controles. `src/index.ts` emite composables com seus state holders, modelos observáveis e efeitos. `src/layout.ts` nomeia o pacote de cada arquivo: o pacote do próprio app para a sua entrada, e `ui`, `model`, `designsystem`, `data` e `util` abaixo dele. `src/project.ts` acrescenta o host Android ou desktop e o Gradle Wrapper. Os controles básicos ficam nos templates Kotlin distribuídos com o backend. A análise compartilhada de watchers fica em `packages/ir/src/trace.ts`.

`@getcortexlabs/mavis-compiler-swiftui` percorre a IR e escreve Swift, um arquivo por componente em `Views/` e um por modelo compartilhado em `Models/`. `src/emit/` tem um
módulo por família da IR (componente, modelo, view, instrução, expressão, lugar, watcher, efeito);
`src/swift.ts` guarda o que é do próprio Swift: nomes, palavras-chave, literais, escape.

`emit` recebe o módulo e o que lhe é pedido junto com ele. Uma `Platform` é onde as views vão
rodar, `mobile` ou `desktop`, em palavras que não são as do Swift: cada backend diz o que elas são para o seu
destino, e para o SwiftUI são iOS e macOS. As views das duas diferem onde uma barra e seus
controles diferem, e `src/emit/view.ts` guarda cada uma dessas diferenças.

Um `App` é como o app se chama, o componente em que ele abre e o seu identificador. Os arquivos
passam então a ser um projeto do destino, e não só as suas views. Para o SwiftUI em mobile isso é
`<Name>.swiftpm`, um pacote Swift com um app como produto, que o Xcode abre sem arquivo de projeto,
e em desktop um pacote com um executável, que `swift run` executa. `src/emit/app.ts`
escreve o manifesto e o `App` que mostra o primeiro componente em `Sources/App/`, e as
pastas `Views/`, `Models/`, `Support/` e `Resources/` vão em `Sources/` como são escritas
sem um app. O compilador escolhe o componente do primeiro arquivo
que recebe, e `describeApp` checa o nome e o identificador que a linha de comando recebeu.

Um valor computado é uma propriedade computada, um `when` é um `if` no view builder, um `each` é um
`ForEach` e um watcher é um `onChange` na view raiz. Um valor computado que passa por um
array ou chama uma função guarda o seu último valor em uma caixa `MvComputed` (`src/emit/computed.ts`) e
só o calcula de novo quando muda um estado, uma prop ou um valor computado que ele lê, ou um campo de um objeto que ele
leu. Onde a IR é mais geral que
o SwiftUI, o backend recusa: uma `key` que não é o item, um dos seus campos ou a sua posição não tem
key path em que se transformar.

Uma prop é um `let` da view, um `var` com o seu default quando tem um, e um
`@Binding var` quando é vinculada, e um evento é um closure com um default que não faz nada, então o inicializador
que o Swift escreve para a struct recebe as props, `$place` para uma vinculada, e quaisquer props com
default e handlers que forem dados. Uma
`instance` o chama, com um handler como closure: `change` é `onChange`. Um efeito que dispara um
evento é recusado, já que ele executa para um superconjunto do que lê e dispararia o evento com mais
frequência do que a origem.

Um slot é um parâmetro de tipo da view, guardado como `content` para o slot padrão e pelo seu nome
nos outros, e um optional quando tem um fallback. A view então escreve o seu próprio inicializador, com um
closure `@ViewBuilder` para cada slot, e uma extension em que os slots que alguma instância deixa
de fora são `EmptyView`. No Compose, um slot é uma lambda composable depois do modifier, o padrão
por último, e ela recebe o escopo do layout em volta do slot só quando o que ela recebe precisa dele.

Um modelo é uma `@Observable final class`, aninhada na view que o declara ou em um arquivo
próprio quando o módulo o declara: uma classe porque os objetos da IR são compartilhados, observável porque uma view
que leu um campo precisa ser desenhada de novo quando o campo muda.
Um lugar vira um binding: `$name.field` a partir de um estado, `Bindable(object).field` a partir de uma local.

Um `traverse` é um método do array com um closure, sobre `enumerated()` quando a posição
é pedida. O Swift não aceita um trailing closure antes da chave de um `if`, então o `Site` em que uma
expressão é escrita diz se uma chave vem em seguida, e o closure passa a ser um argumento. Um
`remove` chama `remove(from:count:)`, que o Swift não tem: um arquivo que precisa dele termina com uma
extension privada de `Array` que conta como `splice` conta, onde os métodos próprios do Swift parariam o
app em uma posição fora do array.

Esse é um dos helpers em `src/emit/support.ts`. Cada um é o que o JavaScript tem e o Swift não
tem, ou tem com outra resposta nos casos extremos: um número como texto, `toFixed`, `Number()`,
`Math.round`, `trim`, `includes`. Uma expressão escrita com um deles diz isso no `Site`, e
o arquivo termina com os helpers que pediu, privados a ele, para que as views de um app possam cada uma
trazer os seus. Um helper só vale a pena onde a função própria do Swift difere. Os tipos de runtime que um app
compartilha, como `MvComputed`, `MvPicture` e `MvAnchoredList`, são templates em
`packages/swiftui/templates/`, cada um escrito uma vez em `Support/` quando uma view o usa.
`test/support.test.ts` os compila e compara cada um com o que o Node devolve sobre uma tabela de valores.

Uma `screen` é escrita como o que ela guarda seguido dos modifiers que dão o seu título e os seus
itens à sua navigation stack. Um caminho vinculado vira `NavigationStack(path:)` e um
`navigationDestination(for:)` tipado. Uma rota de modelo usa um wrapper `Hashable` privado ao arquivo, com identidade de referência, para que edições nos seus campos preservem o seu lugar. O Compose retém as entradas abaixo da tela ativa. Voltar remove a última entrada pelo mesmo vínculo de caminho. O Liquid Glass são mais dois helpers, `glass()` e `GlassGroup`,
que escolhem com `#available` entre o glass do sistema e um material em um sistema anterior.

`src/emit/style.ts` escreve os modifiers de uma view a partir do seu `style`, do seu texto até a
sua margem: fonte e cor, padding, o seu próprio frame, fundo e cantos, opacidade, margem, e depois um
frame tão grande quanto o seu espaço onde lhe dizem para ficar nele. Um botão recebe no seu rótulo os que vão até as
suas bordas, para que ele inteiro seja pressionado. Três coisas ficam por conta do SwiftUI porque ele já
as faz: uma stack coloca no meio o que é menor que ela, um campo de texto é tão largo quanto o deixam
ser, e o que não tem fundo tem a mesma aparência no meio de uma linha e esticado até a sua
altura. Um frame sem fim faz uma stack ocupar tudo o que lhe oferecem, então uma stack que só tem o tamanho do
que guarda, com filhos que preenchem no sentido transversal, recebe `fixedSize` nesse eixo: eles então
preenchem o que o maior deles precisa. O mesmo vale para layers, nos dois eixos, a menos que guardem uma view: ela
então é escrita sem nada para preencher, já que as layers têm o tamanho dela.

O SwiftUI precisa saber de que um `onChange` depende, e um efeito não diz. `packages/ir/src/trace.ts`
segue o corpo de um efeito, pelas funções que ele chama, e coleta todo estado e campo
que ele poderia ler e todo aquele que poderia mudar. Uma variável que nomeia um objeto que um estado guarda é
seguida de volta até ele, e o elemento de um `traverse` ou de um `fold` representa todo elemento do seu array, então um
campo lido nele é observado em todo o array. As leituras viram o valor que o `onChange` observa,
com `initial: true`. Isso é um superconjunto do que uma execução lê, então o efeito executa pelo menos com a mesma
frequência que executaria no Vue, o que só é seguro quando executá-lo de novo não muda nada: um efeito cujas
mudanças alcançam o que ele lê é recusado, e também um cujas leituras não podem ser conhecidas de antemão. Dois nomes
para objetos de um mesmo modelo podem ser nomes de um mesmo objeto, então um campo que é alterado por um deles conta como
lido pelo outro.

## Testes {#tests}

- `fixtures/<name>/` é um app em cada etapa: `vue/` guarda a origem, `ir.json` o
  módulo, `swiftui/` a saída. O frontend é testado da origem até `ir.json`, o backend de
  `ir.json` até o Swift, e o compilador da origem até o Swift. O backend Compose consome a IR de toda fixture. Os testes do compilador comparam os quatro projetos Expenses com a saída versionada. Um segundo frontend acrescenta a sua própria pasta de origem
  ao lado da primeira, e um segundo backend a sua própria pasta de saída.
- `packages/*/test/refusals/` guarda um arquivo de origem por família de recusas, cada um com o relatório que
  deve produzir. Os componentes que esses arquivos importam ficam em `parts/`.
- Em um Mac com Xcode, o Swift de toda fixture passa por checagem de tipos com `swiftc`, como é escrito
  para iOS e como é escrito para macOS.
- `examples/<name>/` é um app inteiro: `src/` guarda a origem, e `ios/`, `macos/`, `android/` e `desktop/` os apps que
  `--app` escreve a partir dela para cada plataforma. O compilador os constrói de novo e compara,
  faz a checagem de tipos das origens de cada um em conjunto e faz a checagem de tipos de cada manifesto contra os módulos
  com que o Xcode lê um pacote.

`npx vitest run -u` reescreve os arquivos esperados depois de uma mudança intencional. Uma fixture nova leva duas
execuções: a primeira escreve `ir.json`, a segunda a saída que é lida a partir dele.

## Acrescentando coisas {#adding-things}

**Uma instrução, uma expressão ou uma view.** Acrescente em `packages/ir/src` e mude `IR_VERSION`. O
compilador então aponta cada lugar que precisa tratá-la: `narrowIntegers` e cada backend.

**Uma propriedade de estilo.** Acrescente em `packages/ui/src/style/declared.ts` com a forma como o seu
valor é lido, em `Style` em `packages/ir/src/style.ts` e em `ElementReader.box()`. O backend
a escreve em `packages/swiftui/src/emit/style.ts`.

**Um elemento.** Acrescente uma definição em `packages/ui/src/elements/`, registre-a em
`index.ts`, tipe os seus atributos em `packages/ui/src/vocabulary.ts` e estenda uma fixture. Ele
lê o seu próprio estilo com `box()` e resolve os seus filhos com o espaço que oferece a eles. Se nenhuma
view da IR servir, acrescente uma em `packages/ir/src/view.ts` primeiro; o compilador então aponta cada
backend que precisa tratá-la.

**Um framework de origem.** Acrescente um pacote que exporta um `Frontend`. Use `@getcortexlabs/mavis-compiler-typescript` se a
origem for TypeScript. Liste o pacote em `test/layers.test.ts`.

**Um destino.** Acrescente um pacote que exporta um `Backend` e importa apenas `@getcortexlabs/mavis-compiler-ir`.
