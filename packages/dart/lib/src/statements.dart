part of 'frontend.dart';

extension Statements on Lower {
  List<Json> body(
    FunctionBody b, {
    bool returns = false,
    bool asynchronous = false,
  }) {
    if ((b.isAsynchronous && !asynchronous) || b.isGenerator)
      fail(b, 'Callbacks must be synchronous.');
    if (b is BlockFunctionBody) return statements(b.block);
    if (b is ExpressionFunctionBody) {
      if (returns)
        return [
          {'kind': 'return', 'value': expr(b.expression), 'span': span(b)},
        ];
      return [action(b.expression)];
    }
    return fail(b, 'A native method needs a body.');
  }

  List<Json> statements(Statement s) {
    if (s is Block && s.parent is Block)
      fail(s, 'Use if/else blocks or a separate method for a local scope.');
    if (s is Block)
      return [for (final child in s.statements) ...statements(child)];
    if (s is ForStatement && s.forLoopParts is ForPartsWithDeclarations) {
      final parts = s.forLoopParts as ForPartsWithDeclarations;
      if (parts.variables.variables.length != 1 ||
          parts.condition == null ||
          parts.updaters.length != 1)
        fail(s, 'Use one initialized numeric counter, condition and update.');
      final variable = local(parts.variables.variables.single);
      final step = action(parts.updaters.single);
      if (!{'integer', 'double'}.contains(variable['type']['kind']) ||
          step['kind'] != 'assign' ||
          step['target']['kind'] != 'local' ||
          step['target']['name'] != variable['name'])
        fail(s, 'The step must update the numeric loop counter.');
      return [
        {
          'kind': 'loop',
          'variable': variable,
          'condition': expr(parts.condition!),
          'step': step,
          'body': statements(s.body),
          'span': span(s),
        },
      ];
    }
    if (s is IfStatement && s.caseClause == null)
      return [
        {
          'kind': 'if',
          'condition': expr(s.expression),
          'then': statements(s.thenStatement),
          'else': s.elseStatement == null
              ? <Json>[]
              : statements(s.elseStatement!),
          'span': span(s),
        },
      ];
    if (s is ReturnStatement)
      return [
        {
          'kind': 'return',
          if (s.expression != null) 'value': expr(s.expression!),
          'span': span(s),
        },
      ];
    if (s is ExpressionStatement) return [action(s.expression)];
    if (s is TryStatement) return [attempt(s)];
    if (s is VariableDeclarationStatement) {
      final list = s.variables;
      if (list.isLate || list.isConst)
        fail(s, 'Use initialized final or var locals.');
      return [
        for (final v in list.variables)
          if (v.initializer is InstanceCreationExpression &&
              isTimer(v.initializer!.staticType))
            ...timerLocal(v)
          else
            local(v),
      ];
    }
    return fail(
      s,
      'Unsupported Dart statement: ${s.toSource()}.',
      'unsupported-statement',
    );
  }

  Json local(VariableDeclaration v) {
    final initial = v.initializer;
    if (initial == null) fail(v, 'Initialize each local when declaring it.');
    final element = v.declaredFragment!.element;
    final value = expr(initial);
    final declaration = {
      'kind': 'let',
      'name': v.name.lexeme,
      'type': type(element.type, v),
      'value': value,
      'mutable': false,
      'span': span(v),
    };
    localDeclarations[element] = declaration;
    return declaration;
  }

  Json place(Expression n) {
    if (n is ParenthesizedExpression) return place(n.expression);
    final value = expr(n);
    if (value['kind'] == 'local' && n is SimpleIdentifier) {
      final declared = localDeclarations[identifierElement(n)];
      if (declared == null)
        fail(
          n,
          'A parameter or loop variable cannot be reassigned or mutated as a list.',
          'unsupported-assignment',
        );
      declared['mutable'] = true;
    }
    if (!{'local', 'state', 'member'}.contains(value['kind']))
      fail(n, 'Assign to state, a local variable, or a model field.');
    return value;
  }

