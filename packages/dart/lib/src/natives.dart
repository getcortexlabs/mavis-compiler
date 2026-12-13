part of 'frontend.dart';

bool isNativeView(ClassDeclaration c) =>
    fromVocabulary(c.extendsClause?.superclass.element) &&
    c.extendsClause!.superclass.name.lexeme == 'NativeView';

bool isSlotType(DartType? t) =>
    t is InterfaceType && fromVocabulary(t.element) && t.element.name == 'View';

bool isDefaultSlot(String name, DartType? t) =>
    name == 'children' &&
    t is InterfaceType &&
    t.isDartCoreList &&
    isSlotType(t.typeArguments.single);

/// The natives that the app's Dart files declare, and the ones its components reach.
class NativeTable {
  final views = <String, (Unit, ClassDeclaration)>{};
  final functions = <String, (Unit, FunctionDeclaration)>{};
  final requirements = <Unit, TopLevelVariableDeclaration>{};
  final used = <String>{};

  /// The permissions that requestPermission and takePhoto ask for, each as a requirement of its own.
  final asked = <Json>[];

  /// The natives the compiler writes for every target that are called, with where each is first.
  final builtIns = <String, Json>{};

  bool has(String name) =>
      views.containsKey(name) || functions.containsKey(name);

  (Unit, FunctionDeclaration)? function(Element? element) {
    if (element is! TopLevelFunctionElement) return null;
    final found = functions[element.name];
    if (found == null || found.$2.declaredFragment?.element != element)
      return null;
    return found;
  }

  List<Json> lower(Map<String, ClassDeclaration> classes) {
    final photo = {'kind': 'optional', 'of': string};
    final location = {
      'kind': 'optional',
      'of': {
        'kind': 'array',
        'element': {'kind': 'double'},
      },
    };
    final natives = <Json>[
      for (final MapEntry(key: name, value: span) in builtIns.entries)
        {
          'kind': 'function',
          'name': name,
          'builtIn': true,
          if (!settledBuiltIns.contains(name)) 'async': true,
          'parameters': switch (name) {
            'requestPermission' => [
              {'name': 'permission', 'type': string},
            ],
            'takePhoto' => [
              {'name': 'reason', 'type': string},
            ],
            'scheduleNotification' => [
              {'name': 'id', 'type': string},
              {'name': 'title', 'type': string},
              {'name': 'body', 'type': string},
              {
                'name': 'seconds',
                'type': {'kind': 'double'},
              },
              {'name': 'link', 'type': string},
            ],
            'cancelNotification' => [
              {'name': 'id', 'type': string},
            ],
            'reportError' => [
              {'name': 'message', 'type': string},
            ],
            'productPrice' || 'isPurchased' => [
              {'name': 'productId', 'type': string},
            ],
            'purchase' => [
              {'name': 'productId', 'type': string},
              {'name': 'consume', 'type': boolean},
            ],
            'authenticate' => [
              {'name': 'url', 'type': string},
              {'name': 'callbackScheme', 'type': string},
            ],
            'signInWithGoogle' => [
              {'name': 'iosClientId', 'type': string},
              {'name': 'webClientId', 'type': string},
            ],
            'openUrl' => [
              {'name': 'url', 'type': string},
            ],
            'share' || 'copyToClipboard' => [
              {'name': 'text', 'type': string},
            ],
            'haptic' => [
              {'name': 'kind', 'type': string},
            ],
            'confirmWithBiometrics' || 'currentLocation' => [
              {'name': 'reason', 'type': string},
            ],
            'showToast' || 'announce' => [
              {'name': 'message', 'type': string},
            ],
            _ => <Json>[],
          },
          if (!voidBuiltIns.contains(name))
            'result': switch (name) {
              'windowWidth' => {'kind': 'double'},
              'requestPermission' ||
              'scheduleNotification' ||
              'purchase' ||
              'isPurchased' ||
              'restorePurchases' ||
              'openUrl' ||
              'confirmWithBiometrics' => boolean,
              'currentLocation' => location,
              _ => photo,
            },
          'span': span,
        },
    ];
    for (final name in used) {
      final view = views[name];
      if (view != null) {
        natives.add(nativeView(view.$1, view.$2, classes));
        continue;
      }
      final function = functions[name]!;
      natives.add(nativeFunction(function.$1, function.$2, classes));
    }
    return natives;
  }

