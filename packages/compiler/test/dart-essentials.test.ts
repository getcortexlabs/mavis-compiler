import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(source: string, target: Target) {
  const dir = mkdtempSync(join(root, '.mavis-dart-'))
  made.push(dir)
  writeFileSync(join(dir, 'app.dart'), source)
  return { dir, result: compile({ root: dir, files: [join(dir, 'app.dart')], target }) }
}

const file = (result: ReturnType<typeof compile>, end: string) =>
  result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''

const messages = (result: ReturnType<typeof compile>) =>
  result.diagnostics.map(({ message }) => message)

const APP = `import 'package:mavis_compiler/mavis_compiler.dart';

class Task {
  final String id;
  final String title;
  final bool done;
  final DateTime due;

  Task({required this.id, required this.title, required this.done, required this.due});
}

class App extends Component {
  List<Task> tasks = [];
  String problem = '';
  bool busy = false;
  bool open = false;
  String token = '';
  DateTime today = DateTime.now();
  DateTime launch = DateTime(2025, 1, 15, 10, 30);

  Future<void> load() async {
    busy = true;
    try {
      tasks = await fetchJson<List<Task>>(
        'https://example.com/tasks',
        headers: {'Authorization': 'Bearer $token'},
        offline: true,
      );
    } catch (error) {
      problem = error.toString();
    } finally {
      busy = false;
    }
  }

  Future<void> save(Task task) async {
    final saved = await fetchJson<Task>(
      'https://example.com/tasks',
      method: 'POST',
      body: task,
    );
    if (saved.title.isEmpty) throw Exception('The task has no title');
  }

  Future<void> remove(Task task) async {
    try {
      await fetchJson('https://example.com/tasks/\${task.id}', method: 'DELETE');
    } catch (error) {
      problem = '$error';
      rethrow;
    }
  }

  void tomorrow() {
    today = DateTime(today.year, today.month, today.day + 1);
  }

  bool get late => launch.isBefore(today);

  String get when =>
      '\${formatDate(today, locale: 'pt-BR', dateStyle: 'long')} \${today.weekday} \${today.month}';

  String get stamp => launch.toUtc().toIso8601String();

  @override
  View build() => Column(
    children: [
      Button('Load', onClick: load),
      Button('Tomorrow', onClick: tomorrow),
      Button('Toggle', onClick: () => open = !open),
      Transition(
        name: 'slide',
        children: [if (open) Text(when) else Text(stamp)],
      ),
      Text(late ? 'Late' : problem),
      Text(busy ? 'Loading' : '\${tasks.length} \${launch.millisecondsSinceEpoch}'),
    ],
  );
}
`

const refused = (members: string) => `import 'package:mavis_compiler/mavis_compiler.dart';

class Task {
  final String title;

  Task({required this.title});
}

class App extends Component {
  String text = '';
  DateTime today = DateTime.now();

${members}

  @override
  View build() => Text(text);
}
`

describe('Dart as the other frontends', () => {
  it('awaits fetchJson, catches what fails and throws, in SwiftUI', { timeout: 60_000 }, () => {
    const { result } = build(APP, 'swiftui')
    expect(messages(result)).toEqual([])
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain(
      'tasks = try await MvFetch.json([Task].self, method: "GET", url: "https://example.com/tasks", query: nil, body: nil, headers: MvMap<String>([("Authorization", "Bearer \\(token)")]).entries, offline: true)',
    )
    expect(swift).toContain('let error = __mvError.localizedDescription')
    expect(swift).toContain('throw MvError(message: "The task has no title")')
    expect(swift).toContain('try await MvFetch.send(method: "DELETE"')
    expect(swift).toContain('throw MvError(message: error)')
  })

  it('reads DateTime as a date in local time', { timeout: 60_000 }, () => {
    const { result } = build(APP, 'swiftui')
    const swift = file(result, 'Views/App.swift')
    expect(swift).toContain('@State private var today: MvDate = MvDate.now()')
    expect(swift).toContain(
      'MvDate(parts: [Double(2025), 0.0, Double(15), Double(10), Double(30)], utc: false)',
    )
    expect(swift).toContain('launch.time < today.time')
    expect(swift).toContain('today.text(locale: "pt-BR", date: .long)')
    expect(swift).toContain('mvModulo(Int(today.part(.weekday)) + 6, 7) + 1')
    expect(swift).toContain('launch.iso')
  })

  it('animates the condition a Transition holds', { timeout: 60_000 }, () => {
    const { result } = build(APP, 'swiftui')
    expect(file(result, 'Views/App.swift')).toContain(
      '.transition(.slide.combined(with: .opacity))',
    )
  })

  it('writes the same in Compose', { timeout: 60_000 }, () => {
    const { result } = build(APP, 'compose')
    expect(messages(result)).toEqual([])
    const kotlin = file(result, 'ui/App.kt')
    expect(kotlin).toContain('offline = true')
    expect(kotlin).toContain('"DELETE"')
    expect(kotlin).toContain('slideInHorizontally')
    expect(kotlin).toMatch(/MvDate/)
  })

  const REFUSED: [string, string][] = [
    [
      'DateTime made = DateTime.utc(2025, 1, 1);',
      'A DateTime is in local time here: give a UTC time as DateTime.fromMillisecondsSinceEpoch(time).',
    ],
    [
      "String get shown => '$today';",
      'Write a date as text with formatDate(date) or date.toUtc().toIso8601String().',
    ],
    [
      'String get shown => today.toIso8601String();',
      'Write date.toUtc().toIso8601String(): a local date is written without its offset.',
    ],
    [
      "Future<void> load() async {\n    await fetchJson('https://example.com');\n    final found = await fetchJson('https://example.com');\n    text = '$found';\n  }",
      'Say what the answer holds, as in await fetchJson<List<Task>>(url).',
    ],
    [
      "Future<void> load() async {\n    try {\n      text = 'a';\n    } on FormatException catch (error) {\n      text = '$error';\n    }\n  }",
      'Write catch (error), which is given the message of what failed.',
    ],
    [
      "void check() {\n    throw Exception('No');\n  }",
      'throw is written inside a try that catches, or in an async method, for now.',
    ],
    [
      "void load() {\n    fetchJson<Task>('https://example.com');\n  }",
      'fetchJson finishes later: await it in an async method.',
    ],
    [
      "Future<void> save() async {\n    await fetchJson<Task>('https://example.com', method: 'POST', offline: true, body: Task(title: text));\n  }",
      'Only a GET answers from what it kept when the network fails.',
    ],
  ]

  it.each(REFUSED)('refuses %s', { timeout: 60_000 }, (members, message) => {
    const { result } = build(refused(members), 'swiftui')
    expect(messages(result)).toContain(message)
  })

  it.skipIf(!hasSwift)('type-check in Swift', { timeout: 240_000 }, () => {
    const { dir, result } = build(APP, 'swiftui')
    expect(messages(result)).toEqual([])
    const paths = result.files
      .filter(({ path }) => path.endsWith('.swift'))
      .map(({ path, contents }) => {
        const written = join(dir, 'out', path)
        mkdirSync(dirname(written), { recursive: true })
        writeFileSync(written, contents)
        return written
      })
    expect(typecheck(paths, 'mobile').stderr).toBe('')
  })
})