  Json action(Expression n) {
    Json write(Expression dest, String op, Json value) => {
      'kind': 'assign',
      'target': place(dest),
      'operator': op,
      'value': value,
      'span': span(n),
    };
    if (n is ParenthesizedExpression) return action(n.expression);
    if (n is InstanceCreationExpression && isTimer(n.staticType))
      return timer(n);
    if (n is AssignmentExpression &&
        n.operator.lexeme == '=' &&
        n.rightHandSide is InstanceCreationExpression &&
        isTimer(n.rightHandSide.staticType))
      return timer(
        n.rightHandSide as InstanceCreationExpression,
        place(n.leftHandSide),
      );
    if (n is MethodInvocation &&
        n.methodName.name == 'cancel' &&
        n.target != null &&
        isTimer(n.target!.staticType))
      return {'kind': 'stopTimer', 'id': expr(n.target!), 'span': span(n)};
    if (n is AwaitExpression && delayed(n.expression) != null)
      return {
        'kind': 'sleep',
        'delay': delayed(n.expression)!,
        'span': span(n),
      };
    if (n is AssignmentExpression &&
        {'=', '+=', '-=', '*=', '/='}.contains(n.operator.lexeme))
      return write(n.leftHandSide, n.operator.lexeme, expr(n.rightHandSide));
    if (n is PostfixExpression || n is PrefixExpression) {
      final (op, operand) = n is PostfixExpression
          ? (n.operator.lexeme, n.operand)
          : ((n as PrefixExpression).operator.lexeme, n.operand);
      if (op == '++' || op == '--')
        return write(
          operand,
          op == '++' ? '+=' : '-=',
          literal(1, place(operand)['type']),
        );
    }
    if (n is FunctionExpressionInvocation && n.function is SimpleIdentifier) {
      final name = (n.function as SimpleIdentifier).name;
      final field = fields(owner)[name];
      if (field != null && fieldType(field) is FunctionType) {
        return {
          'kind': 'emit',
          'event': eventName(name, n),
          'arguments': [for (final a in n.argumentList.arguments) expr(a)],
          'span': span(n),
        };
      }
    }
    if (n is AwaitExpression && fetchCall(n.expression) != null)
      return fetching(fetchCall(n.expression)!, answered: false);
    if (fetchCall(n) != null)
      fail(
        n,
        'fetchJson finishes later: await it in an async method.',
        'unsupported-expression',
      );
    if (n is ThrowExpression || n is RethrowExpression) return thrown(n);
    if (n is AwaitExpression) return nativeCall(awaitedCall(n), awaited: true);
    if (n is MethodInvocation &&
        n.target == null &&
        n.methodName.name == 'print' &&
        n.methodName.element?.library?.uri.toString() == 'dart:core')
      return {
        'kind': 'log',
        'level': 'log',
        'parts': [for (final a in n.argumentList.arguments) expr(a)],
        'span': span(n),
      };
    if (n is MethodInvocation &&
        (natives.function(n.methodName.element) != null || isBuiltIn(n)))
      return nativeCall(n, awaited: false);
    if (n is MethodInvocation && !n.isCascaded && n.operator?.lexeme != '?.') {
      final name = n.methodName.name,
          args = n.argumentList.arguments,
          target = n.target;
      if (fromVocabulary(n.methodName.element) && name == 'request')
        return httpCall(n);
      if (fromVocabulary(n.methodName.element) && name == 'removeItems')
        return {
          'kind': 'remove',
          'target': place(args[0]),
          'start': expr(args[1]),
          'count': expr(args[2]),
          'span': span(n),
        };
      if (target == null || target is ThisExpression) {
        if (callable(name))
          return {
            'kind': 'call',
            'function': name,
            'arguments': [for (final a in args) expr(a)],
            'span': span(n),
          };
        final field = fields(owner)[name];
        if (field != null && fieldType(field) is FunctionType)
          return {
            'kind': 'emit',
            'event': eventName(name, n),
            'arguments': [for (final a in args) expr(a)],
            'span': span(n),
          };
      } else if (name == 'add' && target.staticType?.isDartCoreList == true) {
        return {
          'kind': 'append',
          'target': place(target),
          'value': expr(args.single),
          'span': span(n),
        };
      }
    }
    return fail(
      n,
      'Unsupported action: ${n.toSource()}.',
      'unsupported-statement',
    );
  }