  List<Json> required() {
    final reached = {
      for (final name in used)
        (views[name]?.$1 ?? functions[name]!.$1).result.path,
    };
    return [
      for (final MapEntry(key: unit, value: declaration)
          in requirements.entries)
        if (reached.contains(unit.result.path))
          readRequirements(unit, declaration),
      ...asked,
    ];
  }
}

Json nativeView(
  Unit unit,
  ClassDeclaration c,
  Map<String, ClassDeclaration> classes,
) {
  final lower = Lower(unit, c, classes, NativeTable());
  if (members(c).any(
        (m) =>
            m is! FieldDeclaration &&
            !(m is ConstructorDeclaration &&
                m.name == null &&
                m.body is EmptyFunctionBody &&
                m.initializers.isEmpty),
      ) ||
      c.namePart is! NameWithTypeParameters ||
      (c.namePart as NameWithTypeParameters).typeParameters != null ||
      c.implementsClause != null ||
      c.withClause != null)
    lower.fail(
      c,
      'A native view declares final fields and a constructor that takes them.',
      'invalid-native',
    );
  final props = <Json>[], events = <Json>[], slots = <Json>[];
  for (final MapEntry(key: name, value: v) in lower.fields(c).entries) {
    final t = lower.fieldType(v);
    final field = v.parent?.parent as FieldDeclaration;
    if (!field.fields.isFinal || field.isStatic || v.initializer != null)
      lower.fail(v, 'A native view takes final fields.', 'invalid-native');
    if (isSlotType(t) || isDefaultSlot(name, t)) {
      slots.add({
        'name': name == 'children' ? 'default' : name,
        'fallback': false,
        'span': unit.span(v),
      });
    } else if (t is FunctionType) {
      if (t.returnType is! VoidType ||
          t.formalParameters.any((p) => !p.isRequiredPositional))
        lower.fail(
          v,
          'A callback of a native view has required positional parameters and returns void.',
          'unsupported-native',
        );
      events.add({
        'name': lower.eventName(name, v),
        'parameters': [
          for (final (i, a) in t.formalParameters.indexed)
            {'name': a.name ?? 'value$i', 'type': lower.type(a.type, v)},
        ],
        'span': unit.span(v),
      });
    } else {
      final optional = t?.nullabilitySuffix == NullabilitySuffix.question;
      final held = optional ? unit.result.typeSystem.promoteToNonNull(t!) : t;
      props.add({
        'name': name,
        'type': lower.type(held, v),
        if (optional) 'optional': true,
        'span': unit.span(v),
      });
    }
  }
  return {
    'kind': 'view',
    'name': className(c),
    'props': props,
    'events': events,
    if (slots.isNotEmpty) 'slots': slots,
    'span': unit.span(c.namePart),
  };
}

Json nativeFunction(
  Unit unit,
  FunctionDeclaration f,
  Map<String, ClassDeclaration> classes,
) {
  final element = f.declaredFragment!.element;
  Json type(DartType? t, AstNode site) => dartType(unit, classes, t, site);
  if (f.functionExpression.typeParameters != null || f.isGetter || f.isSetter)
    unit.refuse(
      f,
      'A native function takes required positional parameters.',
      'invalid-native',
    );
  final parameters = [
    for (final p
        in f.functionExpression.parameters?.parameters ?? <FormalParameter>[])
      if (!p.isRequiredPositional || p.name == null)
        unit.refuse(
          p,
          'A native function takes required positional parameters.',
          'unsupported-native',
        )
      else
        {
          'name': p.name!.lexeme,
          'type': type(p.declaredFragment?.element.type, p),
        },
  ];
  var returned = element.returnType;
  final isAsync = returned.isDartAsyncFuture;
  if (isAsync) returned = (returned as InterfaceType).typeArguments.single;
  return {
    'kind': 'function',
    'name': f.name.lexeme,
    if (isAsync) 'async': true,
    'parameters': parameters,
    if (returned is! VoidType) 'result': type(returned, f),
    'span': unit.at(f.name.offset, f.name.end),
  };
}

