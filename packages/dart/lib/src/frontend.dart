import 'dart:io';
import 'package:analyzer/dart/analysis/analysis_context_collection.dart';
import 'package:analyzer/dart/analysis/results.dart';
import 'package:analyzer/dart/analysis/session.dart';
import 'package:analyzer/dart/ast/ast.dart';
import 'package:analyzer/dart/ast/visitor.dart';
import 'package:analyzer/dart/constant/value.dart';
import 'package:analyzer/dart/element/element.dart';
import 'package:analyzer/dart/element/type.dart';
import 'package:analyzer/dart/element/nullability_suffix.dart';
import 'package:analyzer/diagnostic/diagnostic.dart' show Severity;
import 'package:path/path.dart' as p;

part 'dates.dart';
part 'expressions.dart';
part 'natives.dart';
part 'statements.dart';
part 'views.dart';

typedef Json = Map<String, dynamic>;
const vocabulary = 'package:mavis_compiler/mavis_compiler.dart';
const integer = {'kind': 'integer'},
    decimal = {'kind': 'double'},
    string = {'kind': 'string'},
    boolean = {'kind': 'boolean'};
Json literal(Object value, Json type) => {
  'kind': 'literal',
  'value': value,
  'type': type,
};

class Refusal implements Exception {
  final Json diagnostic;
  Refusal(this.diagnostic);
}

class Unit {
  final String root;
  final ResolvedUnitResult result;
  Unit(this.root, this.result);
  String get path =>
      p.posix.joinAll(p.split(p.relative(result.path, from: root)));
  Json position(int offset) {
    final loc = result.lineInfo.getLocation(offset);
    return {'line': loc.lineNumber, 'column': loc.columnNumber};
  }

  Json at(int start, int end) => {
    'file': path,
    'start': position(start),
    'end': position(end),
  };
  Json span(AstNode node) => at(node.offset, node.end);
  Never refuse(
    AstNode node,
    String message, [
    String code = 'unsupported-dart',
  ]) => throw Refusal({'code': code, 'message': message, 'span': span(node)});
}

List<ClassMember> members(ClassDeclaration c) =>
    (c.body as BlockClassBody).members;

/// What a component is called in the module, where it shares its class name with another.
final qualified = Expando<String>();
String className(ClassDeclaration c) =>
    qualified[c] ?? c.namePart.typeName.lexeme;

String _word(String folder) => folder
    .split(RegExp(r'[^A-Za-z0-9]+'))
    .map((w) => w.isEmpty ? w : w[0].toUpperCase() + w.substring(1))
    .join();

/// Names for components that share a class name, each qualified by the nearest folder that tells
/// them apart, or by its whole path of folders when no one folder does.
Map<String, String> qualifiedNames(List<(String path, String name)> files) {
  final byName = <String, List<String>>{};
  for (final (path, name) in files) {
    (byName[name] ??= []).add(path);
  }
  final named = <String, String>{}, taken = <String>{};
  for (final MapEntry(key: name, value: paths) in byName.entries) {
    if (paths.length > 1) continue;
    named[paths.single] = name;
    taken.add(name);
  }
  final capital = RegExp(r'^[A-Z]');
  for (final MapEntry(key: name, value: paths) in byName.entries) {
    if (paths.length < 2) continue;
    final folders = [
      for (final path in paths) path.split('/').reversed.skip(1).toList(),
    ];
    final deepest = folders
        .map((f) => f.length)
        .reduce((a, b) => a > b ? a : b);
    List<String>? chosen;
    for (var depth = 0; depth < deepest && chosen == null; depth++) {
      final words = [
        for (final f in folders) _word(depth < f.length ? f[depth] : ''),
      ];
      if (words.every(capital.hasMatch) && words.toSet().length == words.length)
        chosen = [for (final w in words) w + name];
    }
    chosen ??= [for (final f in folders) f.reversed.map(_word).join() + name];
    if (!chosen.every(capital.hasMatch) ||
        chosen.toSet().length < chosen.length)
      continue;
    for (final (i, each) in chosen.indexed) {
      if (taken.add(each)) named[paths[i]] = each;
    }
  }
  return named;
}