  /// `try`, with one `catch (error)` that is given the message of what failed,
  /// and `finally`.
  Json attempt(TryStatement s) {
    if (s.catchClauses.length > 1)
      fail(s.catchClauses[1], 'A try has one catch, for now.');
    final clause = s.catchClauses.firstOrNull;
    if (clause != null &&
        (clause.exceptionType != null || clause.stackTraceParameter != null))
      fail(
        clause,
        'Write catch (error), which is given the message of what failed.',
        'unsupported-statement',
      );
    final outer = catching;
    catching = clause != null || outer;
    final tried = statements(s.body);
    catching = outer;
    Json? recover;
    if (clause != null) {
      final error = clause.exceptionParameter;
      if (error != null) caught.add(error.declaredFragment!.element);
      recover = {
        if (error != null) 'error': error.name.lexeme,
        'body': statements(clause.body),
      };
    }
    final finished = s.finallyBlock;
    if (finished != null) {
      final leaving = _Leaving();
      finished.accept(leaving);
      if (leaving.found)
        fail(
          finished,
          'finally cannot return, throw or await, for now.',
          'unsupported-statement',
        );
    }
    return {
      'kind': 'try',
      'body': tried,
      if (recover != null) 'recover': recover,
      if (finished != null) 'always': statements(finished),
      'span': span(s),
    };
  }

  /// `throw Exception(message)`, or the error that a `catch` was given, thrown
  /// again.
  Json thrown(Expression n) {
    if (!awaits && !catching)
      fail(
        n,
        'throw is written inside a try that catches, or in an async method, for now.',
        'unsupported-statement',
      );
    Json again(SimpleIdentifier error) => {
      'kind': 'throw',
      'message': reference(error),
      'span': span(n),
    };
    if (n is RethrowExpression) {
      final name = n.thisOrAncestorOfType<CatchClause>()?.exceptionParameter;
      if (name == null)
        fail(n, 'Name the error that catch is given, as in catch (error).');
      return {
        'kind': 'throw',
        'message': {'kind': 'local', 'name': name.name.lexeme, 'type': string},
        'span': span(n),
      };
    }
    final value = (n as ThrowExpression).expression;
    if (value is SimpleIdentifier && caught.contains(identifierElement(value)))
      return again(value);
    final args = value is InstanceCreationExpression
        ? value.argumentList.arguments
        : null;
    if (value is! InstanceCreationExpression ||
        value.constructorName.type.name.lexeme != 'Exception' ||
        value.constructorName.name != null ||
        args!.length != 1)
      fail(
        value,
        'Throw Exception(message), or the error that catch was given.',
        'unsupported-statement',
      );
    final message = expr(args.single);
    if (message['type']['kind'] != 'string')
      fail(args.single, 'An Exception is given a String.');
    return {'kind': 'throw', 'message': message, 'span': span(n)};
  }

  /// The call to `fetchJson` that a node is.
  MethodInvocation? fetchCall(Expression n) {
    while (n is ParenthesizedExpression) n = n.expression;
    return n is MethodInvocation &&
            n.methodName.name == 'fetchJson' &&
            fromVocabulary(n.methodName.element)
        ? n
        : null;
  }

