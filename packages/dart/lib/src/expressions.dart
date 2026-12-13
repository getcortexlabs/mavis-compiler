part of 'frontend.dart';

extension Expressions on Lower {
  Json expr(Expression n) {
    Json t() => type(n.staticType, n);
    if (n is ParenthesizedExpression) return expr(n.expression);
    if (n is SimpleStringLiteral) return literal(n.value, string);
    if (n is BooleanLiteral) return literal(n.value, boolean);
    if (n is IntegerLiteral) {
      final value = n.value;
      if (value == null || value.abs() > 9007199254740991)
        fail(n, 'Integer literals must fit the exact native compiler range.');
      return literal(value, t());
    }
    if (n is DoubleLiteral && n.value.isFinite)
      return literal(n.value, decimal);
    if (n is SimpleIdentifier) return reference(n);
    if (n is NullLiteral) return nothing(n);
    if (n is PostfixExpression && n.operator.lexeme == '!') {
      final value = expr(n.operand);
      if (value['type']['kind'] != 'optional') return value;
      return {'kind': 'unwrap', 'value': value, 'type': value['type']['of']};
    }
    if (n is BinaryExpression && n.operator.lexeme == '??')
      return {
        'kind': 'coalesce',
        'value': expr(n.leftOperand),
        'fallback': expr(n.rightOperand),
        'type': t(),
      };
    if (n is BinaryExpression &&
        {'==', '!='}.contains(n.operator.lexeme) &&
        (n.leftOperand is NullLiteral || n.rightOperand is NullLiteral)) {
      final value = expr(
        n.leftOperand is NullLiteral ? n.rightOperand : n.leftOperand,
      );
      if (value['type']['kind'] != 'optional')
        fail(n, 'Only a value that may be null is compared with null.');
      final present = {'kind': 'present', 'value': value, 'type': boolean};
      return n.operator.lexeme == '!='
          ? present
          : {'kind': 'not', 'operand': present, 'type': boolean};
    }
    if (n is PrefixedIdentifier) return member(n.prefix, n.identifier);
    if (n is PropertyAccess && n.target != null && n.operator.lexeme == '.')
      return member(n.target!, n.propertyName);
    if (n is StringInterpolation) {
      final parts = <Json>[];
      for (final piece in n.elements) {
        if (piece is InterpolationString) {
          if (piece.value.isNotEmpty) parts.add(literal(piece.value, string));
        }
        if (piece is InterpolationExpression) {
          final value = expr(piece.expression);
          if (value['type']['kind'] == 'date')
            fail(
              piece,
              'Write a date as text with formatDate(date) or date.toIso8601String().',
              'unsupported-date',
            );
          if (!{'integer', 'string', 'boolean'}.contains(value['type']['kind']))
            fail(
              piece,
              'Format doubles with fixed or numberText before interpolation.',
            );
          parts.add(value);
        }
      }
      return interpolation(parts);
    }
    if (n is ListLiteral) {
      if (n.constKeyword != null)
        fail(n, 'Const lists have immutable identity and are unsupported.');
      final ty = t(), values = <Json>[], parts = <Json>[];
      void flush() {
        if (values.isNotEmpty) {
          parts.add({'kind': 'array', 'elements': values.toList(), 'type': ty});
          values.clear();
        }
      }

      for (final item in n.elements) {
        if (item is SpreadElement && !item.isNullAware) {
          flush();
          parts.add(expr(item.expression));
        } else if (item is Expression) {
          values.add(expr(item));
        } else {
          fail(item, 'Use list literals, spreads, or a collection transform.');
        }
      }
      if (parts.isEmpty)
        return {'kind': 'array', 'elements': values, 'type': ty};
      flush();
      return {'kind': 'concat', 'parts': parts, 'type': ty};
    }
    if (n is InstanceCreationExpression && isDate(n.staticType))
      return makeDate(n);
    if (n is InstanceCreationExpression) {
      final name = n.constructorName.type.name.lexeme, c = classes[name];
      if (c == null ||
          isComponent(c) ||
          n.constructorName.name != null ||
          n.isConst)
        fail(n, 'Use a fresh plain model with named fields.');
      final supplied = named(n.argumentList);
      final args = {
        for (final entry in supplied.entries) entry.key: expr(entry.value),
      };
      final keys = fields(c).keys;
      if (args.keys.join(',') != keys.join(',') &&
          args.values.any(invokesMethod)) {
        fail(
          n,
          'Keep constructor arguments in field order when they call component methods.',
        );
      }
      return {
        'kind': 'object',
        'type': t(),
        'fields': [
          for (final key in keys) {'name': key, 'value': args[key]!},
        ],
      };
    }
    if (n is ConditionalExpression)
      return {
        'kind': 'conditional',
        'condition': expr(n.condition),
        'then': expr(n.thenExpression),
        'else': expr(n.elseExpression),
        'type': t(),
      };
    if (n is PrefixExpression && {'!', '-'}.contains(n.operator.lexeme))
      return {
        'kind': n.operator.lexeme == '!' ? 'not' : 'negation',
        'operand': expr(n.operand),
        'type': t(),
      };
    if (n is IndexExpression &&
        !n.isNullAware &&
        n.target?.staticType?.isDartCoreList == true) {
      return {
        'kind': 'subscript',
        'of': expr(n.target!),
        'index': expr(n.index),
        'type': t(),
      };
    }
    if (n is BinaryExpression) {
      final op = n.operator.lexeme;
      var a = expr(n.leftOperand), b = expr(n.rightOperand);
      final kind = switch (op) {
        '+' || '-' || '*' || '/' || '%' => 'arithmetic',
        '==' || '!=' || '<' || '<=' || '>' || '>=' => 'comparison',
        '&&' || '||' => 'logical',
        _ => fail(n, 'Operator $op is unsupported.'),
      };
      if (op == '+' && n.staticType!.isDartCoreString)
        return interpolation([a, b]);
      if (a['type']['kind'] == 'date' || b['type']['kind'] == 'date') {
        if (!{'==', '!='}.contains(op) ||
            a['type']['kind'] != b['type']['kind'])
          fail(
            n,
            'Compare dates with isBefore, isAfter or ==.',
            'unsupported-date',
          );
        a = timeOf(a);
        b = timeOf(b);
      }
      if (a['type']['kind'] == 'array' || b['type']['kind'] == 'array')
        fail(n, 'List identity comparisons are unsupported.');
      if (a['type']['kind'] == 'integer' &&
          (b['type']['kind'] == 'double' || op == '/'))
        a = asDouble(a);
      if (b['type']['kind'] == 'integer' &&
          (a['type']['kind'] == 'double' || op == '/'))
        b = asDouble(b);
      return {
        'kind': kind,
        'operator': op == '%' ? 'modulo' : op,
        'left': a,
        'right': b,
        'type': t(),
      };
    }
    if (n is AwaitExpression && fetchCall(n.expression) != null)
      return fetching(fetchCall(n.expression)!, answered: true);
    if (n is AwaitExpression)
      return nativeCall(awaitedCall(n), awaited: true, value: true);
    if (fetchCall(n) != null)
      fail(
        n,
        'fetchJson finishes later: await it in an async method.',
        'unsupported-expression',
      );
    if (n is MethodInvocation &&
        (natives.function(n.methodName.element) != null || isBuiltIn(n)))
      return nativeCall(n, awaited: false, value: true);
    if (n is MethodInvocation) return invocation(n);
    return fail(
      n,
      'Unsupported Dart expression: ${n.toSource()}.',
      'unsupported-expression',
    );
  }

