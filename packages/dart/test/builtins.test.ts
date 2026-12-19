import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@getcortexlabs/mavis-compiler'
import { hasDart } from '../../../test/support/dart.js'

const root = mkdtempSync(join(tmpdir(), 'mavis-dart-builtins-'))
const config = new URL('../../../.dart_tool/package_config.json', import.meta.url)

describe.skipIf(!hasDart)('what the compiler writes for Dart too', () => {
  beforeAll(() => {
    const resolved = JSON.parse(readFileSync(config, 'utf8'))
    for (const pkg of resolved.packages) pkg.rootUri = new URL(pkg.rootUri, config).href
    resolved.packages.push({
      name: 'probe',
      rootUri: pathToFileURL(root + '/').href,
      packageUri: 'lib/',
      languageVersion: '3.10',
    })
    mkdirSync(join(root, '.dart_tool'))
    mkdirSync(join(root, 'locales'))
    writeFileSync(join(root, '.dart_tool/package_config.json'), JSON.stringify(resolved))
    writeFileSync(join(root, 'pubspec.yaml'), 'name: probe\nenvironment:\n  sdk: ^3.10.0\n')
    writeFileSync(
      join(root, 'locales/en.json'),
      JSON.stringify({ cart: { items: { one: '{count} item', other: '{count} items' } } }),
    )
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('reads the translations of the app as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'cart.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Cart extends Component {
  List<String> items = ['Tea'];

  @override
  View build() => Text(t('cart.items', {'count': items.length}));
}
`,
    )
    const view = (target: 'swiftui' | 'compose', end: string) => {
      const result = compile({
        root,
        files: ['cart.dart'],
        target,
        translations: { folder: 'locales', fallback: 'en' },
      })
      expect(result.diagnostics).toEqual([])
      return result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''
    }
    expect(view('swiftui', 'Views/Cart.swift')).toContain(
      'MvI18n.t("cart.items", ["count": "\\(items.count)"], count: items.count)',
    )
    expect(view('compose', 'ui/Cart.kt')).toContain(
      'MvI18n.t("cart.items", mapOf("count" to (__mvState.items.size.toLong().toString())), count = __mvState.items.size.toLong())',
    )
  })

  it('chooses and takes photos as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'photos.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Photos extends Component {
  String photo = '';

  Future<void> choose() async {
    final chosen = await pickPhoto();
    if (chosen != null) photo = chosen;
  }

  Future<void> take() async {
    final taken = await takePhoto('Takes a photo to upload');
    if (taken != null) photo = taken;
  }

  @override
  View build() => Column(
    children: [
      Button('Choose', onClick: choose),
      Button('Take', onClick: take),
    ],
  );
}
`,
    )
    const result = compile({
      root,
      files: ['photos.dart'],
      target: 'swiftui',
      app: { name: 'Photos', identifier: 'com.example.photos' },
    })
    expect(result.diagnostics).toEqual([])
    const file = (end: string) =>
      result.files.find(({ path }) => path.endsWith(end))?.contents ?? ''
    expect(file('Views/Photos.swift')).toContain('await pickPhoto()')
    expect(file('Views/Photos.swift')).toContain(
      'await takePhoto(reason: "Takes a photo to upload")',
    )
    expect(file('Support/MvPhotos.swift')).toContain('PHPickerViewController')
    expect(file('Package.swift')).toContain('.camera(purposeString: "Takes a photo to upload")')
  })

  it('reads values that may be null', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'note.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Note extends Component {
  String? note = null;
  String shown = '';

  void press() {
    final given = note;
    if (given != null) shown = given;
    if (note == null) note = 'Tea';
    shown = note ?? 'none';
    shown = note!;
    note = null;
  }

  @override
  View build() => Button(note ?? 'Empty', onClick: press);
}
`,
    )
    const result = compile({ root, files: ['note.dart'], target: 'swiftui' })
    expect(result.diagnostics).toEqual([])
    const view = result.files.find(({ path }) => path.endsWith('Views/Note.swift'))!.contents
    expect(view).toContain('@State private var note: String? = nil')
    expect(view).toContain('if (given != nil) {')
    expect(view).toContain('shown = given!')
    expect(view).toContain('if !(note != nil) {')
    expect(view).toContain('shown = (note ?? "none")')
    expect(view).toContain('shown = note!')
    expect(view).toContain('note = nil')
  })

  it('schedules notifications as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'remind.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Remind extends Component {
  String status = '';

  Future<void> remind() async {
    final scheduled = await scheduleNotification('tea', 'Tea is ready', 'Steeped', 180, 'tea://cup');
    status = scheduled ? 'Scheduled' : 'Not allowed';
  }

  void takeBack() {
    cancelNotification('tea');
  }

  @override
  View build() => Column(
    children: [
      Text(status),
      Button('Remind me', onClick: remind),
      Button('Take it back', onClick: takeBack),
    ],
  );
}
`,
    )
    const result = compile({ root, files: ['remind.dart'], target: 'swiftui' })
    expect(result.diagnostics).toEqual([])
    const view = result.files.find(({ path }) => path.endsWith('Views/Remind.swift'))!.contents
    expect(view).toContain(
      'let scheduled = await scheduleNotification(id: "tea", title: "Tea is ready", body: "Steeped", seconds: Double(180), link: "tea://cup")',
    )
    expect(view).toContain('cancelNotification(id: "tea")')
    const android = compile({ root, files: ['remind.dart'], target: 'compose' })
    expect(android.diagnostics).toEqual([])
    expect(
      android.files.find(({ path }) => path.endsWith('platform/MavisNotifications.kt'))!.contents,
    ).toContain('class MvNotificationWorker')
  })

  it('signs in as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'auth.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Auth extends Component {
  String result = '';

  Future<void> signIn() async {
    final back = await authenticate('https://id.example.com/authorize', 'myapp');
    result = back ?? 'Cancelled';
  }

  Future<void> apple() async {
    result = await signInWithApple() ?? 'None';
  }

  @override
  View build() => Column(
    children: [
      Text(result),
      Button('Sign in', onClick: signIn),
      Button('Apple', onClick: apple),
    ],
  );
}
`,
    )
    const result = compile({ root, files: ['auth.dart'], target: 'compose' })
    expect(result.diagnostics).toEqual([])
    const view = result.files.find(({ path }) => path.endsWith('ui/Auth.kt'))!.contents
    expect(view).toContain('authenticate("https://id.example.com/authorize", "myapp")')
    expect(view).toContain('signInWithApple()')
    expect(
      result.files.find(({ path }) => path.endsWith('platform/MavisAuth.kt'))!.contents,
    ).toContain('object MvAuth')
  })

  it('sells in the app and reports errors as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'shop.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Shop extends Component {
  String status = '';

  Future<void> buy() async {
    final price = await productPrice('pro') ?? 'None';
    final bought = await purchase('coins', true);
    status = bought && await isPurchased('pro') ? price : 'No';
    if (!await restorePurchases()) reportError('Store unavailable');
  }

  @override
  View build() => Column(
    children: [
      Text(status),
      Button('Buy', onClick: buy),
    ],
  );
}
`,
    )
    const result = compile({ root, files: ['shop.dart'], target: 'compose' })
    expect(result.diagnostics).toEqual([])
    const view = result.files.find(({ path }) => path.endsWith('ui/Shop.kt'))!.contents
    expect(view).toContain('productPrice("pro")')
    expect(view).toContain('purchase("coins", true)')
    expect(view).toContain('reportError("Store unavailable")')
    expect(
      result.files.find(({ path }) => path.endsWith('platform/MavisPurchases.kt'))!.contents,
    ).toContain('object MvPurchases')
  })

  it(
    'refreshes in the background and opens links as Vue and React do',
    { timeout: 120_000 },
    () => {
      writeFileSync(
        join(root, 'feed.dart'),
        `import 'package:mavis_compiler/mavis_compiler.dart';

class Feed extends Component {
  String opened = '';

  Future<void> refresh() async {
    await scheduleNotification('fresh', 'Feed', 'Refreshed', 1);
  }

  @override
  void observe() {
    onBackgroundRefresh(30, refresh);
    onLink((url) {
      opened = url;
    });
  }

  @override
  View build() => Text(opened);
}
`,
      )
      const app = { name: 'Feed', identifier: 'com.example.feed', links: { scheme: 'feed' } }
      const swift = compile({ root, files: ['feed.dart'], target: 'swiftui', app })
      expect(swift.diagnostics).toEqual([])
      const views = swift.files.find(({ path }) => path.endsWith('Views/Feed.swift'))!.contents
      expect(views).toContain('func __mvBackground() async throws {')
      expect(views).toContain('.onOpenURL { __mvURL in')
      expect(
        swift.files.find(({ path }) => path.endsWith('App/FeedApp.swift'))!.contents,
      ).toContain('.backgroundTask(.appRefresh("com.example.feed.refresh")) {')
      const kotlin = compile({ root, files: ['feed.dart'], target: 'compose', app })
      expect(kotlin.diagnostics).toEqual([])
      expect(kotlin.files.find(({ path }) => path.endsWith('MainActivity.kt'))!.contents).toContain(
        'MvBackground.schedule(this, 30)',
      )
    },
  )

  it('asks for a push token as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'inbox.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Inbox extends Component {
  String token = '';

  Future<void> register() async {
    token = await requestPushToken() ?? 'Not allowed';
  }

  @override
  View build() => Column(
    children: [
      Text(token),
      Button('Register', onClick: register),
    ],
  );
}
`,
    )
    const result = compile({ root, files: ['inbox.dart'], target: 'compose' })
    expect(result.diagnostics).toEqual([])
    expect(result.files.find(({ path }) => path.endsWith('ui/Inbox.kt'))!.contents).toContain(
      'requestPushToken()',
    )
  })

  it('reads the width of the window as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'mail.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Mail extends Component {
  bool get wide => windowWidth() >= 700;

  @override
  View build() => Text(wide ? 'Side by side' : 'Stacked');
}
`,
    )
    const result = compile({ root, files: ['mail.dart'], target: 'compose' })
    expect(result.diagnostics).toEqual([])
    expect(result.files.find(({ path }) => path.endsWith('ui/Mail.kt'))!.contents).toContain(
      'windowWidth() >= 700',
    )
    expect(
      result.files.find(({ path }) => path.endsWith('platform/MavisWindow.kt'))!.contents,
    ).toContain('fun MvMeasured(')
  })

  it('keeps a socket open as Vue and React do', { timeout: 120_000 }, () => {
    writeFileSync(
      join(root, 'chat.dart'),
      `import 'package:mavis_compiler/mavis_compiler.dart';

class Chat extends Component {
  String last = '';
  String outgoing = '';
  int sends = 0;

  void received(String text) {
    last = text;
  }

  @override
  View build() => Screen(
    children: [
      Socket(
        url: 'wss://chat.example.com/room',
        send: outgoing,
        trigger: sends,
        onMessage: received,
      ),
      Text(last),
    ],
  );
}
`,
    )
    const result = compile({ root, files: ['chat.dart'], target: 'compose' })
    expect(result.diagnostics).toEqual([])
    const view = result.files.find(({ path }) => path.endsWith('ui/Chat.kt'))!.contents
    expect(view).toContain('MvSocket(')
    expect(view).toContain('message = mvEvent@{ mvArgument0 ->')
  })
})