  /// `await fetchJson<T>(url, …)`: a value when its answer is read, and a
  /// statement that only fails or succeeds otherwise.
  Json fetching(MethodInvocation n, {required bool answered}) {
    if (!awaits)
      fail(n, 'await is written in an async method.', 'unsupported-expression');
    final args = n.argumentList.arguments;
    final options = {
      for (final arg in args.whereType<NamedExpression>())
        arg.name.label.name: arg.expression,
    };
    Never wrong(AstNode at, String message) =>
        fail(at, message, 'invalid-request');
    final method = options['method'];
    final verb = method == null
        ? 'GET'
        : (method is SimpleStringLiteral ? method.value : '');
    if (!{'GET', 'POST', 'PATCH', 'DELETE'}.contains(verb))
      wrong(
        method ?? n,
        'Write GET, POST, PATCH or DELETE as a literal method.',
      );
    final sends = verb == 'POST' || verb == 'PATCH';
    if (options.containsKey('body') != sends ||
        (verb != 'GET' && options.containsKey('query')))
      wrong(n, 'Only GET takes query, and POST and PATCH need body.');
    final offline = options['offline'];
    if (offline != null && offline is! BooleanLiteral)
      wrong(
        offline,
        'Write offline: true, so that the source shows which requests are kept.',
      );
    final kept = offline is BooleanLiteral && offline.value;
    if (kept && verb != 'GET')
      wrong(
        offline,
        'Only a GET answers from what it kept when the network fails.',
      );
    final fields = <String, Object>{
      'method': verb,
      'url': expr(args.firstWhere((a) => a is! NamedExpression)),
      if (options['query'] case final query?) 'query': expr(query),
      if (options['body'] case final body?) 'body': expr(body),
      if (options['headers'] case final headers?) 'headers': record(headers),
      if (kept) 'offline': true,
    };
    if (!answered) return {'kind': 'send', ...fields, 'span': span(n)};
    final answer = n.typeArgumentTypes!.single;
    if (answer is DynamicType || answer is VoidType)
      wrong(
        n,
        'Say what the answer holds, as in await fetchJson<List<Task>>(url).',
      );
    return {'kind': 'fetch', ...fields, 'type': type(answer, n)};
  }

  /// Headers written out, as `{'Authorization': 'Bearer $token'}`.
  Json record(Expression n) {
    if (n is! SetOrMapLiteral || !n.isMap)
      fail(
        n,
        "Write the headers out, as {'Authorization': 'Bearer \$token'}.",
        'invalid-request',
      );
    final entries = <Json>[];
    for (final entry in n.elements) {
      if (entry is! MapLiteralEntry)
        fail(entry, 'Write each header as a name and its value.');
      final key = expr(entry.key), value = expr(entry.value);
      if (key['type']['kind'] != 'string' || value['type']['kind'] != 'string')
        fail(entry, 'A header is a String with a String value.');
      entries.add({'key': key, 'value': value});
    }
    return {
      'kind': 'record',
      'entries': entries,
      'type': {'kind': 'map', 'value': string},
    };
  }