bool fromVocabulary(Element? e) => e?.library?.uri.toString() == vocabulary;

/// The `DateTime` of `dart:core`, which is a date of the other frontends.
bool isDate(DartType? t) =>
    t is InterfaceType &&
    t.element.name == 'DateTime' &&
    t.element.library.isDartCore;
const date = {'kind': 'date'};

/// The `Timer` of `dart:async`, which is kept as the number that stops it.
bool isTimer(DartType? t) =>
    t is InterfaceType &&
    t.element.name == 'Timer' &&
    t.element.library.uri.toString() == 'dart:async';
bool isComponent(ClassDeclaration c) =>
    fromVocabulary(c.extendsClause?.superclass.element) &&
    c.extendsClause!.superclass.name.lexeme == 'Component';

Json dartType(
  Unit unit,
  Map<String, ClassDeclaration> classes,
  DartType? t,
  AstNode site, {
  bool iterable = false,
}) {
  if (t is InterfaceType &&
      t.nullabilitySuffix == NullabilitySuffix.question &&
      !t.isDartCoreNull) {
    final inner = plainType(unit, classes, t, site, iterable);
    if (inner != null) return {'kind': 'optional', 'of': inner};
  }
  if (t is InterfaceType && t.nullabilitySuffix == NullabilitySuffix.none) {
    final inner = plainType(unit, classes, t, site, iterable);
    if (inner != null) return inner;
  }
  return unit.refuse(
    site,
    'Unsupported Dart type $t. Use bool, int, double, String, List<T>, a plain model, or one of them with ?.',
    'unsupported-type',
  );
}

/// What a Dart type is, whether or not it may be null.
Json? plainType(
  Unit unit,
  Map<String, ClassDeclaration> classes,
  InterfaceType t,
  AstNode site,
  bool iterable,
) {
  {
    if (t.isDartCoreBool) return boolean;
    if (t.isDartCoreString) return string;
    if (t.isDartCoreInt) return integer;
    if (t.isDartCoreDouble) return decimal;
    if (t.isDartCoreList || (iterable && t.isDartCoreIterable))
      return {
        'kind': 'array',
        'element': dartType(unit, classes, t.typeArguments.single, site),
      };
    final name = t.element.name;
    if (isTimer(t)) return integer;
    if (isDate(t)) return date;
    final declared = classes[name];
    if (declared != null && !isComponent(declared) && !isNativeView(declared))
      return {'kind': 'object', 'name': name};
  }
  return null;
}

String eventOf(Unit unit, String field, AstNode site) {
  if (!RegExp(r'^on[A-Z]').hasMatch(field))
    unit.refuse(site, 'Name event callbacks onEvent, for example onSave.');
  return field[2].toLowerCase() + field.substring(3);
}