  // Native model initializers take fields in declaration order.
  bool invokesMethod(Object? value) => value is List
      ? value.any(invokesMethod)
      : value is Map &&
            (value['kind'] == 'invoke' || value.values.any(invokesMethod));

  Json interpolation(List<Json> parts) =>
      parts.length == 1 && parts.first['type']['kind'] == 'string'
      ? parts.first
      : {'kind': 'interpolation', 'parts': parts, 'type': string};
  Json asDouble(Json value) => {
    'kind': 'convert',
    'value': value,
    'type': decimal,
  };
  Map<String, Expression> named(ArgumentList list) {
    final args = <String, Expression>{};
    for (final arg in list.arguments) {
      if (arg is! NamedExpression) fail(arg, 'Use named arguments here.');
      args[arg.name.label.name] = arg.expression;
    }
    return args;
  }

  Element? identifierElement(SimpleIdentifier n) {
    final parent = n.parent;
    return n.element ??
        (parent is AssignmentExpression ? parent.writeElement : null);
  }

  /// `null`, as the type of where it is written: a variable, an assignment, an argument or what
  /// a function gives back.
  Json nothing(NullLiteral n) {
    final parent = n.parent;
    DartType? wanted;
    if (parent is VariableDeclaration)
      wanted = parent.declaredFragment?.element.type;
    else if (parent is AssignmentExpression && parent.rightHandSide == n)
      wanted = parent.writeType;
    else if (parent is ArgumentList || parent is NamedExpression)
      wanted = n.correspondingParameter?.type;
    else if (parent is ReturnStatement || parent is ExpressionFunctionBody) {
      final function = n.thisOrAncestorOfType<FunctionBody>()?.parent;
      final returned = function is MethodDeclaration
          ? function.declaredFragment?.element.returnType
          : function is FunctionExpression
          ? function.declaredFragment?.element.returnType
          : null;
      wanted = returned is InterfaceType && returned.isDartAsyncFuture
          ? returned.typeArguments.single
          : returned;
    }
    final written = wanted == null ? null : type(wanted, n);
    if (written == null || written['kind'] != 'optional')
      fail(
        n,
        'null is written where a value may be missing, as String? name = null.',
      );
    return {'kind': 'nothing', 'type': written};
  }