  Json httpCall(MethodInvocation n) {
    final args = n.argumentList.arguments;
    final options = {
      for (final arg in args.whereType<NamedExpression>())
        arg.name.label.name: arg.expression,
    };
    final method = options['method'];
    final verb = method == null
        ? 'GET'
        : (method is SimpleStringLiteral ? method.value : '');
    if (!{'GET', 'POST', 'PATCH', 'DELETE'}.contains(verb) ||
        options.containsKey('body') != {'POST', 'PATCH'}.contains(verb) ||
        (verb != 'GET' && options.containsKey('query')) ||
        (verb == 'GET' && !options.containsKey('onData'))) {
      fail(
        n,
        'GET needs onData, only GET takes query, and POST and PATCH need body.',
        'invalid-request',
      );
    }
    final handlers = <Json>[];
    Json? result;
    for (final option in options.entries.where(
      (entry) => entry.key.startsWith('on'),
    )) {
      final callback = option.value;
      final event = eventName(option.key, callback);
      final signature = callback.staticType;
      if (signature is! FunctionType)
        fail(callback, 'Use a typed request callback.');
      final types = [
        for (final p in signature.formalParameters) type(p.type, callback),
      ];
      if (event == 'data') {
        final wireType = n.typeArgumentTypes!.single;
        if (types.length != 1 ||
            signature.formalParameters.single.type != wireType) {
          fail(
            callback,
            'onData must accept the declared response model.',
            'invalid-request',
          );
        }
        result = type(wireType, n);
      }
      handlers.add({'event': event, ...handler(callback, types)});
    }
    return {
      'kind': 'http',
      'method': verb,
      'url': expr(args.firstWhere((a) => a is! NamedExpression)),
      if (options['query'] case final q?) 'query': expr(q),
      if (options['body'] case final payload?) 'body': expr(payload),
      if (result != null) 'result': result,
      'handlers': handlers,
      'span': span(n),
    };
  }

  /// `onBackgroundRefresh(30, refresh)`: an async method of the component that the app runs
  /// when the system wakes it in the background, every so many minutes at the earliest.
  void background(MethodInvocation call, Json app) {
    const shape =
        'onBackgroundRefresh takes how often, in minutes, and a method of the component: onBackgroundRefresh(30, refresh)';
    if (app.containsKey('background'))
      fail(
        call,
        'A component calls onBackgroundRefresh once',
        'unsupported-background',
      );
    final args = call.argumentList.arguments;
    if (args.length != 2) fail(call, shape, 'unsupported-background');
    final every = args.first, run = args.last;
    if (every is! IntegerLiteral || run is! SimpleIdentifier)
      fail(call, shape, 'unsupported-background');
    if (every.value! < 15)
      fail(
        every,
        'Android runs work in the background every 15 minutes at the most often',
        'unsupported-background',
      );
    final method = members(owner)
        .whereType<MethodDeclaration>()
        .where((m) => m.name.lexeme == run.name)
        .firstOrNull;
    if (method == null ||
        !callable(run.name) ||
        (method.parameters?.parameters.isNotEmpty ?? true))
      fail(run, shape, 'unsupported-background');
    app['background'] = {'minutes': every.value};
    app['refresh'] = {
      'name': '__mvBackground',
      'async': true,
      'parameters': <Json>[],
      'body': [
        {
          'kind': 'call',
          'function': run.name,
          'arguments': <Json>[],
          if (method.body.isAsynchronous) 'awaited': true,
          'span': span(run),
        },
      ],
      'span': span(call),
    };
  }

  /// Lower an explicit closure or a bound method/event with the arguments the caller supplies.
  Json handler(Expression e, List<Json> expected) {
    if (e is FunctionExpression) {
      final names = params(e.parameters).map((p) => p['name']).toList();
      if (names.length != expected.length)
        fail(e, 'Callback arity differs from its event.');
      return {'parameters': names, 'body': body(e.body)};
    }
    if (e is SimpleIdentifier) {
      final name = e.name,
          field = fields(owner)[name],
          event = field != null && fieldType(field) is FunctionType;
      if (!event && !callable(name))
        fail(e, 'Use a component method, event, or inline callback.');
      final args = [
        for (final (i, t) in expected.indexed)
          {'kind': 'local', 'name': 'mvArgument$i', 'type': t},
      ];
      return {
        'parameters': [for (final arg in args) arg['name']],
        'body': [
          {
            'kind': event ? 'emit' : 'call',
            if (event) 'event': eventName(name, e) else 'function': name,
            'arguments': args,
            'span': span(e),
          },
        ],
      };
    }
    return fail(e, 'Use a component method or an inline callback.');
  }

