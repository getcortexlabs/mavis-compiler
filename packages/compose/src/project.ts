import { readFileSync } from 'node:fs'
import {
  mergeRequirements,
  usageEntries,
  type App,
  type NativeRequirements,
  type OutputFile,
  type Permission,
  type Platform,
} from '@getcortexlabs/mavis-compiler-ir'
import { name, quote } from './kotlin.js'
import { folder } from './layout.js'
import { firebaseValues, PUSH_CHANNEL } from './push.js'

const wrapper = [
  'gradlew',
  'gradlew.bat',
  'gradle/wrapper/gradle-wrapper.properties',
  'gradle/wrapper/gradle-wrapper.jar',
]

function gradleWrapper(): OutputFile[] {
  return wrapper.map((path) => {
    const data = readFileSync(new URL(`../templates/wrapper/${path}`, import.meta.url))
    return path.endsWith('.jar')
      ? { path, contents: data.toString('base64'), encoding: 'base64' }
      : {
          path,
          contents: data.toString('utf8'),
          ...(path === 'gradlew' ? { executable: true } : {}),
        }
  })
}
const androidBuild = (app: App, base: string, extra: string) => `plugins {
    id("com.android.application") version "8.13.2"
    id("org.jetbrains.kotlin.android") version "2.2.20"
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.20"
}

/** The upload key of Google Play, from MAVIS_UPLOAD_* or from mavis.upload.* in gradle.properties. */
fun upload(name: String): String? =
    providers.environmentVariable("MAVIS_UPLOAD_" + name.uppercase())
        .orElse(providers.gradleProperty("mavis.upload." + name.lowercase()))
        .orNull

android {
    namespace = ${quote(base)}
    compileSdk = 36
    defaultConfig {
        applicationId = ${quote(app.identifier)}
        minSdk = 23
        targetSdk = 36
        versionCode = ${app.build ?? 1}
        versionName = ${quote(app.version ?? '1.0')}
    }
    signingConfigs {
        upload("keystore")?.let { keystore ->
            create("upload") {
                storeFile = file(keystore)
                storePassword = upload("store_password")
                keyAlias = upload("key_alias")
                keyPassword = upload("key_password") ?: upload("store_password")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("upload")
        }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.compose.foundation:foundation:1.9.1")
    implementation("androidx.compose.ui:ui-tooling-preview:1.9.1")${extra}
    debugImplementation("androidx.compose.ui:ui-tooling:1.9.1")
}
`

const desktopBuild = (base: string, extra: string, usage: string) => `plugins {
    kotlin("jvm") version "2.2.20"
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.20"
    id("org.jetbrains.compose") version "1.9.1"
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation(compose.desktop.currentOs)${extra}
}

compose.desktop {
    application ${
      usage
        ? `{
        mainClass = "${base}.MainKt"
        nativeDistributions {
            macOS {
                infoPlist { extraKeysRawXml = ${quote(usage)} }
            }
        }
    }`
        : `{ mainClass = "${base}.MainKt" }`
    }
}
`

/**
 * What Android itself handles by recreating the activity, and a composable by drawing again:
 * turning, resizing, folding and the keyboard leave the app's state where it was, as they do on
 * an iPhone. A change of language still starts the activity over, as it restarts an iPhone app.
 */
const CONFIGURATION_CHANGES = [
  'orientation',
  'screenSize',
  'screenLayout',
  'smallestScreenSize',
  'density',
  'fontScale',
  'keyboard',
  'keyboardHidden',
  'navigation',
  'touchscreen',
  'uiMode',
].join('|')

/**
 * A debug build may reach a server on the computer over plain HTTP: as localhost, as 127.0.0.1
 * through \`adb reverse\`, and as 10.0.2.2 from the emulator. A release build reaches HTTPS only.
 */
const DEBUG_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/mavis_debug_network" />
</manifest>
`

const DEBUG_NETWORK = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
    </domain-config>
</network-security-config>
`

/** What lets the camera app write the photo that takePhoto gives into the app's cache. */
const PHOTO_PROVIDER = `
        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.mavis.photos" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/mavis_photo_paths" />
        </provider>`