/// Resolve the reachable libraries once, then lower children before their parents.
Future<Json> lowerApp(String root, List<String> files) async {
  final entries = files.map((f) => p.normalize(p.join(root, f))).toList();
  final diagnostics = <Json>[], drafts = <Json>[], models = <Json>[];
  final natives = NativeTable(), reached = <Json>[], requirements = <Json>[];
  Json output() => {
    'diagnostics': diagnostics,
    'drafts': drafts,
    'models': models,
    'natives': reached,
    'requirements': requirements,
  };
  final missing = entries.where((f) => !File(f).existsSync());
  for (final file in missing) {
    const pos = {'line': 1, 'column': 1};
    diagnostics.add({
      'code': 'missing-source',
      'message': 'Cannot read $file',
      'span': {'file': p.relative(file, from: root), 'start': pos, 'end': pos},
    });
  }
  if (diagnostics.isNotEmpty) return output();
  final collection = AnalysisContextCollection(
    includedPaths: entries,
    sdkPath: p.dirname(p.dirname(Platform.resolvedExecutable)),
  );
  final units = <String, Unit>{}, names = <String, ClassDeclaration>{};
  final components = <(Unit, ClassDeclaration)>[];
  final active = <String>{};
  Future<void> read(String file, AnalysisSession session) async {
    if (units.containsKey(file)) return;
    active.add(file);
    final result = await session.getResolvedUnit(file);
    if (result is! ResolvedUnitResult)
      throw StateError('Dart could not resolve $file');
    final unit = Unit(root, result);
    for (final d in result.diagnostics.where(
      (d) => d.severity == Severity.error,
    )) {
      diagnostics.add({
        'code': 'dart-type',
        'message': d.message,
        'span': unit.at(d.offset, d.offset + d.length),
      });
    }
    for (final directive in result.unit.directives) {
      if (directive is! ImportDirective)
        unit.refuse(
          directive,
          'Use imports for local Dart libraries and the Mavis Compiler vocabulary.',
        );
      final uri = directive.uri.stringValue;
      if (directive.configurations.isNotEmpty ||
          directive.deferredKeyword != null)
        unit.refuse(
          directive,
          'Conditional and deferred imports are unsupported.',
        );
      if (uri == vocabulary) continue;
      final parsed = uri == null ? null : Uri.tryParse(uri);
      if (parsed == null ||
          parsed.hasScheme ||
          parsed.hasAuthority ||
          parsed.hasQuery ||
          parsed.hasFragment ||
          p.isAbsolute(uri!) ||
          !uri.endsWith('.dart'))
        unit.refuse(
          directive,
          'Import a relative .dart file or $vocabulary.',
          'unsupported-import',
        );
      final child = p.normalize(p.join(p.dirname(file), parsed.toFilePath()));
      if (active.contains(child))
        unit.refuse(
          directive,
          'Circular Dart imports are unsupported.',
          'unsupported-import',
        );
      if (File(child).existsSync()) await read(child, session);
    }
    for (final c in result.unit.declarations) {
      if (c is FunctionDeclaration && c.externalKeyword != null) {
        final name = c.name.lexeme;
        if (names.containsKey(name) || natives.has(name))
          unit.refuse(c, 'The app already declares $name.', 'duplicate-native');
        natives.functions[name] = (unit, c);
        continue;
      }
      if (c is TopLevelVariableDeclaration &&
          c.variables.variables.length == 1 &&
          c.variables.variables.single.name.lexeme == 'requirements') {
        natives.requirements[unit] = c;
        continue;
      }
      if (c is! ClassDeclaration || c.body is! BlockClassBody)
        unit.refuse(
          c,
          'Declare components, plain model classes and natives in Dart source files.',
        );
      final name = className(c);
      if (isComponent(c)) {
        components.add((unit, c));
        continue;
      }
      if (names.containsKey(name) || natives.has(name))
        unit.refuse(
          c,
          'The app already declares a class named $name.',
          'duplicate-component',
        );
      names[name] = c;
      if (isNativeView(c)) natives.views[name] = (unit, c);
    }
    active.remove(file);
    units[file] = unit;
  }

  try {
    for (final file in entries) {
      await read(file, collection.contextFor(file).currentSession);
    }
    if (diagnostics.isNotEmpty) return output();
    final given = qualifiedNames([
      for (final (unit, c) in components) (unit.path, className(c)),
    ]);
    for (final (unit, c) in components) {
      final name = given[unit.path];
      if (name == null || names.containsKey(name) || natives.has(name))
        unit.refuse(
          c,
          'The app already declares a class named ${className(c)}.',
          'duplicate-component',
        );
      qualified[c] = name;
      names[name] = c;
    }
    final declarations = <Lower>[];
    for (final unit in units.values) {
      final classes = unit.result.unit.declarations
          .whereType<ClassDeclaration>();
      final components = classes.where(isComponent);
      if (components.length > 1 ||
          (entries.contains(unit.result.path) && components.isEmpty)) {
        unit.refuse(
          unit.result.unit,
          'Each Dart component entry must declare exactly one class extending Component.',
        );
      }
      for (final c in classes) {
        if (isNativeView(c)) continue;
        final lower = Lower(unit, c, names, natives);
        lower.checkClass();
        declarations.add(lower);
      }
    }
    for (final lower in declarations) {
      if (isComponent(lower.owner)) {
        drafts.add(lower.component());
      } else {
        models.add(lower.model());
      }
    }
    reached.addAll(natives.lower(names));
    requirements.addAll(natives.required());
  } on Refusal catch (e) {
    diagnostics.add(e.diagnostic);
  } finally {
    await collection.dispose();
  }
  return output();
}