  void observations(
    MethodDeclaration m,
    List<Json> watchers,
    List<Json> effects,
    Json app,
  ) {
    final block = m.body;
    if (block is! BlockFunctionBody)
      fail(
        m,
        'Register watch, watchAll and watchEffect inside an observe block.',
      );
    for (final s in block.block.statements) {
      if (s is! ExpressionStatement || s.expression is! MethodInvocation)
        fail(
          s,
          'observe only registers watchers, effects, onLink and onBackgroundRefresh.',
        );
      final call = s.expression as MethodInvocation;
      final name = call.methodName.name, args = call.argumentList.arguments;
      if (!fromVocabulary(call.methodName.element))
        fail(call, 'Use a Mavis Compiler watch function in observe.');
      if (name == 'onLink') {
        if (app.containsKey('links'))
          fail(call, 'A component calls onLink once', 'unsupported-link');
        app['links'] = {
          'event': 'link',
          ...handler(args.single, [
            {'kind': 'string'},
          ]),
        };
        continue;
      }
      if (name == 'onBackgroundRefresh') {
        background(call, app);
        continue;
      }
      if (name == 'watchEffect') {
        effects.add({
          'body': handler(args.single, [])['body'],
          'span': span(s),
        });
        continue;
      }
      if (name != 'watch' && name != 'watchAll' && name != 'watchPair')
        fail(call, 'Unsupported observer.');
      final immediate = args
          .whereType<NamedExpression>()
          .firstOrNull
          ?.expression;
      if (immediate != null && immediate is! BooleanLiteral)
        fail(immediate, 'immediate must be a boolean literal.');
      final now = immediate is BooleanLiteral && immediate.value;
      final sources = <Json>[];
      Json read(Expression f) {
        if (f is! FunctionExpression || f.body.isAsynchronous)
          fail(f, 'Watch an inline expression.');
        return expr(returned(f.body));
      }

      late final Json changed;
      if (name == 'watch') {
        final source = read(args.first);
        changed = handler(args[1], [source['type'], source['type']]);
        final names = changed['parameters'] as List;
        if (now && names[1] != '_')
          fail(
            args[1],
            'For an immediate watcher, write _ for the unavailable previous value.',
          );
        sources.add({
          'source': source,
          if (names[0] != '_') 'value': names[0],
          if (names[1] != '_') 'previous': names[1],
        });
      } else if (name == 'watchPair') {
        final first = read(args.first), second = read(args[1]);
        changed = handler(args[2], [first['type'], second['type']]);
        for (final (i, source) in [first, second].indexed) {
          final name = changed['parameters'][i];
          sources.add({'source': source, if (name != '_') 'value': name});
        }
      } else {
        final list = args.first;
        if (list is! ListLiteral || list.elements.isEmpty)
          fail(list, 'watchAll needs a nonempty list of reads.');
        for (final f in list.elements) {
          if (f is! Expression)
            fail(f, 'Use an inline expression in watchAll.');
          sources.add({'source': read(f)});
        }
        changed = handler(args[1], []);
      }
      watchers.add({
        'sources': sources,
        'immediate': now,
        'body': changed['body'],
        'span': span(s),
      });
    }
  }

  /// `Timer(duration, work)` and `Timer.periodic(duration, work)`, with where its number goes.
  Json timer(InstanceCreationExpression n, [Json? id]) {
    final args = n.argumentList.arguments;
    if (args.length != 2)
      fail(n, 'A Timer takes a Duration and what to run.', 'unsupported-timer');
    final repeats = n.constructorName.name?.name == 'periodic';
    final work = args[1];
    List<Json> run;
    if (work is FunctionExpression) {
      final given = work.parameters?.parameters ?? [];
      if (given.length > (repeats ? 1 : 0))
        fail(
          work,
          'A Timer gives what it runs nothing to use.',
          'unsupported-timer',
        );
      if (given.isNotEmpty) {
        final name = given.single.name?.lexeme ?? '_';
        if (name != '_' &&
            RegExp(
              '\\b${RegExp.escape(name)}\\b',
            ).hasMatch(work.body.toSource()))
          fail(
            work,
            'Stop a periodic Timer by the field that keeps it, as in ticker?.cancel().',
            'unsupported-timer',
          );
      }
      final before = awaits;
      awaits = work.body.isAsynchronous;
      run = body(work.body, asynchronous: true);
      awaits = before;
    } else if (work is SimpleIdentifier && callable(work.name)) {
      run = [
        {
          'kind': 'call',
          'function': work.name,
          'arguments': <Json>[],
          'span': span(work),
        },
      ];
    } else {
      return fail(
        work,
        'A Timer runs a function written in place, or a method of the component by its name.',
        'unsupported-timer',
      );
    }
    return {
      'kind': 'startTimer',
      'repeats': repeats,
      'delay': duration(args[0]),
      'body': run,
      if (id != null) 'id': id,
      'span': span(n),
    };
  }