/** What Android calls each permission that a native may ask the person for. */
const ANDROID_PERMISSIONS: Readonly<Record<Permission, (string | [string, number])[]>> = {
  camera: ['android.permission.CAMERA'],
  microphone: ['android.permission.RECORD_AUDIO'],
  location: [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
  ],
  photos: [
    'android.permission.READ_MEDIA_IMAGES',
    ['android.permission.READ_EXTERNAL_STORAGE', 32],
  ],
  contacts: ['android.permission.READ_CONTACTS'],
  calendar: ['android.permission.READ_CALENDAR', 'android.permission.WRITE_CALENDAR'],
  bluetooth: [
    'android.permission.BLUETOOTH_CONNECT',
    'android.permission.BLUETOOTH_SCAN',
    ['android.permission.BLUETOOTH', 30],
    ['android.permission.BLUETOOTH_ADMIN', 30],
  ],
  motion: ['android.permission.ACTIVITY_RECOGNITION'],
  biometrics: ['android.permission.USE_BIOMETRIC'],
  speech: ['android.permission.RECORD_AUDIO'],
}

function xml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function packaged(
  files: OutputFile[],
  app: App,
  base: string,
  platform: Platform,
  assets: OutputFile[] = [],
  needsInternet = false,
  needed: Omit<NativeRequirements, 'span'> = mergeRequirements([], [], 'android'),
  languages: string[] = [],
  background?: { minutes: number },
): OutputFile[] {
  const android = platform === 'mobile'
  const extra: string[] = []
  const refreshes = android && background !== undefined
  const has = (path: string) => files.some((file) => file.path === path)
  const photographs = has('platform/MavisPhotos.kt')
  const presentations = has('designsystem/Presentations.kt')
  const material3 = [
    'designsystem/Fields.kt',
    'designsystem/Tabs.kt',
    'designsystem/Forms.kt',
    'designsystem/ListItems.kt',
    'data/Http.kt',
  ].some(has)
  if (material3)
    extra.push(
      android
        ? '"androidx.compose.material3:material3:1.4.0"'
        : '"org.jetbrains.compose.material3:material3:1.9.0"',
    )
  if (presentations && (!android || !material3))
    extra.push(android ? '"androidx.compose.material3:material3:1.4.0"' : 'compose.material')
  if (has('data/Http.kt')) extra.push('"com.squareup.okhttp3:okhttp:4.12.0"')
  if (android && has('designsystem/Video.kt'))
    extra.push('"androidx.media3:media3-exoplayer:1.8.0"', '"androidx.media3:media3-ui:1.8.0"')
  if (android && has('designsystem/Map.kt'))
    extra.push('"com.google.maps.android:maps-compose:6.7.2"')
  if (has('util/Lists.kt'))
    extra.push('"org.jetbrains.kotlinx:kotlinx-collections-immutable:0.4.0"')
  if (has('data/Json.kt') || has('model/RouteDiagnostics.kt'))
    extra.push('"org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1"')
  const coordinates = needed.dependencies[android ? 'android' : 'desktop']
  for (const coordinate of coordinates) extra.push(JSON.stringify(coordinate))
  if (refreshes && !coordinates.some((each) => each.startsWith('androidx.work:work-runtime')))
    extra.push(JSON.stringify(WORK_MANAGER))
  const dependencies = extra.map((dependency) => `\n    implementation(${dependency})`).join('')
  const oldest = new Map<string, number | undefined>()
  const permit = (entry: string | [string, number]) => {
    const [permission, max] = typeof entry === 'string' ? [entry, undefined] : entry
    if (!oldest.has(permission) || max === undefined) oldest.set(permission, max)
  }
  if (needsInternet) permit('android.permission.INTERNET')
  for (const { name } of needed.permissions) ANDROID_PERMISSIONS[name].forEach(permit)
  needed.androidPermissions.forEach(permit)
  const declared = [...oldest]
    .map(
      ([permission, max]) =>
        `\n    <uses-permission android:name="${permission}"${max === undefined ? '' : ` android:maxSdkVersion="${max}"`} />`,
    )
    .join('')
  const metadata = needed.androidMetadata
    .map(
      ({ name, value }) =>
        `\n        <meta-data android:name="${xml(name)}" android:value="${xml(value)}" />`,
    )
    .join('')
  const src = `src/main/kotlin/${folder(base)}/`
  const toasts = files.some(
    ({ path, contents }) =>
      path === 'platform/MavisDevice.kt' && contents.includes('fun MvToastHost('),
  )
  const toasted = (root: string) =>
    toasts
      ? `androidx.compose.foundation.layout.Box { ${root}; ${base}.platform.MvToastHost() }`
      : root
  const asks = android && has('platform/MavisPermissions.kt')
  const keeps = has('data/StoragePlatform.kt')
  const caches = has('data/Http.kt')
  const opens = has('designsystem/Links.kt')
  const pushes = android && has('platform/MavisPush.kt')
  const firebase = pushes && app.push?.firebase && firebaseValues(app.push.firebase, app.identifier)
  const notifies = pushes || (android && has('platform/MavisNotifications.kt'))
  const auths = android && has('platform/MavisAuth.kt')
  const measures = has('platform/MavisWindow.kt')
  const statusHost = has('designsystem/StatusBar.kt')
  const inset = (body: string) =>
    statusHost ? `${base}.designsystem.MvStatusHost(window) { ${body} }` : body
  const shown = (root: string) => (measures ? `MvMeasured { ${root}() }` : `${root}()`)
  const schemes = (needed.androidSchemes ?? [])
    .map(
      (scheme) => `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${scheme}" />
            </intent-filter>`,
    )
    .join('')
  const opened = (intent: string) =>
    `MvLinks.open(${intent}.data?.toString()${notifies ? ` ?: ${intent}.getStringExtra("link")` : ''})`
  const messaging = pushes
    ? `
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="${PUSH_CHANNEL}" />
        <service android:name=".platform.MvMessagingService" android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>`
    : ''
  const places = [
    ...(keeps ? [`import ${base}.data.MvFiles`] : []),
    ...(caches ? [`import ${base}.data.MvOffline`, `import ${base}.data.mvUserCache`] : []),
  ]
  const root = `import ${base}.ui.${name(app.root)}${asks ? `\nimport ${base}.platform.MvPermissions` : ''}${refreshes ? `\nimport ${base}.platform.MvBackground` : ''}`
  const hosts: OutputFile[] = android
    ? [
        {
          path: 'gradle.properties',
          contents: 'android.useAndroidX=true\norg.gradle.jvmargs=-Xmx4g -Dfile.encoding=UTF-8\n',
        },
        {
          path: 'src/main/AndroidManifest.xml',
          contents: `<manifest xmlns:android="http://schemas.android.com/apk/res/android">${declared}
    <application android:label="${app.name}"${app.icon ? ' android:icon="@mipmap/ic_launcher"' : ''}${languages.length > 1 ? ' android:localeConfig="@xml/locales_config"' : ''} android:theme="${app.splash ? '@style/MavisTheme' : '@android:style/Theme.Material.Light.NoActionBar'}">${metadata}
        <activity android:name=".MainActivity" android:configChanges="${CONFIGURATION_CHANGES}"${has('designsystem/Interaction.kt') ? ' android:windowSoftInputMode="adjustResize"' : ''}${opens || auths ? ' android:launchMode="singleTask"' : ''} android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>${opens ? linkFilters(app) : ''}${auths ? schemes : ''}
        </activity>${messaging}${photographs ? PHOTO_PROVIDER : ''}
    </application>
</manifest>
`,
        },
        {
          path: 'src/main/baseline-prof.txt',
          contents: baselineProfile(base),
        },
        ...storeResources(app),
        ...(firebase ? [{ path: 'src/main/res/values/firebase.xml', contents: firebase }] : []),
        ...(needsInternet || needed.androidPermissions.includes('android.permission.INTERNET')
          ? [
              { path: 'src/debug/AndroidManifest.xml', contents: DEBUG_MANIFEST },
              { path: 'src/debug/res/xml/mavis_debug_network.xml', contents: DEBUG_NETWORK },
            ]
          : []),
        ...(photographs
          ? [
              {
                path: 'src/main/res/xml/mavis_photo_paths.xml',
                contents:
                  '<?xml version="1.0" encoding="utf-8"?>\n<paths>\n    <cache-path name="mavis-photos" path="mavis-photos/" />\n</paths>\n',
              },
            ]
          : []),
        ...(languages.length > 1
          ? [
              {
                path: 'src/main/res/xml/locales_config.xml',
                contents: `<?xml version="1.0" encoding="utf-8"?>\n<locale-config xmlns:android="http://schemas.android.com/apk/res/android">\n${languages.map((language) => `    <locale android:name="${language}" />\n`).join('')}</locale-config>\n`,
              },
            ]
          : []),
        {
          path: src + 'MainActivity.kt',
          contents: `package ${base}

${opens || auths ? 'import android.content.Intent\n' : ''}import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.DisposableEffect
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
${root}\nimport ${base}.designsystem.MvTheme${measures ? `\nimport ${base}.platform.MvMeasured` : ''}${opens ? `\nimport ${base}.designsystem.MvLinks` : ''}${auths ? `\nimport ${base}.platform.MvAuth` : ''}${places
            .filter((line) => !line.endsWith('mvUserCache'))
            .map((line) => '\n' + line)
            .join('')}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 31) splashScreen.setOnExitAnimationListener { it.remove() }${asks ? '\n        MvPermissions.activity = this' : ''}${keeps ? '\n        MvFiles.directory = filesDir' : ''}${refreshes ? `\n        MvBackground.schedule(this, ${background!.minutes})` : ''}${caches ? '\n        MvOffline.directory = java.io.File(cacheDir, "mavis-http")' : ''}${opens ? `\n        if (savedInstanceState == null${auths ? ' && !MvAuth.received(intent)' : ''}) ${opened('intent?')}` : ''}
        setContent {
            val dark = isSystemInDarkTheme()
            DisposableEffect(dark) {
                enableEdgeToEdge()
                onDispose {}
            }
            MvTheme { ${inset(`Box(Modifier.safeDrawingPadding()) { ${shown(name(app.root))} }`)} }
        }
    }${
      opens || auths
        ? `

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)${auths ? '\n        if (MvAuth.received(intent)) return' : ''}${opens ? `\n        ${opened('intent')}` : ''}
    }`
        : ''
    }${
      asks
        ? `

    override fun onDestroy() {
        if (MvPermissions.activity === this) MvPermissions.activity = null
        super.onDestroy()
    }`
        : ''
    }
}
`,
        },
      ]
    : [
        {
          path: src + 'Main.kt',
          contents: `package ${base}

import androidx.compose.ui.window.Window
import androidx.compose.ui.window.application
${root}\nimport ${base}.designsystem.MvTheme${measures ? `\nimport ${base}.platform.MvMeasured` : ''}${places
            .filter((line) => !line.endsWith('MvFiles'))
            .map((line) => '\n' + line)
            .join('')}

${
  caches || app.sentry
    ? `fun main() {${
        app.sentry
          ? `
    io.sentry.Sentry.init { options ->
        options.dsn = ${quote(app.sentry.dsn)}${app.sentry.environment ? `\n        options.environment = ${quote(app.sentry.environment)}` : ''}
    }`
          : ''
      }${caches ? `\n    MvOffline.directory = mvUserCache(${quote(app.identifier)})` : ''}
    application {
        Window(onCloseRequest = ::exitApplication, title = ${quote(app.name)}) { MvTheme { ${toasted(shown(name(app.root)))} } }
    }
}`
    : `fun main() = application {
    Window(onCloseRequest = ::exitApplication, title = ${quote(app.name)}) { MvTheme { ${toasted(shown(name(app.root)))} } }
}`
}
`,
        },
      ]
  return [
    {
      path: 'settings.gradle.kts',
      contents: `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositories { google(); mavenCentral()${needed.repositories.map((url) => `; maven(${quote(url)})`).join('')} }
}
rootProject.name = ${quote(app.name)}
`,
    },
    {
      path: 'build.gradle.kts',
      contents: android
        ? androidBuild(app, base, dependencies)
        : desktopBuild(base, dependencies, usageEntries(needed.permissions)),
    },
    ...gradleWrapper(),
    ...hosts,
    ...(refreshes
      ? [
          {
            path: `${src}platform/MavisBackground.kt`,
            contents: backgroundWorker(base, name(app.root), keeps, asks),
          },
        ]
      : []),
    ...assets.map((f) => ({
      ...f,
      path: `src/main/${android ? 'assets' : 'resources'}/mavis/${f.path}`,
    })),
    ...files.map((f) => ({ ...f, path: src + f.path })),
  ].map((f) => ({ ...f, path: app.name + '/' + f.path }))
}