  Json reference(SimpleIdentifier n) {
    final elem = identifierElement(n), name = n.name;
    if (caught.contains(elem))
      return {'kind': 'local', 'name': name, 'type': string};
    final kind = elem is LocalVariableElement || elem is FormalParameterElement
        ? 'local'
        : fields(owner).containsKey(name)
        ? (fields(owner)[name]!.initializer == null &&
                  parameters(owner).contains(name)
              ? 'prop'
              : 'state')
        : methods[name]?.isGetter == true
        ? 'computed'
        : fail(n, 'Unknown native value $name.');
    final declared = elem is VariableElement
        ? elem.type
        : fields(owner)[name]?.declaredFragment?.element.type;
    final written = type(declared ?? n.staticType, n);
    final value = {'kind': kind, 'name': name, 'type': written};
    final promoted = n.staticType;
    if (written['kind'] == 'optional' &&
        promoted != null &&
        promoted.nullabilitySuffix == NullabilitySuffix.none)
      return {'kind': 'unwrap', 'value': value, 'type': written['of']};
    return value;
  }

  Json member(Expression target, SimpleIdentifier name) {
    if (target is ThisExpression) return reference(name);
    final of = expr(target), ty = of['type']['kind'], s = name.name;
    if (ty == 'object' && fields(classes[of['type']['name']]!).containsKey(s))
      return {
        'kind': 'member',
        'of': of,
        'name': s,
        'type': type(fieldType(fields(classes[of['type']['name']]!)[s]!), name),
      };
    if ({'string', 'array'}.contains(ty)) {
      final length = {'kind': 'length', 'of': of, 'type': integer};
      if (s == 'length') return length;
      if (s == 'isEmpty' || s == 'isNotEmpty')
        return {
          'kind': 'comparison',
          'operator': s == 'isEmpty' ? '==' : '!=',
          'left': length,
          'right': literal(0, integer),
          'type': boolean,
        };
    }
    if (ty == 'double' && s == 'isNaN')
      return {'kind': 'isNaN', 'operand': of, 'type': boolean};
    if (ty == 'date') {
      if (dateMember(of, s) case final part?) return part;
    }
    return fail(name, 'Unsupported property $s.');
  }