  /// `final ticker = Timer(…)`: a local for the number, which the timer is started into.
  List<Json> timerLocal(VariableDeclaration v) {
    final element = v.declaredFragment!.element;
    final declaration = {
      'kind': 'let',
      'name': v.name.lexeme,
      'type': type(element.type, v),
      'value': literal(0, integer),
      'mutable': true,
      'span': span(v),
    };
    localDeclarations[element] = declaration;
    final id = {
      'kind': 'local',
      'name': v.name.lexeme,
      'type': declaration['type'],
    };
    return [
      declaration,
      timer(v.initializer as InstanceCreationExpression, id),
    ];
  }

  /// `Future.delayed(duration)`, which an async method awaits to wait.
  Json? delayed(Expression n) {
    while (n is ParenthesizedExpression) n = n.expression;
    if (n is! InstanceCreationExpression ||
        n.constructorName.name?.name != 'delayed' ||
        n.staticType is! InterfaceType ||
        !(n.staticType as InterfaceType).isDartAsyncFuture)
      return null;
    final args = n.argumentList.arguments;
    if (args.length != 1)
      fail(n, 'Future.delayed takes a Duration alone.', 'unsupported-timer');
    if (!awaits)
      fail(n, 'await is written in an async method.', 'unsupported-expression');
    return duration(args.single);
  }

  /// The milliseconds of a `Duration(…)`, from its named parts.
  Json duration(Expression n) {
    if (n is! InstanceCreationExpression ||
        n.staticType?.element?.name != 'Duration')
      fail(
        n,
        'Write the time as Duration(milliseconds: …), with seconds, minutes or hours.',
        'unsupported-timer',
      );
    const scale = {
      'milliseconds': 1,
      'seconds': 1000,
      'minutes': 60000,
      'hours': 3600000,
    };
    Json? total;
    for (final a in n.argumentList.arguments) {
      if (a is! NamedExpression || !scale.containsKey(a.name.label.name))
        fail(
          a,
          'A Duration is milliseconds, seconds, minutes or hours.',
          'unsupported-timer',
        );
      final value = expr(a.expression);
      final factor = scale[a.name.label.name]!;
      final part = factor == 1
          ? value
          : {
              'kind': 'arithmetic',
              'operator': '*',
              'left': value,
              'right': literal(factor, integer),
              'type': value['type'],
            };
      total = total == null
          ? part
          : {
              'kind': 'arithmetic',
              'operator': '+',
              'left': total,
              'right': part,
              'type': total['type']['kind'] == 'double'
                  ? decimal
                  : part['type'],
            };
    }
    return total ?? literal(0, integer);
  }
}

class _Leaving extends RecursiveAstVisitor<void> {
  bool found = false;

  @override
  void visitReturnStatement(ReturnStatement node) => found = true;

  @override
  void visitThrowExpression(ThrowExpression node) => found = true;

  @override
  void visitRethrowExpression(RethrowExpression node) => found = true;

  @override
  void visitAwaitExpression(AwaitExpression node) => found = true;
}
