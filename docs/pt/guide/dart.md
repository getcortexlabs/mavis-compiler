# Escrevendo componentes em Dart

O Mavis Compiler compila classes Dart em SwiftUI para iOS e macOS e em Compose para Android e desktop. O Dart SDK roda o compilador na sua máquina de desenvolvimento. Os apps gerados usam diretamente a UI de cada plataforma.

```dart
import 'package:mavis_compiler/mavis_compiler.dart';

class Counter extends Component {
  int count = 0;

  @override
  View build() => Column(children: [
    Text('Count: $count'),
    Button('Increment', onClick: () => count++),
  ]);
}
```

## Comece um app em Dart {#start-a-dart-app}

Instale o Node.js 22 ou mais recente, o pnpm e um Dart SDK da versão 3.10 até a série 3.x.

```sh
pnpm create @getcortexlabs/mavis-compiler notes --framework dart --platforms mobile,android --yes
cd notes
pnpm install
dart pub get
pnpm ios
```

Edite `lib/app.dart`. O Pub resolve `package:mavis-compiler` a partir de `node_modules/@getcortexlabs/mavis-compiler-dart`, então instale os pacotes JavaScript antes de rodar o Pub. O criador de projetos também aceita `--install` para rodar os dois passos. `pnpm build` gera todos os projetos selecionados e `dart analyze lib` checa o app que você escreveu. O primeiro build compila o frontend do Dart em um snapshot de cerca de 65 MB em `.dart_tool/mavis_compiler`, e os builds seguintes partem desse snapshot em menos de um segundo. Uma nova versão do compilador ou dos pacotes resolvidos grava um novo. [Início rápido](/pt/guide/quick-start) · [Despesas em Vue, React e Dart](/pt/guide/example)

## De Dart para UI nativa {#from-dart-to-native-ui}

| Código Dart                                       | Comportamento nativo                                                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Um campo inicializado do componente               | Estado local. Um evento pode atribuir um novo valor ou atualizar um campo de um modelo.                                                                |
| Um getter                                         | Um valor derivado do estado atual ou das props.                                                                                                        |
| Um campo obrigatório e final no construtor        | Uma prop passada pelo pai. Um campo `void Function(...)` chamado `onSave` define o evento `save`.                                                      |
| `Input(value: title, onChange: (v) => title = v)` | Campo de texto controlado. `Toggle` usa `checked` e `onChange`.                                                                                        |
| `if` e `for` de coleção dentro de `children`      | Views condicionais e repetidas. Use `key: item.id` no filho repetido para ter uma identidade estável. Use `list.indexed` para ligar o índice e o item. |
| `@Stylesheet('screen.css')` e `className`         | Regras com escopo do componente, vindas de um arquivo CSS relativo. `Style(...)` fornece propriedades inline.                                          |
| `observe()`                                       | Registra `watch`, `watchPair`, `watchAll` ou `watchEffect`. Um watcher imediato de uma única fonte usa `_` para o valor anterior.                      |

Um arquivo de componente declara um único `Component` concreto, com um método `build` que devolve uma view. Classes de modelo simples podem ficar ao lado dele ou em um arquivo Dart relativo importado. Os construtores dos modelos inicializam campos nomeados obrigatórios. Os nomes dos componentes vêm da declaração da classe, então os nomes de arquivo podem seguir a convenção `snake_case` do Dart.

