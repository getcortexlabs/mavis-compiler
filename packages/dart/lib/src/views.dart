part of 'frontend.dart';

extension Views on Lower {
  Json attribute(String name, Expression value) {
    var lowered = expr(value);
    const coordinates = {
      'col',
      'row',
      'colSpan',
      'rowSpan',
      'radius',
      'spacing',
    };
    if (lowered['kind'] == 'literal' &&
        (coordinates.contains(name) && lowered['value'] is num ||
            name == 'textWrap' && lowered['value'] is bool)) {
      lowered = literal(lowered['value'].toString(), string);
    }
    return {
      'name': name == 'className' ? 'class' : name,
      'value': lowered,
      'span': span(value),
    };
  }

  Json view(Expression n, {bool keyed = false}) {
    if (n is ParenthesizedExpression) return view(n.expression, keyed: keyed);
    if (n is ConditionalExpression)
      return {
        'kind': 'when',
        'condition': expr(n.condition),
        'then': [view(n.thenExpression)],
        'else': [view(n.elseExpression)],
        'span': span(n),
      };
    if (n is! InstanceCreationExpression || n.constructorName.name != null)
      fail(n, 'Construct a Mavis Compiler view or a component in build.');
    final name = n.constructorName.type.name.lexeme;
    final props = <Json>[],
        handlers = <Json>[],
        attributes = <Json>[],
        events = <Json>[],
        children = <Json>[],
        slots = <Json>[];
    final native = fromVocabulary(n.constructorName.element);
    final shown = n.constructorName.type.element;
    final child = native
        ? null
        : classes.values
              .where((c) => c.declaredFragment?.element == shown)
              .firstOrNull;
    final handWritten = child != null && isNativeView(child);
    if (child == owner)
      fail(n, 'A component cannot show itself.', 'unsupported-import');
    if (!native && !handWritten && (child == null || !isComponent(child)))
      fail(n, '$name is not a Mavis Compiler component.');
    if (handWritten) natives.used.add(name);
    final args = <String, Expression>{};
    for (final a in n.argumentList.arguments) {
      if (a is NamedExpression) {
        args[a.name.label.name] = a.expression;
      } else if (native && {'Text', 'Button'}.contains(name)) {
        args['text'] = a;
      } else {
        fail(a, 'Use named component arguments.');
      }
    }
    if (args.containsKey('key') && !keyed)
      fail(args['key']!, 'Use a key on the direct child of a collection for.');
    if (native &&
        name == 'Navigation' &&
        args.containsKey('path') != args.containsKey('onChange')) {
      fail(n, 'Navigation needs both path and onChange.', 'missing-model');
    }
    Json? model;
    if (native &&
        {'Tabs', 'Request'}.contains(name) &&
        args.containsKey('value') != args.containsKey('onChange'))
      fail(n, 'Give $name both value and onChange, or neither.');
    for (final entry in args.entries) {
      final k = entry.key, v = entry.value;
      if (k == 'key') continue;
      if (!native) {
        final field = fields(child!)[k];
        if (field == null) {
          attributes.add(attribute(k, v));
          continue;
        }
        final ft = fieldType(field);
        if (handWritten && isDefaultSlot(k, ft)) {
          if (v is! ListLiteral)
            fail(v, 'Write children as a Dart collection literal.');
          slots.add({
            'slot': 'default',
            'children': [for (final e in v.elements) ...views(e)],
            'span': span(v),
          });
          continue;
        }
        if (handWritten && isSlotType(ft)) {
          slots.add({
            'slot': k,
            'children': [view(v)],
            'span': span(v),
          });
          continue;
        }
        if (ft is FunctionType) {
          final callback = handler(v, [
            for (final param in ft.formalParameters) type(param.type, v),
          ]);
          handlers.add({'event': eventName(k, v), ...callback});
        } else {
          props.add({'name': k, 'value': expr(v)});
        }
        continue;
      }
      if (k == 'children') {
        if (v is! ListLiteral)
          fail(v, 'Write children as a Dart collection literal.');
        for (final e in v.elements) {
          children.addAll(views(e));
        }
      } else if (k == 'child' && name == 'ListItem') {
        children.add(view(v));
      } else if ({
        'onClick',
        'onFocus',
        'onBlur',
        'onConfirm',
        'onSubmit',
        'onStart',
        'onSuccess',
        'onError',
        'onFieldError',
        'onOpen',
        'onMessage',
        'onClose',
        'onEndReached',
        'onDelete',
        'onAction',
      }.contains(k)) {
        final callback = handler(v, [
          if (k == 'onError' ||
              k == 'onFieldError' ||
              k == 'onMessage' ||
              k == 'onAction')
            string,
          if (k == 'onFieldError') string,
        ]);
        events.add({
          'name': eventName(k, v),
          'parameters': callback['parameters'],
          'action': callback['body'],
          'span': span(v),
        });
      } else if (k == 'value' ||
          k == 'checked' ||
          k == 'open' ||
          (name == 'Navigation' && k == 'path')) {
        final value = expr(v), cb = handler(args['onChange']!, [value['type']]);
        model = {
          'place': {
            'kind': 'binding',
            'value': value,
            'parameter': cb['parameters'][0],
            'body': cb['body'],
          },
          'span': span(v),
        };
      } else if (k == 'style') {
        if (v is! InstanceCreationExpression ||
            !fromVocabulary(v.constructorName.element) ||
            v.constructorName.type.name.lexeme != 'Style')
          fail(v, 'Use a Mavis Compiler Style or @Stylesheet.');
        for (final s in named(v.argumentList).entries) {
          attributes.add(attribute(s.key, s.value));
        }
      } else if (k != 'onChange') {
        attributes.add(attribute(k, v));
      }
    }
    if (!native)
      return {
        'kind': 'instance',
        'shown': {
          'kind': 'instance',
          'component': className(child!),
          'props': props,
          'handlers': handlers,
          'span': span(n),
        },
        'attributes': attributes,
        if (slots.isNotEmpty) 'slots': slots,
        'span': span(n),
      };
    return {
      'kind': 'element',
      'tag': switch (name) {
        'ListView' => 'List',
        'MapView' => 'Map',
        _ => name,
      },
      'attributes': attributes,
      'events': events,
      if (model != null) 'model': model,
      'children': children,
      'span': span(n),
    };
  }