/**
 * The app's own classes, compiled ahead of time when it is installed so that its first launch
 * and first scroll do not wait for the JIT. Compose and the libraries bring profiles of their own.
 */
function baselineProfile(base: string): string {
  const classes = folder(base)
  return `HSPL${classes}/**->**(**)**\nL${classes}/**;\n`
}

const RESOURCES = 'src/main/res/'
const NAMESPACE = 'xmlns:android="http://schemas.android.com/apk/res/android"'

/**
 * The icon and what shows while the app starts. The icon is adaptive from Android 8: the image
 * fills the part that every launcher shows, on white. From Android 12 the app starts on the
 * color of the splash, with its image in the middle.
 */
function storeResources(app: App): OutputFile[] {
  const files: OutputFile[] = []
  const colors: string[] = []
  if (app.icon) {
    files.push(
      {
        path: RESOURCES + 'drawable-nodpi/mavis_icon.png',
        contents: app.icon.contents,
        encoding: 'base64',
      },
      {
        path: RESOURCES + 'mipmap/ic_launcher.xml',
        contents: `<bitmap ${NAMESPACE} android:src="@drawable/mavis_icon" />\n`,
      },
      {
        path: RESOURCES + 'mipmap-anydpi-v26/ic_launcher.xml',
        contents: `<adaptive-icon ${NAMESPACE}>
    <background android:drawable="@color/mavis_icon_background" />
    <foreground>
        <inset android:drawable="@drawable/mavis_icon" android:inset="16.7%" />
    </foreground>
</adaptive-icon>
`,
      },
    )
    colors.push('<color name="mavis_icon_background">#FFFFFF</color>')
  }
  const { splash } = app
  if (splash) {
    if (splash.image) {
      files.push(
        {
          path: RESOURCES + 'drawable-nodpi/mavis_splash_image.png',
          contents: splash.image.contents,
          encoding: 'base64',
        },
        {
          path: RESOURCES + 'drawable/mavis_splash.xml',
          contents: `<inset ${NAMESPACE} android:drawable="@drawable/mavis_splash_image" android:inset="16.7%" />\n`,
        },
      )
    }
    if (splash.background)
      colors.push(`<color name="mavis_splash_background">${splash.background}</color>`)
    const parent = 'parent="@android:style/Theme.Material.Light.NoActionBar"'
    const items = [
      ...(splash.background
        ? [
            '<item name="android:windowSplashScreenBackground">@color/mavis_splash_background</item>',
          ]
        : []),
      ...(splash.image
        ? ['<item name="android:windowSplashScreenAnimatedIcon">@drawable/mavis_splash</item>']
        : []),
    ]
    files.push(
      {
        path: RESOURCES + 'values/themes.xml',
        contents: `<resources>\n    <style name="MavisTheme" ${parent} />\n</resources>\n`,
      },
      {
        path: RESOURCES + 'values-v31/themes.xml',
        contents: `<resources>\n    <style name="MavisTheme" ${parent}>\n${items.map((item) => `        ${item}\n`).join('')}    </style>\n</resources>\n`,
      },
    )
  }
  if (colors.length) {
    files.push({
      path: RESOURCES + 'values/colors.xml',
      contents: `<resources>\n${colors.map((color) => `    ${color}\n`).join('')}</resources>\n`,
    })
  }
  return files
}