final _coordinate = RegExp(r'^[\w.-]+:[\w.-]+:[\w.+-]+$');
final _version = RegExp(r'^\d+\.\d+\.\d+$');
final _androidPermission = RegExp(r'^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$');
const _permissions = [
  'camera',
  'microphone',
  'location',
  'photos',
  'contacts',
  'calendar',
  'bluetooth',
  'motion',
  'biometrics',
  'speech',
];

/// What a `requirements` constant asks for, which Dart works out as a constant.
Json readRequirements(Unit unit, TopLevelVariableDeclaration declaration) {
  final variable = declaration.variables.variables.single;
  Never invalid(String message) =>
      unit.refuse(variable, message, 'invalid-requirement');
  final value = variable.declaredFragment?.element.computeConstantValue();
  final made = value?.type?.element;
  if (value == null ||
      !fromVocabulary(made) ||
      made?.name != 'Requirements' ||
      !declaration.variables.isConst)
    invalid('requirements is a constant Requirements');
  List<String> texts(
    DartObject? list,
    String what, [
    RegExp? shape,
    String? example,
  ]) => [
    for (final item in list?.toListValue() ?? <DartObject>[])
      checked(item.toStringValue(), what, shape, example, invalid),
  ];
  final permissions = value.getField('permissions');
  final asked = <Json>[];
  for (final name in _permissions) {
    final reason = permissions?.getField(name)?.toStringValue();
    if (reason == null) continue;
    asked.add({
      'name': name,
      'reason': checked(reason, 'The reason for $name', null, null, invalid),
    });
  }
  const coordinate = 'group:artifact:version';
  final shared = texts(
    value.getField('kotlinDependencies'),
    'A dependency',
    _coordinate,
    coordinate,
  );
  return {
    'permissions': asked,
    'swiftPackages': [
      for (final package
          in value.getField('swiftPackages')?.toListValue() ?? <DartObject>[])
        {
          'url': checked(
            package.getField('url')?.toStringValue(),
            'Its url',
            null,
            null,
            invalid,
          ),
          'from': checked(
            package.getField('from')?.toStringValue(),
            'Its version',
            _version,
            '1.2.3',
            invalid,
          ),
          'products': () {
            final products = texts(package.getField('products'), 'A product');
            if (products.isEmpty)
              invalid('A package gives at least one product');
            return products;
          }(),
        },
    ],
    'dependencies': {
      'android': [
        ...shared,
        ...texts(
          value.getField('androidDependencies'),
          'A dependency',
          _coordinate,
          coordinate,
        ),
      ],
      'desktop': [
        ...shared,
        ...texts(
          value.getField('desktopDependencies'),
          'A dependency',
          _coordinate,
          coordinate,
        ),
      ],
    },
    'repositories': texts(
      value.getField('kotlinRepositories'),
      'A repository',
      RegExp(r'^https://[^\s"$\\]+$'),
      'an https:// url',
    ),
    'androidPermissions': texts(
      value.getField('androidPermissions'),
      'An Android permission',
      _androidPermission,
      'android.permission.VIBRATE',
    ),
    'androidMetadata': [
      for (final MapEntry(key: name, value: given)
          in (value.getField('androidMetadata')?.toMapValue() ??
                  <DartObject?, DartObject?>{})
              .entries)
        {
          'name': name!.toStringValue(),
          'value': checked(
            given?.toStringValue(),
            'The value of ${name.toStringValue()}',
            null,
            null,
            invalid,
          ),
        },
    ],
    'span': unit.span(variable),
  };
}

