# Writing components in Dart

Mavis Compiler compiles Dart classes into SwiftUI for iOS and macOS and Compose for Android and desktop. The Dart SDK runs the compiler on your development machine. The generated apps use their platform UI directly.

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

## Start a Dart app

Install Node.js 22 or later, pnpm and a Dart SDK from 3.10 through the 3.x series.

```sh
pnpm create @getcortexlabs/mavis-compiler notes --framework dart --platforms mobile,android --yes
cd notes
pnpm install
dart pub get
pnpm ios
```

Edit `lib/app.dart`. Pub resolves `package:mavis-compiler` from `node_modules/@getcortexlabs/mavis-compiler-dart`, so install the JavaScript packages before running Pub. The creator also accepts `--install` to run both steps. `pnpm build` generates all selected projects and `dart analyze lib` checks the authored app. The first build compiles the Dart frontend into a snapshot of about 65 MB in `.dart_tool/mavis_compiler`, and the builds after it start from that snapshot in under a second. A new version of the compiler or of the resolved packages writes a new one. [Quick start](/guide/quick-start) · [Expenses in Vue, React and Dart](/guide/example)

## From Dart to native UI

| Dart source                                       | Native behaviour                                                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| An initialized component field                    | Local state. An event can assign a new value or update a model field.                                                                        |
| A getter                                          | A value derived from current state or props.                                                                                                 |
| A required, final constructor field               | A prop supplied by the parent. A `void Function(...)` field named `onSave` defines the `save` event.                                         |
| `Input(value: title, onChange: (v) => title = v)` | Controlled text input. `Toggle` uses `checked` and `onChange`.                                                                               |
| Collection `if` and `for` inside `children`       | Conditional and repeated views. Use `key: item.id` on the repeated child for stable identity. Use `list.indexed` to bind the index and item. |
| `@Stylesheet('screen.css')` and `className`       | Component-scoped rules from a relative CSS file. `Style(...)` supplies inline properties.                                                    |
| `observe()`                                       | Register `watch`, `watchPair`, `watchAll` or `watchEffect`. An immediate single-source watcher uses `_` for its previous value.              |

A component file declares one concrete `Component` with a `build` method returning a view. Plain model classes can live alongside it or in an imported relative Dart file. Model constructors initialize required named fields. Component names come from the class declaration, so filenames can use Dart's `snake_case` convention.

The value types are `bool`, `String`, `int`, `double`, `DateTime`, lists and plain models, and each of them with `?` where it may be `null`: `!= null` makes sure it is there, as Dart promotes a local, and `??` and `!` read it. Collections support literals, spreads, `where`, `map`, `fold`, `any`, `every`, searches and append. Methods also support counted `for` loops, `list[index]` and Dart’s Euclidean `%`. Materialize derived lists with `toList()`. Use `range` for a one-based range and `mapIndexed` for an indexed mapping. Mavis Compiler's `parseNumber`, `fixed`, `numberText` and rounding helpers use the same numeric conventions as its other frontends. Strings support `trim`, `toUpperCase`, `toLowerCase`, `contains`, `startsWith` and `endsWith`. They also support `padLeft` and `padRight` with a padding of one character written in place, and `substring`, which stops the app on positions outside the string, as Dart throws a `RangeError`. SwiftUI takes `substring` only on the text of `toIso8601String()` or `fixed()`, as [slicing](/guide/strings-and-numbers#splitting-and-slicing) explains.

## Requests, errors and dates

An async method awaits `fetchJson<T>(url)`, which [fetchJson](/guide/http) is in the other frontends: it takes `method`, `query`, `body`, literal `headers` and `offline: true`, and `T` says what the answer holds. A `try` has one `catch (error)`, which is given the message of what failed, and a `finally`. `throw Exception(message)` and `rethrow` fail the method, as a request that fails does:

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

A `DateTime` is a [date](/guide/dates-and-times), in local time: `DateTime.now()`, `DateTime(year, month, day, …)` and `DateTime.fromMillisecondsSinceEpoch(time)` make one, `year`, `month`, `day`, `weekday`, `hour`, `minute`, `second`, `millisecond` and `millisecondsSinceEpoch` read it as Dart does, and `isBefore`, `isAfter`, `isAtSameMomentAs` and `==` compare two. `formatDate(date, locale: 'pt-BR', dateStyle: 'long')` writes it as the locale does, with `dateStyle` and `timeStyle` of `full`, `long`, `medium` or `short`, and `date.toIso8601String()` and `date.toUtc().toIso8601String()` write it as Dart does. `DateTime.tryParse(text)?.toLocal()` and `DateTime.parse(text).toLocal()` read a text as Dart does, in local time, as the [DatePicker](/guide/dates#working-with-the-day) page shows. A year from 0 to 99 is that year, as in Dart, and not one from 1900 to 1999, as in JavaScript. `DateTime.utc`, `DateTime.parse` without `toLocal()` and a date written straight into a string are refused, as each would read or write a time zone of its own. A `<Transition>` is `Transition(name: 'slide', children: [if (open) Text(details) else Text(summary)])`, as [transitions](/guide/transitions) describe.

## What is refused

The compiler reports Dart static errors and unsupported constructs at the source location. Flutter widgets, arbitrary package imports and custom constructor logic are outside the supported subset. An async method awaits `fetchJson`, `Future.delayed` and [native functions](/guide/native-code#natives-that-finish-later), and views, functions and SDKs written in Swift and Kotlin are reached through [native code](/guide/native-code).

The [navigation example](/guide/screens#opening-a-detail-screen) shows how to bind a path, pass a typed ID to a detail screen and return with Back.

[HTTP and typed JSON](/guide/http) · [Forms, keyboard actions and validation](/guide/forms)
