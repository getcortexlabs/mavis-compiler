part of 'frontend.dart';

/// `DateTime`, read in local time, as the dates of the other frontends.
extension Dates on Lower {
  Json makeDate(InstanceCreationExpression n) {
    final args = n.argumentList.arguments;
    for (final arg in args.whereType<NamedExpression>())
      fail(
        arg,
        'A DateTime is in local time here: leave out ${arg.name.label.name}.',
        'unsupported-date',
      );
    Json made(Json from) => {'kind': 'makeDate', 'from': from, 'type': date};
    switch (n.constructorName.name?.name) {
      case 'now':
        return made({'kind': 'now'});
      case 'fromMillisecondsSinceEpoch':
        return made({'kind': 'time', 'time': number(args.single)});
      case null:
        final parts = [
          for (final (position, arg) in args.indexed)
            position == 1 ? month(arg) : number(arg),
        ];
        if (parts.length == 1) parts.add(literal(0, decimal));
        return made({'kind': 'parts', 'parts': parts, 'utc': false});
      case 'utc':
        return fail(
          n,
          'A DateTime is in local time here: give a UTC time as DateTime.fromMillisecondsSinceEpoch(time).',
          'unsupported-date',
        );
      default:
        return fail(
          n,
          'Make a DateTime with DateTime.now(), DateTime(year, month, day) or DateTime.fromMillisecondsSinceEpoch(time).',
          'unsupported-date',
        );
    }
  }

  Json number(Expression n) {
    final value = expr(n);
    return value['type']['kind'] == 'integer' ? asDouble(value) : value;
  }

  /// The month of Dart, from 1, as the month from 0 that a date is made of.
  Json month(Expression n) {
    if (n is IntegerLiteral && n.value != null)
      return literal(n.value! - 1, decimal);
    return {
      'kind': 'arithmetic',
      'operator': '-',
      'left': number(n),
      'right': literal(1, decimal),
      'type': decimal,
    };
  }

  Json timeOf(Json of) => {
    'kind': 'datePart',
    'of': of,
    'part': 'time',
    'utc': false,
    'type': decimal,
  };

  Json? dateMember(Json of, String name) {
    Json part(String part) => {
      'kind': 'convert',
      'value': {
        'kind': 'datePart',
        'of': of,
        'part': part,
        'utc': false,
        'type': decimal,
      },
      'type': integer,
    };
    Json plus(Json value, int amount) => {
      'kind': 'arithmetic',
      'operator': '+',
      'left': value,
      'right': literal(amount, integer),
      'type': integer,
    };
    return switch (name) {
      'year' => part('year'),
      'month' => plus(part('month'), 1),
      'day' => part('day'),
      'weekday' => plus({
        'kind': 'arithmetic',
        'operator': 'modulo',
        'left': plus(part('weekday'), 6),
        'right': literal(7, integer),
        'type': integer,
      }, 1),
      'hour' => part('hours'),
      'minute' => part('minutes'),
      'second' => part('seconds'),
      'millisecond' => part('milliseconds'),
      'millisecondsSinceEpoch' => part('time'),
      _ => null,
    };
  }

  Json? dateMethod(MethodInvocation n, Json of) {
    final name = n.methodName.name, args = n.argumentList.arguments;
    const order = {'isBefore': '<', 'isAfter': '>', 'isAtSameMomentAs': '=='};
    if (order.containsKey(name) && args.length == 1) {
      final other = expr(args.single);
      if (other['type']['kind'] != 'date')
        fail(args.single, '$name compares two dates.', 'unsupported-date');
      return {
        'kind': 'comparison',
        'operator': order[name],
        'left': timeOf(of),
        'right': timeOf(other),
        'type': boolean,
      };
    }
    if (name == 'toUtc')
      fail(
        n,
        'A date is written in UTC by date.toUtc().toIso8601String(), and read in local time.',
        'unsupported-date',
      );
    return null;
  }

  /// `date.toUtc().toIso8601String()`, as `toISOString()` writes it.
  Json? isoText(MethodInvocation n) {
    final inner = n.target;
    if (n.methodName.name != 'toIso8601String' ||
        n.argumentList.arguments.isNotEmpty)
      return null;
    if (inner is! MethodInvocation ||
        inner.methodName.name != 'toUtc' ||
        inner.target == null ||
        !isDate(inner.target!.staticType))
      fail(
        n,
        'Write date.toUtc().toIso8601String(): a local date is written without its offset.',
        'unsupported-date',
      );
    return {
      'kind': 'dateText',
      'of': expr(inner.target!),
      'format': {'kind': 'iso'},
      'type': string,
    };
  }

  /// `formatDate(date, locale: …, dateStyle: …, timeStyle: …)`.
  Json formatDate(MethodInvocation n) {
    final args = n.argumentList.arguments;
    final given = args.where((arg) => arg is! NamedExpression).toList();
    final of = expr(given.single);
    if (of['type']['kind'] != 'date')
      fail(given.single, 'formatDate writes a DateTime.', 'unsupported-date');
    final format = <String, Object>{'kind': 'locale'};
    for (final arg in args.whereType<NamedExpression>()) {
      final value = arg.expression, key = arg.name.label.name;
      const styles = {'full', 'long', 'medium', 'short'};
      if (value is! SimpleStringLiteral ||
          (key != 'locale' && !styles.contains(value.value)))
        fail(
          value,
          key == 'locale'
              ? 'Write the locale as a literal, as en-US.'
              : 'Write $key as full, long, medium or short.',
          'unsupported-date',
        );
      format[key] = value.value;
    }
    if (!format.containsKey('dateStyle') && !format.containsKey('timeStyle'))
      format['dateStyle'] = 'medium';
    return {'kind': 'dateText', 'of': of, 'format': format, 'type': string};
  }
}