/** The links an app opens: its own scheme, and https links of its domains, which Android checks. */
function linkFilters(app: App): string {
  const filter = (data: string[], verified: boolean) => `
            <intent-filter${verified ? ' android:autoVerify="true"' : ''}>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />${data.map((line) => `\n                <data ${line} />`).join('')}
            </intent-filter>`
  const { scheme, domains = [] } = app.links ?? {}
  return [
    ...(scheme ? [filter([`android:scheme="${scheme}"`], false)] : []),
    ...(domains.length
      ? [
          filter(
            ['android:scheme="https"', ...domains.map((domain) => `android:host="${domain}"`)],
            true,
          ),
        ]
      : []),
  ].join('')
}

const WORK_MANAGER = 'androidx.work:work-runtime-ktx:2.10.2'

/**
 * The periodic work that WorkManager runs when Android lets it, every so many minutes at the
 * earliest, which calls what the root component does in the background.
 */
function backgroundWorker(base: string, root: string, keeps: boolean, asks: boolean): string {
  return `package ${base}.platform

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import ${base}.ui.${root}Background${keeps ? `\nimport ${base}.data.MvFiles` : ''}

class MvBackgroundWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {${asks ? '\n        MvPermissions.context = applicationContext' : ''}${keeps ? '\n        if (MvFiles.directory == null) MvFiles.directory = applicationContext.filesDir' : ''}
        try {
            ${root}Background()
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (error: Exception) {
            Log.e("Mavis", "The background refresh failed: " + error.stackTraceToString())
        }
        return Result.success()
    }
}

object MvBackground {
    fun schedule(context: Context, minutes: Long) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "mavis-background",
            ExistingPeriodicWorkPolicy.UPDATE,
            PeriodicWorkRequestBuilder<MvBackgroundWorker>(minutes, TimeUnit.MINUTES).build(),
        )
    }
}
`
}