String checked(
  String? text,
  String what,
  RegExp? shape,
  String? example,
  Never Function(String) invalid,
) {
  if (text == null) invalid('$what is written as a string');
  if (text.trim().isEmpty) invalid('$what is empty');
  if (shape != null && !shape.hasMatch(text))
    invalid('$what is written as $example');
  return text;
}

bool isPermissionRequest(Expression n) =>
    n is MethodInvocation &&
    fromVocabulary(n.methodName.element) &&
    n.methodName.name == 'requestPermission';

/// Whether a call is to a native the compiler writes for every target.
bool isBuiltIn(Expression n) =>
    n is MethodInvocation &&
    fromVocabulary(n.methodName.element) &&
    const {
      'requestPermission',
      'pickPhoto',
      'takePhoto',
      'scheduleNotification',
      'cancelNotification',
      'authenticate',
      'signInWithApple',
      'signInWithGoogle',
      'reportError',
      'productPrice',
      'purchase',
      'isPurchased',
      'restorePurchases',
      'windowWidth',
      'requestPushToken',
      ...deviceBuiltIns,
    }.contains(n.methodName.name);

/// The built-ins that reach the device: its links, clipboard, haptics,
/// biometrics, place and toasts.
const deviceBuiltIns = {
  'openUrl',
  'share',
  'copyToClipboard',
  'readClipboard',
  'haptic',
  'confirmWithBiometrics',
  'currentLocation',
  'showToast',
  'announce',
};

/// The built-ins that give nothing back.
const voidBuiltIns = {
  'cancelNotification',
  'reportError',
  'share',
  'copyToClipboard',
  'haptic',
  'showToast',
  'announce',
};

