import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { hasSwift } from '../../../test/support/swift.js'
import { compile, type Target } from '../src/compile.js'
import { readConfig, type AppConfig } from '../src/config.js'
import { release, type Machine } from '../src/run.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const made: string[] = []

function project(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(root, '.mavis-release-'))
  made.push(dir)
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), contents)
  }
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A PNG of one color, with an alpha channel when asked. */
function png(width: number, height: number, alpha = false): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = alpha ? 6 : 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * (alpha ? 4 : 3), 90)])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const screen = `<script setup lang="ts">
import { ref } from 'vue'
const count = ref(0)
</script>

<template>
  <Button :text="'Count: ' + count" @click="count++" />
</template>
`

function configured(files: Record<string, string | Buffer>, config: object) {
  const dir = project({
    'App.vue': screen,
    'mavis.json': JSON.stringify(config, null, 2),
    ...files,
  })
  return { dir, ...readConfig(dir) }
}

function build(dir: string, config: AppConfig, target: Target) {
  const { identifier = 'com.example.shop', ...store } = config
  return compile({
    root: dir,
    files: [join(dir, 'App.vue')],
    target,
    app: { name: 'Shop', identifier, ...store },
  })
}

const file = (result: ReturnType<typeof build>, path: string) =>
  result.files.find((found) => found.path === path)?.contents ?? ''

const store = {
  identifier: 'com.acme.shop',
  version: '1.2.0',
  build: 7,
  icon: 'assets/icon.png',
  splash: { image: 'assets/logo.png', background: '#0b1f33' },
  ios: { team: 'ABCDE12345' },
}
const images = { 'assets/icon.png': png(1024, 1024), 'assets/logo.png': png(200, 200, true) }