class Lower {
  final Unit unit;
  final localDeclarations = <Element, Json>{};
  final ClassDeclaration owner;
  final Map<String, ClassDeclaration> classes;
  final NativeTable natives;

  /// Whether the method being lowered is async, which is where natives are awaited.
  bool awaits = false;

  /// Whether a `try` that catches is around the statements being lowered.
  bool catching = false;

  /// The errors that a `catch` names, which are read as their message.
  final caught = <Element>{};
  Lower(this.unit, this.owner, this.classes, this.natives);
  Json span(AstNode node) => unit.span(node);
  Never fail(
    AstNode node,
    String message, [
    String code = 'unsupported-dart',
  ]) => unit.refuse(node, message, code);
  Map<String, VariableDeclaration> fields(ClassDeclaration c) => {
    for (final field in members(c).whereType<FieldDeclaration>())
      for (final v in field.fields.variables) v.name.lexeme: v,
  };
  Map<String, MethodDeclaration> get methods => {
    for (final m in members(owner).whereType<MethodDeclaration>())
      m.name.lexeme: m,
  };
  bool callable(String name) =>
      name != 'build' && name != 'observe' && methods[name]?.isGetter == false;

  DartType? fieldType(VariableDeclaration v) =>
      v.declaredFragment?.element.type;
  Json type(DartType? t, AstNode site, {bool iterable = false}) =>
      dartType(unit, classes, t, site, iterable: iterable);

  void checkClass() {
    if (owner.namePart is! NameWithTypeParameters ||
        (owner.namePart as NameWithTypeParameters).typeParameters != null ||
        owner.implementsClause != null ||
        owner.withClause != null ||
        (!isComponent(owner) && owner.extendsClause != null) ||
        owner.abstractKeyword != null)
      fail(
        owner,
        'Use a concrete component or a plain model without inheritance or type parameters.',
      );
    final constructors = members(
      owner,
    ).whereType<ConstructorDeclaration>().toList();
    if (constructors.length > 1)
      fail(constructors.last, 'Only one unnamed constructor is supported.');
    final initialized = <String>{};
    for (final ctor in constructors) {
      if (ctor.name != null ||
          ctor.factoryKeyword != null ||
          ctor.redirectedConstructor != null ||
          ctor.initializers.isNotEmpty ||
          ctor.body is! EmptyFunctionBody)
        fail(
          ctor,
          'Constructors only declare named field parameters and super.key or grid placement.',
        );
      for (var arg in ctor.parameters.parameters) {
        if (arg is DefaultFormalParameter) {
          if (arg.defaultValue != null)
            fail(arg, 'Defaults in constructors are unsupported.');
          arg = arg.parameter;
        }
        if (arg is SuperFormalParameter &&
            {
              'key',
              'row',
              'col',
              'rowSpan',
              'colSpan',
            }.contains(arg.name.lexeme))
          continue;
        if (arg is! FieldFormalParameter ||
            !arg.isNamed ||
            !arg.isRequiredNamed)
          fail(arg, 'Use required named field parameters.');
        initialized.add(arg.name.lexeme);
      }
    }
    for (final member in members(owner)) {
      if (member is ConstructorDeclaration) continue;
      if (member is FieldDeclaration) {
        if (member.isStatic || member.fields.isLate || member.fields.isConst)
          fail(member, 'Static, late and const fields are unsupported.');
        for (final v in member.fields.variables) {
          final parameter = initialized.contains(v.name.lexeme);
          if (!isComponent(owner) && (!parameter || v.initializer != null))
            fail(
              v,
              'Give every model field a required named constructor parameter.',
            );
          final optional =
              !parameter &&
              v.initializer == null &&
              !member.fields.isFinal &&
              v.declaredFragment?.element.type.nullabilitySuffix ==
                  NullabilitySuffix.question;
          if (isComponent(owner) &&
              !optional &&
              (parameter ? !member.fields.isFinal : v.initializer == null))
            fail(
              v,
              'Use final constructor fields for props and initialized fields for state.',
            );
        }
      } else if (member is! MethodDeclaration ||
          !isComponent(owner) ||
          member.isStatic ||
          member.isSetter ||
          member.isOperator ||
          member.typeParameters != null ||
          member.body.isGenerator) {
        fail(
          member,
          'This member cannot be represented in a native component.',
        );
      }
    }
  }