  /// The call to a native that finishes later, which is all that is awaited.
  MethodInvocation awaitedCall(AwaitExpression n) {
    var call = n.expression;
    while (call is ParenthesizedExpression) call = call.expression;
    final native = call is MethodInvocation
        ? natives.function(call.methodName.element)
        : null;
    if (!isBuiltIn(call) &&
        (native == null ||
            !native.$2.declaredFragment!.element.returnType.isDartAsyncFuture))
      fail(
        n,
        'Only a call to a native function that finishes later is awaited, for now.',
        'unsupported-expression',
      );
    if (!awaits)
      fail(n, 'await is written in an async method.', 'unsupported-expression');
    return call as MethodInvocation;
  }

  /// A call to a native function, as a value or as a statement.
  Json nativeCall(
    MethodInvocation n, {
    required bool awaited,
    bool value = false,
  }) {
    final name = n.methodName.name;
    if (isBuiltIn(n)) {
      final later = !settledBuiltIns.contains(name);
      if (!awaited && later)
        fail(
          n,
          '$name finishes later: await it in an async method.',
          'unsupported-expression',
        );
      natives.builtIns.putIfAbsent(name, () => span(n));
      if (name == 'takePhoto') askedCamera(unit, n, natives);
      askedReason(unit, n, natives);
      if (name == 'requestPushToken') askedPush(unit, n, natives);
      if (name == 'scheduleNotification' || name == 'cancelNotification')
        askedNotifications(unit, n, natives);
      if (const {
        'authenticate',
        'signInWithApple',
        'signInWithGoogle',
      }.contains(name))
        askedSignIn(unit, n, natives);
      if (const {
        'productPrice',
        'purchase',
        'isPurchased',
        'restorePurchases',
      }.contains(name))
        askedPurchases(unit, n, natives);
      final arguments = switch (name) {
        'requestPermission' => [
          literal(askedPermission(unit, n, natives), string),
        ],
        'scheduleNotification' => [
          for (final (i, argument) in n.argumentList.arguments.indexed)
            switch (expr(argument)) {
              final given when i == 3 && given['type']['kind'] == 'integer' =>
                asDouble(given),
              final given => given,
            },
        ],
        'takePhoto' ||
        'cancelNotification' ||
        'reportError' ||
        'productPrice' ||
        'purchase' ||
        'isPurchased' ||
        'authenticate' ||
        'signInWithGoogle' ||
        'openUrl' ||
        'share' ||
        'copyToClipboard' ||
        'haptic' ||
        'confirmWithBiometrics' ||
        'currentLocation' ||
        'showToast' ||
        'announce' => [
          for (final argument in n.argumentList.arguments) expr(argument),
        ],
        _ => <Json>[],
      };
      return value
          ? {
              'kind': 'invoke',
              'function': name,
              'native': true,
              if (later) 'awaited': true,
              'arguments': arguments,
              'type': switch (name) {
                'requestPermission' ||
                'scheduleNotification' ||
                'openUrl' ||
                'confirmWithBiometrics' => boolean,
                'currentLocation' => {
                  'kind': 'optional',
                  'of': {
                    'kind': 'array',
                    'element': {'kind': 'double'},
                  },
                },
                _ => {'kind': 'optional', 'of': string},
              },
            }
          : {
              'kind': 'call',
              'function': name,
              'native': true,
              if (later) 'awaited': true,
              'arguments': arguments,
              'span': span(n),
            };
    }
    var returned = natives
        .function(n.methodName.element)!
        .$2
        .declaredFragment!
        .element
        .returnType;
    if (returned.isDartAsyncFuture) {
      if (!awaited)
        fail(
          n,
          '$name finishes later: await it in an async method.',
          'unsupported-expression',
        );
      returned = (returned as InterfaceType).typeArguments.single;
    }
    natives.used.add(name);
    final arguments = [for (final a in n.argumentList.arguments) expr(a)];
    if (!value)
      return {
        'kind': 'call',
        'function': name,
        'native': true,
        if (awaited) 'awaited': true,
        'arguments': arguments,
        'span': span(n),
      };
    if (returned is VoidType)
      fail(
        n,
        '$name gives nothing back to use here.',
        'unsupported-expression',
      );
    return {
      'kind': 'invoke',
      'function': name,
      'native': true,
      if (awaited) 'awaited': true,
      'arguments': arguments,
      'type': type(returned, n),
    };
  }