describe('mavis.json', () => {
  it('reads what the stores show of an app and how it is signed', () => {
    const { config, diagnostics } = configured(images, store)
    expect(diagnostics).toEqual([])
    expect(config).toMatchObject({
      identifier: 'com.acme.shop',
      version: '1.2.0',
      build: 7,
      icon: { width: 1024, height: 1024 },
      splash: { image: { width: 200 }, background: '#0B1F33' },
      apple: { team: 'ABCDE12345' },
    })
  })

  it('reads the Sentry project and the StoreKit configuration, and says what is wrong', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mavis-sentry-config-'))
    try {
      writeFileSync(
        join(dir, 'mavis.json'),
        JSON.stringify({ sentry: { dsn: 'https://key@o1.ingest.sentry.io/2', environment: 'qa' } }),
      )
      expect(readConfig(dir).config?.sentry).toEqual({
        dsn: 'https://key@o1.ingest.sentry.io/2',
        environment: 'qa',
      })
      writeFileSync(join(dir, 'Products.storekit'), '{}')
      writeFileSync(
        join(dir, 'mavis.json'),
        JSON.stringify({ ios: { storekit: 'Products.storekit' } }),
      )
      expect(readConfig(dir).config?.apple).toEqual({ storekit: 'Products.storekit' })
      writeFileSync(
        join(dir, 'mavis.json'),
        JSON.stringify({ ios: { storekit: 'Missing.storekit' } }),
      )
      expect(readConfig(dir).diagnostics.map(({ message }) => message)).toEqual([
        'Missing.storekit cannot be read',
      ])
      writeFileSync(join(dir, 'mavis.json'), JSON.stringify({ sentry: { dsn: 'o1.sentry.io' } }))
      expect(readConfig(dir).diagnostics.map(({ message }) => message)).toEqual([
        'dsn is the DSN of the Sentry project, as in https://key@o1.ingest.sentry.io/2',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('says each mistake where its setting is written', () => {
    const { config, diagnostics } = configured(
      { 'assets/small.png': png(512, 512), 'assets/clear.png': png(1024, 1024, true) },
      {
        version: 'v1',
        build: 0,
        icon: 'assets/small.png',
        splash: { background: 'navy' },
        ios: { team: 'acme' },
        name: 'Shop',
      },
    )
    expect(config).toBeUndefined()
    expect(diagnostics.map(({ span, message }) => `${span.start.line}: ${message}`)).toEqual([
      '11: name is not a setting of mavis.json: it takes identifier, version, build, icon, splash, ios, links, push, theme, translations, sentry, maps',
      '2: version is one to three numbers with dots between them, as in "1.2.0"',
      '3: build is a whole number from 1, which grows with each upload',
      '4: The icon is a PNG of 1024 by 1024 pixels, and assets/small.png is 512 by 512',
      '6: background is a color as #RRGGBB, as in "#0B1F33"',
      '9: team is the ten letters and digits of an Apple developer team, as in "ABCDE12345"',
    ])
    expect(
      configured({ 'assets/clear.png': png(1024, 1024, true) }, { icon: 'assets/clear.png' })
        .diagnostics[0]?.message,
    ).toBe(
      'The App Store refuses an icon with transparency: save assets/clear.png without an alpha channel',
    )

    expect(
      configured({}, { links: { scheme: 'shop', domains: ['shop.example.com'] } }).config,
    ).toEqual({ links: { scheme: 'shop', domains: ['shop.example.com'] } })
    expect(
      configured({}, { links: { scheme: 'https', domains: ['not a host'] } }).diagnostics.map(
        ({ message }) => message,
      ),
    ).toEqual([
      'scheme is the app\'s own, in lowercase letters, digits, +, - and ., as in "shop"',
      'domains is a list of host names, as in ["shop.example.com"]',
    ])
  })
})

describe('an iOS app for the App Store', () => {
  it('is a Swift package with its version, team, icon and launch screen', () => {
    const { dir, config } = configured(images, store)
    const result = build(dir, config!, 'swiftui')
    expect(result.diagnostics).toEqual([])
    const manifest = file(result, 'Shop.swiftpm/Package.swift')
    expect(manifest).toContain(
      [
        'bundleIdentifier: "com.acme.shop",',
        '            teamIdentifier: "ABCDE12345",',
        '            displayVersion: "1.2.0",',
        '            bundleVersion: "7",',
        '            appIcon: .asset("AppIcon"),',
      ].join('\n'),
    )
    expect(manifest).toContain('additionalInfoPlistContentFilePath: "AdditionalInfo.plist"')
    expect(file(result, 'Shop.swiftpm/AdditionalInfo.plist')).toContain(
      '<key>UILaunchScreen</key><dict><key>UIColorName</key><string>LaunchBackground</string><key>UIImageName</key><string>LaunchImage</string></dict>',
    )
    const catalog = 'Shop.swiftpm/Sources/Assets.xcassets/'
    expect(JSON.parse(file(result, `${catalog}AppIcon.appiconset/Contents.json`))).toMatchObject({
      images: [{ filename: 'AppIcon.png', size: '1024x1024', platform: 'ios' }],
    })
    expect(
      JSON.parse(file(result, `${catalog}LaunchBackground.colorset/Contents.json`)).colors[0].color
        .components,
    ).toEqual({ alpha: '1.000', red: '0.043', green: '0.122', blue: '0.200' })
    expect(file(result, `${catalog}AppIcon.appiconset/AppIcon.png`)).toBe(
      images['assets/icon.png'].toString('base64'),
    )
  })

  it('is an Xcode project when it has entitlements, which a Swift package cannot sign', () => {
    const entitlements = {
      'aps-environment': 'production',
      'com.apple.developer.associated-domains': ['applinks:shop.example.com'],
    }
    const { dir, config } = configured(images, { ...store, ios: { ...store.ios, entitlements } })
    const result = build(dir, config!, 'swiftui')
    expect(result.diagnostics).toEqual([])
    expect(result.files.some(({ path }) => path.startsWith('Shop.swiftpm/'))).toBe(false)
    const pbxproj = file(result, 'Shop/Shop.xcodeproj/project.pbxproj')
    for (const setting of [
      'CODE_SIGN_ENTITLEMENTS = Shop.entitlements;',
      'DEVELOPMENT_TEAM = ABCDE12345;',
      'MARKETING_VERSION = 1.2.0;',
      'CURRENT_PROJECT_VERSION = 7;',
      'PRODUCT_BUNDLE_IDENTIFIER = com.acme.shop;',
      'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',
      'INFOPLIST_FILE = Info.plist;',
      'PRODUCT_NAME = "$(TARGET_NAME)";',
      'isa = PBXFileSystemSynchronizedRootGroup;',
    ]) {
      expect(pbxproj).toContain(setting)
    }
    expect(pbxproj).not.toContain('INFOPLIST_KEY_UILaunchScreen_Generation')
    expect(file(result, 'Shop/Shop.xcodeproj/xcshareddata/xcschemes/Shop.xcscheme')).toContain(
      'ReferencedContainer = "container:Shop.xcodeproj"',
    )
    expect(file(result, 'Shop/Shop.entitlements')).toContain(
      [
        '    <key>com.apple.developer.associated-domains</key>',
        '    <array>',
        '        <string>applinks:shop.example.com</string>',
        '    </array>',
      ].join('\n'),
    )
    expect(file(result, 'Shop/Info.plist')).toContain('<key>UILaunchScreen</key>')
    expect(file(result, 'Shop/Sources/App/ShopApp.swift')).toContain(
      'struct ShopApp: SwiftUI.App {',
    )
    expect(
      result.files.some(({ path }) => path === 'Shop/Sources/Assets.xcassets/Contents.json'),
    ).toBe(true)
    expect(build(dir, config!, 'swiftui').files).toEqual(result.files)
  })

  it.skipIf(!hasSwift)('writes a project file that property lists read', () => {
    const { dir, config } = configured(images, { ...store, ios: { entitlements: {} } })
    const path = join(dir, 'project.pbxproj')
    writeFileSync(path, file(build(dir, config!, 'swiftui'), 'Shop/Shop.xcodeproj/project.pbxproj'))
    expect(execFileSync('plutil', ['-lint', path], { encoding: 'utf8' })).toContain('OK')
  })
})

describe('an Android app for Google Play', () => {
  it('has its version, icon, splash and upload key', () => {
    const { dir, config } = configured(images, store)
    const result = build(dir, config!, 'compose')
    expect(result.diagnostics).toEqual([])
    const gradle = file(result, 'Shop/build.gradle.kts')
    expect(gradle).toContain('versionCode = 7\n        versionName = "1.2.0"')
    expect(gradle).toContain('upload("keystore")?.let { keystore ->')
    expect(gradle).toContain('signingConfig = signingConfigs.findByName("upload")')
    const manifest = file(result, 'Shop/src/main/AndroidManifest.xml')
    expect(manifest).toContain('android:icon="@mipmap/ic_launcher"')
    expect(manifest).toContain('android:theme="@style/MavisTheme"')
    const res = 'Shop/src/main/res/'
    expect(file(result, `${res}mipmap-anydpi-v26/ic_launcher.xml`)).toContain(
      '<inset android:drawable="@drawable/mavis_icon" android:inset="16.7%" />',
    )
    expect(file(result, `${res}values-v31/themes.xml`)).toContain(
      '<item name="android:windowSplashScreenBackground">@color/mavis_splash_background</item>',
    )
    expect(file(result, `${res}values/colors.xml`)).toContain(
      '<color name="mavis_splash_background">#0B1F33</color>',
    )
  })

  it('takes the splash away at its first frame, without the fade of the system', () => {
    const result = build(project({ 'App.vue': screen }), {}, 'compose')
    expect(file(result, 'Shop/src/main/kotlin/com/example/shop/MainActivity.kt')).toContain(
      '        super.onCreate(savedInstanceState)\n        if (Build.VERSION.SDK_INT >= 31) splashScreen.setOnExitAnimationListener { it.remove() }\n',
    )
  })

  it('keeps what it had without mavis.json', () => {
    const result = build(project({ 'App.vue': screen }), {}, 'compose')
    expect(file(result, 'Shop/build.gradle.kts')).toContain(
      'versionCode = 1\n        versionName = "1.0"',
    )
    expect(file(result, 'Shop/src/main/AndroidManifest.xml')).toContain(
      'android:theme="@android:style/Theme.Material.Light.NoActionBar"',
    )
    expect(result.files.some(({ path }) => path.includes('/res/'))).toBe(false)
  })
})

describe('--release', () => {
  function machine(existing: string[] = []) {
    const ran: string[] = []
    const written = new Map<string, string>()
    const fake: Machine = {
      async exec(command, args, options) {
        ran.push(`${[command, ...args].join(' ')} @${options?.cwd ?? ''}`)
        return { code: 0, output: '' }
      },
      start: () => {},
      follow: () => () => {},
      read: () => undefined,
      sleep: async () => {},
      exists: (path) => existing.includes(path),
      write: (path, contents) => written.set(path, contents),
      list: (directory) => (directory.endsWith('bundle/release') ? ['Shop-release.aab'] : []),
      env: {
        MAVIS_ASC_KEY_PATH: '/keys/AuthKey.p8',
        MAVIS_ASC_KEY_ID: 'KEY',
        MAVIS_ASC_ISSUER_ID: 'ISSUER',
      },
      platform: 'darwin',
      home: '/home',
    }
    return { fake, ran, written }
  }

  it('archives the Xcode project and signs an .ipa for App Store Connect', async () => {
    const { fake, ran, written } = machine(['/work/ios/Shop/Shop.xcodeproj'])
    const said: string[] = []
    const app = { name: 'Shop', identifier: 'com.acme.shop', team: 'ABCDE12345' }
    expect(
      await release(
        { out: '/work/ios', app, target: 'swiftui', say: (line) => said.push(line) },
        fake,
      ),
    ).toBe(true)
    const key =
      '-authenticationKeyPath /keys/AuthKey.p8 -authenticationKeyID KEY -authenticationKeyIssuerID ISSUER'
    expect(ran).toEqual([
      `xcodebuild archive -project Shop.xcodeproj -scheme Shop -destination generic/platform=iOS -archivePath /work/ios/.build/release/Shop.xcarchive -derivedDataPath /work/ios/.build/xcode-release -allowProvisioningUpdates ${key} -quiet @/work/ios/Shop`,
      `xcodebuild -exportArchive -archivePath /work/ios/.build/release/Shop.xcarchive -exportPath /work/ios/release -exportOptionsPlist /work/ios/.build/release/ExportOptions.plist -allowProvisioningUpdates ${key} -quiet @/work/ios/Shop`,
    ])
    expect(written.get('/work/ios/.build/release/ExportOptions.plist')).toContain(
      '<key>method</key>\n    <string>app-store-connect</string>',
    )
    expect(said.at(-1)).toMatch(/^Wrote \/work\/ios\/release\/Shop\.ipa in /)
  })

  it('asks for the team that signs the app', async () => {
    const { fake, ran } = machine()
    const said: string[] = []
    const app = { name: 'Shop', identifier: 'com.acme.shop' }
    expect(
      await release({ out: 'ios', app, target: 'swiftui', say: (line) => said.push(line) }, fake),
    ).toBe(false)
    expect(ran).toEqual([])
    expect(said).toEqual([
      'The App Store takes an app signed by a team: give "ios": { "team": "…" } in mavis.json',
    ])
  })

  it('bundles the Android app with Gradle', async () => {
    const { fake, ran } = machine()
    const said: string[] = []
    const app = { name: 'Shop', identifier: 'com.acme.shop' }
    expect(
      await release(
        { out: '/work/android', app, target: 'compose', say: (line) => said.push(line) },
        fake,
      ),
    ).toBe(true)
    expect(ran).toEqual(['./gradlew bundleRelease -q @/work/android/Shop'])
    expect(said.at(-1)).toMatch(
      /^Wrote \/work\/android\/Shop\/build\/outputs\/bundle\/release\/Shop-release\.aab in /,
    )
  })
})