/// What a push token asks of Android: Firebase Cloud Messaging, and showing
/// notifications from Android 13.
void askedPush(Unit unit, MethodInvocation n, NativeTable natives) {
  natives.asked.add({
    'permissions': <Json>[],
    'swiftPackages': <Json>[],
    'dependencies': {
      'android': ['com.google.firebase:firebase-messaging:25.0.2'],
      'desktop': <String>[],
    },
    'repositories': <String>[],
    'androidPermissions': ['android.permission.POST_NOTIFICATIONS'],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
}

/// The built-ins that give their result at once, and are not awaited.
const settledBuiltIns = {
  'cancelNotification',
  'reportError',
  'windowWidth',
  'share',
  'copyToClipboard',
  'haptic',
  'showToast',
  'announce',
};

/// What a built-in that asks the person for something asks, with an example
/// of the reason it gives.
const askingBuiltIns = {
  'confirmWithBiometrics': (
    'biometrics',
    "confirmWithBiometrics('Shows your balance')",
  ),
  'currentLocation': (
    'location',
    "currentLocation('Finds the stores near you')",
  ),
};

/// The permission a built-in asks for, kept with the reason it gives.
void askedReason(Unit unit, MethodInvocation n, NativeTable natives) {
  final name = n.methodName.name;
  final asked = askingBuiltIns[name];
  if (asked == null) return;
  final arguments = n.argumentList.arguments;
  final reason = arguments.isEmpty ? null : arguments.first;
  if (reason is! SimpleStringLiteral || reason.value.trim().isEmpty)
    unit.refuse(
      n,
      'Give $name the reason iOS shows when it asks, as a literal: ${asked.$2}.',
      'invalid-requirement',
    );
  natives.asked.add({
    'permissions': [
      {'name': asked.$1, 'reason': reason.value.trim()},
    ],
    'swiftPackages': <Json>[],
    'dependencies': {'android': <String>[], 'desktop': <String>[]},
    'repositories': <String>[],
    'androidPermissions': <String>[],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
}

/// What selling in the app asks of Android: Google Play Billing.
void askedPurchases(Unit unit, MethodInvocation n, NativeTable natives) {
  natives.asked.add({
    'permissions': <Json>[],
    'swiftPackages': <Json>[],
    'dependencies': {
      'android': ['com.android.billingclient:billing:8.3.0'],
      'desktop': <String>[],
    },
    'repositories': <String>[],
    'androidPermissions': <String>[],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
}

/// What signing in asks of Android: the browser's Custom Tabs and the scheme
/// the page comes back to, or Credential Manager for Google.
void askedSignIn(Unit unit, MethodInvocation n, NativeTable natives) {
  final name = n.methodName.name;
  String? scheme;
  if (name == 'authenticate') {
    final arguments = n.argumentList.arguments;
    final given = arguments.length > 1 ? arguments[1] : null;
    if (given is! SimpleStringLiteral ||
        !RegExp(r'^[a-z][a-z0-9+.-]*$').hasMatch(given.value))
      unit.refuse(
        given ?? n,
        "Give authenticate the scheme of the link it comes back to, as a literal in lowercase: authenticate(url, 'myapp')",
        'invalid-requirement',
      );
    scheme = given.value;
  }
  natives.asked.add({
    'permissions': <Json>[],
    'swiftPackages': <Json>[],
    'dependencies': {
      'android': switch (name) {
        'authenticate' => ['androidx.browser:browser:1.8.0'],
        'signInWithGoogle' => [
          'androidx.credentials:credentials:1.5.0',
          'androidx.credentials:credentials-play-services-auth:1.5.0',
          'com.google.android.libraries.identity.googleid:googleid:1.1.1',
        ],
        _ => <String>[],
      },
      'desktop': <String>[],
    },
    'repositories': <String>[],
    'androidPermissions': <String>[],
    'androidMetadata': <Json>[],
    if (scheme != null) 'androidSchemes': [scheme],
    'span': unit.span(n),
  });
}

/// What scheduling notifications asks of Android: WorkManager, and leave to show them.
void askedNotifications(Unit unit, MethodInvocation n, NativeTable natives) {
  natives.asked.add({
    'permissions': <Json>[],
    'swiftPackages': <Json>[],
    'dependencies': {
      'android': ['androidx.work:work-runtime-ktx:2.10.2'],
      'desktop': <String>[],
    },
    'repositories': <String>[],
    'androidPermissions': ['android.permission.POST_NOTIFICATIONS'],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
}

/// The camera a call to takePhoto asks iOS for, kept with the reason it gives.
void askedCamera(Unit unit, MethodInvocation n, NativeTable natives) {
  final arguments = n.argumentList.arguments;
  final reason = arguments.isEmpty ? null : arguments.first;
  if (reason is! SimpleStringLiteral || reason.value.trim().isEmpty)
    unit.refuse(
      n,
      "Give takePhoto the reason iOS shows when it asks for the camera, as a literal: takePhoto('Takes the photo of your profile').",
      'invalid-requirement',
    );
  natives.asked.add({
    'permissions': [
      {'name': 'camera', 'reason': reason.value.trim()},
    ],
    'swiftPackages': <Json>[],
    'dependencies': {'android': <String>[], 'desktop': <String>[]},
    'repositories': <String>[],
    'androidPermissions': <String>[],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
}

/// The permission a call to requestPermission asks for, kept with the reason it gives.
String askedPermission(Unit unit, MethodInvocation n, NativeTable natives) {
  final [permission, reason, ...] = n.argumentList.arguments;
  final element = permission is PrefixedIdentifier
      ? permission.element
      : permission is PropertyAccess
      ? permission.propertyName.element
      : null;
  if (!fromVocabulary(element) ||
      reason is! SimpleStringLiteral ||
      reason.value.trim().isEmpty)
    unit.refuse(
      n,
      "Name the permission and give the reason in literals, as requestPermission(Permission.camera, 'Scans the barcode of a product').",
      'invalid-requirement',
    );
  final name = element!.name!;
  natives.asked.add({
    'permissions': [
      {'name': name, 'reason': reason.value.trim()},
    ],
    'swiftPackages': <Json>[],
    'dependencies': {'android': <String>[], 'desktop': <String>[]},
    'repositories': <String>[],
    'androidPermissions': <String>[],
    'androidMetadata': <Json>[],
    'span': unit.span(n),
  });
  return name;
}