  Json translation(MethodInvocation n) {
    const use =
        "t takes the key of a translation as a string, and its values in a map, as t('cart.items', {'count': items.length})";
    final args = n.argumentList.arguments;
    final key = args.first;
    if (key is! SimpleStringLiteral || args.length > 2) fail(n, use);
    final given = args.length > 1 ? args[1] : null;
    if (given != null && given is! SetOrMapLiteral) fail(given, use);
    final values = <Json>[];
    Json? count;
    for (final element in (given as SetOrMapLiteral?)?.elements ?? []) {
      if (element is! MapLiteralEntry || element.key is! SimpleStringLiteral)
        fail(element, use);
      final name = (element.key as SimpleStringLiteral).value;
      final value = expr(element.value);
      final kind = value['type']['kind'];
      if (!{'string', 'integer', 'double', 'boolean'}.contains(kind))
        fail(
          element.value,
          'A value of a translation is text, a number or a boolean.',
        );
      if (name == 'count') {
        if (kind != 'integer' && kind != 'double')
          fail(element.value, 'count is the number a plural counts.');
        count = value;
      }
      values.add({
        'name': name,
        'value': interpolation([value]),
      });
    }
    return {
      'kind': 'translate',
      'key': key.value,
      'values': values,
      if (count != null) 'count': count,
      'span': span(n),
      'type': string,
    };
  }