  List<Json> views(CollectionElement e, {bool keyed = false}) {
    if (e is Expression) return [view(e, keyed: keyed)];
    if (e is SpreadElement && !e.isNullAware && e.expression is ListLiteral)
      return [
        for (final child in (e.expression as ListLiteral).elements)
          ...views(child),
      ];
    if (e is IfElement && e.caseClause == null)
      return [
        {
          'kind': 'when',
          'condition': expr(e.expression),
          'then': views(e.thenElement),
          'else': e.elseElement == null ? <Json>[] : views(e.elseElement!),
          'span': span(e),
        },
      ];
    if (e is ForElement && e.awaitKeyword == null) {
      final loop = e.forLoopParts;
      late String item;
      String? index;
      late Expression items;
      if (loop is ForEachPartsWithDeclaration) {
        items = loop.iterable;
        item = loop.loopVariable.name.lexeme;
      } else if (loop is ForEachPartsWithPattern &&
          loop.pattern is RecordPattern) {
        final names = (loop.pattern as RecordPattern).fields
            .map((f) => f.pattern)
            .whereType<DeclaredVariablePattern>()
            .map((v) => v.name.lexeme)
            .toList();
        final iterable = loop.iterable;
        if (names.length != 2 ||
            (loop.pattern as RecordPattern).fields.length != 2)
          fail(loop, 'Use (index, item) with indexed.');
        if (iterable is PrefixedIdentifier &&
            iterable.identifier.name == 'indexed') {
          items = iterable.prefix;
        } else if (iterable is PropertyAccess &&
            iterable.propertyName.name == 'indexed' &&
            iterable.target != null) {
          items = iterable.target!;
        } else {
          fail(loop, 'Use .indexed for a positional loop.');
        }
        index = names[0];
        item = names[1];
      } else {
        fail(
          loop,
          'Use for (final item in list) or for (final (index, item) in list.indexed).',
        );
      }
      Json? key;
      if (e.body is InstanceCreationExpression) {
        final node = e.body as InstanceCreationExpression;
        final value = node.argumentList.arguments
            .whereType<NamedExpression>()
            .where((a) => a.name.label.name == 'key')
            .firstOrNull;
        if (value != null) {
          key = expr(value.expression);
          if (!{
            'integer',
            'double',
            'string',
            'boolean',
          }.contains(key['type']['kind']))
            fail(value, 'Use a scalar list key.');
        }
      }
      return [
        {
          'kind': 'each',
          'items': expr(items),
          'item': item,
          if (index != null) 'index': index,
          if (key != null) 'key': key,
          'children': views(e.body, keyed: true),
          'span': span(e),
        },
      ];
    }
    return fail(e, 'Unsupported Dart view collection element.');
  }
}