  String eventName(String field, AstNode site) => eventOf(unit, field, site);

  /// The fields that the constructor of a class takes, which are props.
  Set<String> parameters(ClassDeclaration c) => {
    for (final member in members(c))
      if (member is ConstructorDeclaration)
        for (final arg in member.parameters.parameters)
          if ((arg is DefaultFormalParameter ? arg.parameter : arg)
              is FieldFormalParameter)
            arg.name!.lexeme,
  };

  Json model() => {
    'name': className(owner),
    'fields': [
      for (final e in fields(owner).entries)
        {'name': e.key, 'type': type(fieldType(e.value), e.value)},
    ],
    'span': span(owner),
  };
  List<Json> params(FormalParameterList? list) => [
    for (final arg in list?.parameters ?? <FormalParameter>[]) parameter(arg),
  ];
  Json parameter(FormalParameter arg) {
    if (!arg.isRequiredPositional || arg.name == null)
      fail(arg, 'Use required positional parameters in callbacks and methods.');
    return {
      'name': arg.name!.lexeme,
      'type': type(arg.declaredFragment?.element.type, arg),
    };
  }

  Json component() {
    final props = <Json>[],
        events = <Json>[],
        state = <Json>[],
        computed = <Json>[],
        functions = <Json>[],
        watchers = <Json>[],
        effects = <Json>[],
        styles = <Json>[];
    for (final a in owner.metadata) {
      final args = a.arguments?.arguments;
      if (!fromVocabulary(a.element) ||
          a.name.toSource().split('.').last != 'Stylesheet' ||
          args == null ||
          args.length != 1 ||
          args.first is! SimpleStringLiteral)
        fail(a, 'Use @Stylesheet with a relative CSS filename.');
      final path = (args.first as SimpleStringLiteral).value;
      if (p.isAbsolute(path) || !path.endsWith('.css'))
        fail(a, 'Stylesheet takes a relative .css path.');
      styles.add({
        'path': p.normalize(p.join(p.dirname(unit.path), path)),
        'span': span(a),
      });
    }
    for (final e in fields(owner).entries) {
      final v = e.value, t = fieldType(v), init = v.initializer;
      final base = {'name': e.key, 'span': span(v)};
      if (init == null && t is FunctionType) {
        if (t.returnType is! VoidType ||
            t.formalParameters.any((p) => !p.isRequiredPositional))
          fail(
            v,
            'Events have required positional parameters and return void.',
          );
        events.add({
          ...base,
          'name': eventName(e.key, v),
          'parameters': [
            for (final (i, a) in t.formalParameters.indexed)
              {'name': a.name ?? 'value$i', 'type': type(a.type, v)},
          ],
        });
      } else if (init == null && !parameters(owner).contains(e.key)) {
        final held = type(t, v);
        state.add({
          ...base,
          'type': held,
          'initial': {'kind': 'nothing', 'type': held},
        });
      } else if (init == null) {
        props.add({...base, 'type': type(t, v)});
      } else {
        String? storageKey;
        Expression seed = init;
        if (init is MethodInvocation &&
            fromVocabulary(init.methodName.element) &&
            init.methodName.name == 'stored') {
          final args = init.argumentList.arguments;
          if (args.length != 2 || args.first is! SimpleStringLiteral)
            fail(
              init,
              'stored needs a literal key and a default value.',
              'invalid-storage',
            );
          storageKey = (args.first as SimpleStringLiteral).value;
          if (storageKey.trim().isEmpty)
            fail(
              args.first,
              'A storage key cannot be empty.',
              'invalid-storage',
            );
          seed = args[1];
        }
        final initial = expr(seed);
        if (!constantInitial(initial))
          fail(
            init,
            'Initialize state with literal values, lists, model constructors or a DateTime.',
          );
        state.add({
          ...base,
          'type': type(t, v),
          'initial': initial,
          if (storageKey != null) 'storageKey': storageKey,
        });
      }
    }
    final app = <String, Object?>{};
    final build = methods['build'];
    if (build == null) fail(owner, 'A component needs a build method.');
    for (final m in methods.values) {
      final name = m.name.lexeme;
      if ({'build', 'observe'}.contains(name) &&
          (m.parameters?.parameters.isNotEmpty ?? true))
        fail(m, 'build and observe take no parameters.');
      if (name == 'build') continue;
      if (name == 'observe') {
        observations(m, watchers, effects, app);
        continue;
      }
      final rt = m.declaredFragment?.element.returnType;
      if (m.isGetter) {
        computed.add({
          'name': name,
          'type': type(rt, m),
          'value': expr(returned(m.body)),
          'span': span(m),
        });
      } else {
        final isAsync = m.body.isAsynchronous;
        if (isAsync &&
            (rt is! InterfaceType ||
                !rt.isDartAsyncFuture ||
                rt.typeArguments.single is! VoidType))
          fail(
            m,
            'An async method awaits natives and gives nothing back, for now.',
            'unsupported-function',
          );
        final hasResult = !isAsync && rt is! VoidType;
        awaits = isAsync;
        functions.add({
          'name': name,
          if (isAsync) 'async': true,
          'parameters': params(m.parameters),
          if (hasResult) 'result': type(rt, m),
          'body': body(m.body, returns: hasResult, asynchronous: isAsync),
          'span': span(m),
        });
        awaits = false;
      }
    }
    return {
      'declared': {
        'name': className(owner),
        'props': props,
        'events': events,
        'models': <Json>[],
        'state': state,
        'computed': computed,
        'functions': [...functions, ?app['refresh']],
        'watchers': watchers,
        'effects': effects,
        if (app['links'] case final links?) 'links': links,
        if (app['background'] case final background?) 'background': background,
        'span': span(owner),
      },
      'root': view(returned(build.body)),
      'styles': styles,
    };
  }

  Expression returned(FunctionBody b) {
    if (b is ExpressionFunctionBody) return b.expression;
    if (b is BlockFunctionBody && b.block.statements.length == 1) {
      final s = b.block.statements.first;
      if (s is ReturnStatement && s.expression != null) return s.expression!;
    }
    return fail(b, 'Return one expression here.');
  }

  bool constantInitial(Json e) => switch (e['kind']) {
    'literal' || 'nothing' => true,
    'negation' => constantInitial(e['operand']),
    'makeDate' => switch (e['from']['kind']) {
      'now' => true,
      'time' => constantInitial(e['from']['time']),
      _ => (e['from']['parts'] as List).every((v) => constantInitial(v)),
    },
    'arithmetic' => constantInitial(e['left']) && constantInitial(e['right']),
    'convert' => constantInitial(e['value']),
    'array' => (e['elements'] as List).every((v) => constantInitial(v)),
    'object' => (e['fields'] as List).every((v) => constantInitial(v['value'])),
    _ => false,
  };
}