Os tipos de valor são `bool`, `String`, `int`, `double`, `DateTime`, listas e modelos simples, e cada um deles com `?` onde pode ser `null`: `!= null` garante que o valor existe, pois o Dart promove uma variável local, e `??` e `!` o leem. As coleções aceitam literais, spreads, `where`, `map`, `fold`, `any`, `every`, buscas e inclusão de itens. Os métodos também aceitam laços `for` com contador, `list[index]` e o `%` euclidiano do Dart. Materialize listas derivadas com `toList()`. Use `range` para um intervalo que começa em um e `mapIndexed` para um mapeamento com índice. Os auxiliares `parseNumber`, `fixed`, `numberText` e de arredondamento do Mavis Compiler seguem as mesmas convenções numéricas dos outros frontends. Strings aceitam `trim`, `toUpperCase`, `toLowerCase`, `contains`, `startsWith` e `endsWith`. Também aceitam `padLeft` e `padRight` com um preenchimento de um caractere escrito ali mesmo, e `substring`, que para o app quando as posições ficam fora da string, como o Dart lança um `RangeError`. O SwiftUI só aceita `substring` no texto de `toIso8601String()` ou de `fixed()`, como explica a seção sobre [fatiar](/pt/guide/strings-and-numbers#splitting-and-slicing).

## Requisições, erros e datas {#requests-errors-and-dates}

Um método assíncrono espera `fetchJson<T>(url)`, que é o [fetchJson](/pt/guide/http) dos outros frontends: ele aceita `method`, `query`, `body`, `headers` literais e `offline: true`, e `T` diz o que a resposta contém. Um `try` tem um único `catch (error)`, que recebe a mensagem do que falhou, e um `finally`. `throw Exception(message)` e `rethrow` fazem o método falhar, como acontece quando uma requisição falha:

```dart
class Tasks extends Component {
  List<Task> tasks = [];
  String problem = '';
  bool busy = false;

  Future<void> load() async {
    busy = true;
    try {
      tasks = await fetchJson<List<Task>>(
        'https://example.com/tasks',
        headers: {'Authorization': 'Bearer $token'},
        offline: true,
      );
    } catch (error) {
      problem = '$error';
    } finally {
      busy = false;
    }
  }

  Future<void> remove(Task task) async {
    await fetchJson('https://example.com/tasks/${task.id}', method: 'DELETE');
  }
}
```

Um `DateTime` é uma [data](/pt/guide/dates-and-times), em horário local: `DateTime.now()`, `DateTime(year, month, day, …)` e `DateTime.fromMillisecondsSinceEpoch(time)` criam uma; `year`, `month`, `day`, `weekday`, `hour`, `minute`, `second`, `millisecond` e `millisecondsSinceEpoch` a leem como o Dart faz; e `isBefore`, `isAfter`, `isAtSameMomentAs` e `==` comparam duas datas. `formatDate(date, locale: 'pt-BR', dateStyle: 'long')` escreve a data como o locale a escreve, com `dateStyle` e `timeStyle` de `full`, `long`, `medium` ou `short`, e `date.toIso8601String()` e `date.toUtc().toIso8601String()` a escrevem como o Dart faz. `DateTime.tryParse(text)?.toLocal()` e `DateTime.parse(text).toLocal()` leem um texto como o Dart faz, no horário local, como mostra a página do [DatePicker](/pt/guide/dates#working-with-the-day). Um ano de 0 a 99 é esse mesmo ano, como no Dart, e não um de 1900 a 1999, como no JavaScript. `DateTime.utc`, `DateTime.parse` sem `toLocal()` e uma data escrita direto em uma string são recusados, pois cada um leria ou escreveria um fuso horário próprio. Um `<Transition>` é `Transition(name: 'slide', children: [if (open) Text(details) else Text(summary)])`, como descrevem as [transições](/pt/guide/transitions).

## O que é recusado {#what-is-refused}

O compilador relata erros estáticos do Dart e construções sem suporte no local do código-fonte. Widgets do Flutter, imports de pacotes arbitrários e lógica personalizada em construtores estão fora do subconjunto suportado. Um método assíncrono espera `fetchJson`, `Future.delayed` e [funções nativas](/pt/guide/native-code#natives-that-finish-later), e views, funções e SDKs escritos em Swift e Kotlin são acessados por meio de [código nativo](/pt/guide/native-code).

O [exemplo de navegação](/pt/guide/screens#opening-a-detail-screen) mostra como ligar um caminho, passar um ID tipado para uma tela de detalhe e voltar com Voltar.

[HTTP e JSON tipado](/pt/guide/http) · [Formulários, ações do teclado e validação](/pt/guide/forms)