  Json invocation(MethodInvocation n) {
    final name = n.methodName.name,
        args = n.argumentList.arguments,
        target = n.target;
    final elem = n.methodName.element;
    if (!n.isCascaded) {
      if (parsedDate(n) case final made?) return made;
    }
    if (n.isCascaded || n.operator?.lexeme == '?.')
      fail(n, 'Null-aware and cascade calls are unsupported.');
    if (fromVocabulary(elem) && name == 't') return translation(n);
    if (fromVocabulary(elem) && name == 'formatDate') return formatDate(n);
    if (isoText(n) case final text?) return text;
    if (name == 'toString' &&
        args.isEmpty &&
        target is SimpleIdentifier &&
        caught.contains(identifierElement(target)))
      return reference(target);
    if (fromVocabulary(elem)) {
      final a = expr(args.first);
      switch (name) {
        case 'mapIndexed':
          final f = args[1];
          if (f is! FunctionExpression || f.body.isAsynchronous)
            fail(f, 'Use a synchronous inline indexed callback.');
          final names = params(f.parameters);
          return {
            'kind': 'traverse',
            'method': 'map',
            'of': a,
            'item': names[0]['name'],
            'index': names[1]['name'],
            'body': expr(returned(f.body)),
            'type': type(n.staticType, n),
          };
        case 'range':
          return {
            'kind': 'sequence',
            'count': a,
            'type': type(n.staticType, n),
          };
        case 'parseNumber':
          return {'kind': 'parse', 'text': a, 'type': decimal};
        case 'numberText':
          return interpolation([a]);
        case 'fixed':
          final digits = args[1];
          if (digits is! IntegerLiteral ||
              (digits.value ?? -1) < 0 ||
              digits.value! > 100)
            fail(
              digits,
              'fixed takes a literal number of digits from 0 to 100.',
            );
          return {
            'kind': 'fixed',
            'value': a,
            'digits': digits.value,
            'type': string,
          };
        case 'roundNumber':
        case 'floorNumber':
        case 'ceilNumber':
        case 'truncNumber':
          return {
            'kind': 'round',
            'method': name.replaceFirst('Number', ''),
            'operand': a,
            'type': decimal,
          };
        default:
          fail(n, '$name cannot be used as a value.');
      }
    }
    if ((target == null || target is ThisExpression) && callable(name))
      return {
        'kind': 'invoke',
        'function': name,
        'arguments': [for (final arg in args) expr(arg)],
        'type': type(n.staticType, n),
      };
    if (target == null) fail(n, 'Unsupported function $name.');
    final of = expr(target), ty = of['type']['kind'];
    if (ty == 'date') {
      if (dateMethod(n, of) case final value?) return value;
    }
    if (ty == 'string') {
      if (args.isEmpty && {'trim', 'toUpperCase', 'toLowerCase'}.contains(name))
        return {'kind': 'rewrite', 'method': name, 'of': of, 'type': string};
      if ({'padLeft', 'padRight'}.contains(name) && args.length <= 2) {
        final padding = args.length == 2 ? args[1] : null;
        if (padding != null &&
            (padding is! SimpleStringLiteral || padding.value.length > 1))
          fail(
            padding,
            '$name takes a padding of one character written in place, as $name(2, \'0\').',
          );
        return {
          'kind': 'textEdit',
          'method': name == 'padLeft' ? 'padStart' : 'padEnd',
          'of': of,
          'arguments': [
            asDouble(expr(args.first)),
            literal(
              padding is SimpleStringLiteral ? padding.value : ' ',
              string,
            ),
          ],
          'type': string,
        };
      }
      if (name == 'substring' && args.length <= 2) {
        final positions = [for (final arg in args) expr(arg)];
        if (positions.any((p) => p['type']['kind'] != 'integer'))
          fail(n, 'substring takes an int start and end.');
        return {
          'kind': 'slice',
          'of': of,
          'start': positions.first,
          if (positions.length == 2) 'end': positions.last,
          'checked': true,
          'type': string,
        };
      }
      if (args.length == 1 &&
          {'contains', 'startsWith', 'endsWith'}.contains(name))
        return {
          'kind': 'match',
          'method': name == 'contains' ? 'includes' : name,
          'of': of,
          'value': expr(args.single),
          'type': boolean,
        };
    }
    if ({'double', 'integer'}.contains(ty) && args.isEmpty) {
      if (name == 'abs')
        return {'kind': 'abs', 'operand': of, 'type': of['type']};
      if (name == 'toDouble') return ty == 'double' ? of : asDouble(of);
      if (name == 'toString' && ty == 'integer') return interpolation([of]);
    }
    if (ty == 'array') {
      if (name == 'toList' && args.isEmpty) {
        if (of['kind'] == 'traverse') return of;
        return {
          'kind': 'concat',
          'parts': [of],
          'type': of['type'],
        };
      }
      if ({'contains', 'indexOf'}.contains(name) && args.length == 1) {
        var needle = expr(args.single);
        final element = of['type']['element'];
        if (element['kind'] == 'double' && needle['type']['kind'] == 'integer')
          needle = asDouble(needle);
        if (element['kind'] == 'array' ||
            needle['type']['kind'] != element['kind'] ||
            needle['type']['name'] != element['name']) {
          fail(
            args.single,
            'Search for a scalar or model of the list element type.',
          );
        }
        final index = {
          'kind': 'search',
          'method': 'indexOf',
          'of': of,
          'value': needle,
          'type': integer,
        };
        if (name == 'indexOf') return index;
        return {
          'kind': 'comparison',
          'operator': '>=',
          'left': index,
          'right': literal(0, integer),
          'type': boolean,
        };
      }
      const traversals = {
        'where': 'filter',
        'map': 'map',
        'any': 'some',
        'every': 'every',
        'indexWhere': 'findIndex',
      };
      if (traversals.containsKey(name) || name == 'fold') {
        final callback = args.last;
        if (callback is! FunctionExpression || callback.body.isAsynchronous)
          fail(callback, 'Use a synchronous inline collection callback.');
        final names = params(
          callback.parameters,
        ).map((e) => e['name']).toList();
        final body = expr(returned(callback.body)),
            rt = type(n.staticType, n, iterable: true);
        if (name == 'fold')
          return {
            'kind': 'fold',
            'of': of,
            'initial': expr(args.first),
            'total': names.first,
            'item': names.last,
            'body': body,
            'type': rt,
          };
        return {
          'kind': 'traverse',
          'method': traversals[name],
          'of': of,
          'item': names.single,
          'body': body,
          'type': rt,
        };
      }
    }
    return fail(n, 'Unsupported method $name.', 'unsupported-expression');
  }
}
