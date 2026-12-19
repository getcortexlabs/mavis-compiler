import { createHash } from 'node:crypto'
import * as ir from '@getcortexlabs/mavis-compiler-ir'

const CATALOG = 'Assets.xcassets'
const ICON = 'AppIcon'
const LAUNCH_IMAGE = 'LaunchImage'
const LAUNCH_BACKGROUND = 'LaunchBackground'

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
const INFO = { author: 'xcode', version: 1 }

/** The asset catalog of the icon and of what shows while the app starts, when the app has them. */
export function assetCatalog(app: ir.App): ir.OutputFile[] {
  const files: ir.OutputFile[] = []
  const image = (folder: string, name: string, picture: ir.AppImage, entry: object) => {
    files.push(
      { path: `${CATALOG}/${folder}/${name}.png`, contents: picture.contents, encoding: 'base64' },
      {
        path: `${CATALOG}/${folder}/Contents.json`,
        contents: json({ images: [{ filename: `${name}.png`, ...entry }], info: INFO }),
      },
    )
  }
  if (app.icon) {
    image(`${ICON}.appiconset`, ICON, app.icon, {
      idiom: 'universal',
      platform: 'ios',
      size: '1024x1024',
    })
  }
  if (app.splash?.image)
    image(`${LAUNCH_IMAGE}.imageset`, LAUNCH_IMAGE, app.splash.image, { idiom: 'universal' })
  const background = app.splash?.background
  if (background) {
    const channel = (at: number) => (parseInt(background.slice(at, at + 2), 16) / 255).toFixed(3)
    const color = {
      'color-space': 'srgb',
      components: { alpha: '1.000', red: channel(1), green: channel(3), blue: channel(5) },
    }
    files.push({
      path: `${CATALOG}/${LAUNCH_BACKGROUND}.colorset/Contents.json`,
      contents: json({ colors: [{ color, idiom: 'universal' }], info: INFO }),
    })
  }
  return files.length
    ? [{ path: `${CATALOG}/Contents.json`, contents: json({ info: INFO }) }, ...files]
    : []
}

/** What iOS shows while the app starts, as entries of its Info.plist. */
export function launchEntries(app: ir.App): string | undefined {
  const { splash } = app
  if (!splash?.image && !splash?.background) return undefined
  const entries = [
    ...(splash.background ? [`<key>UIColorName</key><string>${LAUNCH_BACKGROUND}</string>`] : []),
    ...(splash.image ? [`<key>UIImageName</key><string>${LAUNCH_IMAGE}</string>`] : []),
  ]
  return `<key>UILaunchScreen</key><dict>${entries.join('')}</dict>`
}

/** The scheme of the links that open the app, as an entry of its Info.plist. */
export function linkEntries(app: ir.App): string | undefined {
  const scheme = app.links?.scheme
  if (!scheme) return undefined
  return `<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>${app.identifier}</string><key>CFBundleURLSchemes</key><array><string>${scheme}</string></array></dict></array>`
}

/**
 * What the app is signed with: the domains whose https links it opens, which iOS checks, and the
 * APNs environment of push notifications, which Xcode makes production's when the app is exported
 * for the App Store.
 */
function entitlements(app: ir.App): Readonly<Record<string, ir.PlistValue>> {
  const domains = app.links?.domains ?? []
  return {
    ...(app.push && { 'aps-environment': 'development' }),
    ...app.apple?.entitlements,
    ...(domains.length && {
      'com.apple.developer.associated-domains': domains.map((domain) => `applinks:${domain}`),
    }),
  }
}

const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A value of a property list, as XML. */
export function plistValue(value: ir.PlistValue, indent = ''): string {
  const inner = indent + '    '
  if (typeof value === 'string') return `${indent}<string>${escaped(value)}</string>`
  if (typeof value === 'boolean') return `${indent}<${value}/>`
  if (typeof value === 'number') return `${indent}<integer>${value}</integer>`
  if (Array.isArray(value)) {
    if (!value.length) return `${indent}<array/>`
    return [
      `${indent}<array>`,
      ...value.map((item) => plistValue(item, inner)),
      `${indent}</array>`,
    ].join('\n')
  }
  const entries = Object.entries(value)
  if (!entries.length) return `${indent}<dict/>`
  return [
    `${indent}<dict>`,
    ...entries.flatMap(([key, item]) => [
      `${inner}<key>${escaped(key)}</key>`,
      plistValue(item, inner),
    ]),
    `${indent}</dict>`,
  ].join('\n')
}

const PLIST_HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">`

export const plistFile = (value: ir.PlistValue): string =>
  `${PLIST_HEAD}\n${plistValue(value)}\n</plist>\n`

/** Whether the app is an Xcode project: one with entitlements, which a Swift package cannot sign. */
export const isXcodeProject = (app: ir.App | undefined, platform: ir.Platform): boolean =>
  platform === 'mobile' &&
  (app?.apple?.entitlements !== undefined ||
    Boolean(app?.links?.domains?.length) ||
    app?.push !== undefined)

/** An identifier of the project file that stays the same from one build to the next. */
const id = (app: ir.App, name: string) =>
  createHash('sha256').update(`${app.identifier}:${name}`).digest('hex').slice(0, 24).toUpperCase()

const quoted = (text: string) => (/^[A-Za-z0-9_./]+$/.test(text) ? text : JSON.stringify(text))

function settings(entries: Record<string, string | string[]>, indent: string): string {
  return Object.entries(entries)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) =>
      Array.isArray(value)
        ? `${indent}${key} = (\n${value.map((item) => `${indent}\t${quoted(item)},`).join('\n')}\n${indent});`
        : `${indent}${key} = ${quoted(value)};`,
    )
    .join('\n')
}

const ORIENTATIONS = {
  INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone:
    'UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
  INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad:
    'UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
}

const SHARED_SETTINGS = {
  ALWAYS_SEARCH_USER_PATHS: 'NO',
  ENABLE_STRICT_OBJC_MSGSEND: 'YES',
  ENABLE_USER_SCRIPT_SANDBOXING: 'YES',
  IPHONEOS_DEPLOYMENT_TARGET: '17.0',
  LOCALIZATION_PREFERS_STRING_CATALOGS: 'YES',
  SDKROOT: 'iphoneos',
}

/**
 * The app as an Xcode project, for what a Swift package cannot hold: entitlements, which push,
 * deep links and Sign in with Apple need. Its sources are a folder that Xcode keeps in step with
 * the disk, so the files that a build adds or removes need no change to the project file.
 */
export function xcodeProject(
  app: ir.App,
  sources: ir.OutputFile[],
  info: string,
  packages: ir.NativeRequirements['swiftPackages'],
): ir.OutputFile[] {
  const name = app.name
  const ids = {
    project: id(app, 'project'),
    target: id(app, 'target'),
    product: id(app, 'product'),
    sources: id(app, 'sources group'),
    main: id(app, 'main group'),
    products: id(app, 'products group'),
    compile: id(app, 'sources phase'),
    link: id(app, 'frameworks phase'),
    copy: id(app, 'resources phase'),
    projectList: id(app, 'project configurations'),
    targetList: id(app, 'target configurations'),
    projectDebug: id(app, 'project debug'),
    projectRelease: id(app, 'project release'),
    targetDebug: id(app, 'target debug'),
    targetRelease: id(app, 'target release'),
  }
  const remote = packages.map((found) => ({ ...found, id: id(app, `package ${found.url}`) }))
  const products = remote.flatMap((found) =>
    found.products.map((product) => ({
      product,
      package: found.id,
      id: id(app, `product ${found.url} ${product}`),
      file: id(app, `linked ${found.url} ${product}`),
    })),
  )
  const target: Record<string, string | string[]> = {
    ...ORIENTATIONS,
    CODE_SIGN_ENTITLEMENTS: `${name}.entitlements`,
    CODE_SIGN_STYLE: 'Automatic',
    CURRENT_PROJECT_VERSION: String(app.build ?? 1),
    ENABLE_PREVIEWS: 'YES',
    GENERATE_INFOPLIST_FILE: 'YES',
    INFOPLIST_FILE: 'Info.plist',
    INFOPLIST_KEY_CFBundleDisplayName: name,
    INFOPLIST_KEY_UIApplicationSceneManifest_Generation: 'YES',
    INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents: 'YES',
    LD_RUNPATH_SEARCH_PATHS: ['$(inherited)', '@executable_path/Frameworks'],
    MARKETING_VERSION: app.version ?? '1.0',
    PRODUCT_BUNDLE_IDENTIFIER: app.identifier,
    PRODUCT_NAME: '$(TARGET_NAME)',
    SWIFT_EMIT_LOC_STRINGS: 'YES',
    SWIFT_VERSION: '5.0',
    TARGETED_DEVICE_FAMILY: '1,2',
    ...(app.icon && { ASSETCATALOG_COMPILER_APPICON_NAME: ICON }),
    ...(!launchEntries(app) && { INFOPLIST_KEY_UILaunchScreen_Generation: 'YES' }),
    ...(app.apple?.team && { DEVELOPMENT_TEAM: app.apple.team }),
  }
  const debug = {
    ...SHARED_SETTINGS,
    DEBUG_INFORMATION_FORMAT: 'dwarf',
    ENABLE_TESTABILITY: 'YES',
    GCC_OPTIMIZATION_LEVEL: '0',
    ONLY_ACTIVE_ARCH: 'YES',
    SWIFT_ACTIVE_COMPILATION_CONDITIONS: 'DEBUG $(inherited)',
    SWIFT_OPTIMIZATION_LEVEL: '-Onone',
  }
  const release = {
    ...SHARED_SETTINGS,
    DEBUG_INFORMATION_FORMAT: 'dwarf-with-dsym',
    SWIFT_COMPILATION_MODE: 'wholemodule',
    VALIDATE_PRODUCT: 'YES',
  }
  const configuration = (key: string, label: string, entries: Record<string, string | string[]>) =>
    `\t\t${key} /* ${label} */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(entries, '\t\t\t\t')}\n\t\t\t};\n\t\t\tname = ${label};\n\t\t};`
  const list = (key: string, debugKey: string, releaseKey: string) =>
    `\t\t${key} = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${debugKey} /* Debug */,\n\t\t\t\t${releaseKey} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};`
  const phase = (key: string, isa: string, files: string[] = []) =>
    `\t\t${key} = {\n\t\t\tisa = ${isa};\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${files.map((file) => `\t\t\t\t${file},\n`).join('')}\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};`
  const section = (label: string, entries: string[]) =>
    entries.length
      ? `\n/* Begin ${label} section */\n${entries.join('\n')}\n/* End ${label} section */\n`
      : ''
  const pbxproj = `// !$*UTF8*$!
{
\tarchiveVersion = 1;
\tclasses = {
\t};
\tobjectVersion = 77;
\tobjects = {
${section(
  'PBXBuildFile',
  products.map(
    ({ file, id: product, product: label }) =>
      `\t\t${file} /* ${label} */ = {isa = PBXBuildFile; productRef = ${product} /* ${label} */; };`,
  ),
)}${section('PBXFileReference', [
    `\t\t${ids.product} /* ${name}.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = ${quoted(`${name}.app`)}; sourceTree = BUILT_PRODUCTS_DIR; };`,
  ])}${section('PBXFileSystemSynchronizedRootGroup', [
    `\t\t${ids.sources} /* Sources */ = {\n\t\t\tisa = PBXFileSystemSynchronizedRootGroup;\n\t\t\tpath = Sources;\n\t\t\tsourceTree = "<group>";\n\t\t};`,
  ])}${section('PBXFrameworksBuildPhase', [
    phase(
      ids.link,
      'PBXFrameworksBuildPhase',
      products.map(({ file, product }) => `${file} /* ${product} */`),
    ),
  ])}${section('PBXGroup', [
    `\t\t${ids.main} = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t${ids.sources} /* Sources */,\n\t\t\t\t${ids.products} /* Products */,\n\t\t\t);\n\t\t\tsourceTree = "<group>";\n\t\t};`,
    `\t\t${ids.products} /* Products */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t${ids.product} /* ${name}.app */,\n\t\t\t);\n\t\t\tname = Products;\n\t\t\tsourceTree = "<group>";\n\t\t};`,
  ])}${section('PBXNativeTarget', [
    `\t\t${ids.target} /* ${name} */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${ids.targetList};\n\t\t\tbuildPhases = (\n\t\t\t\t${ids.compile} /* Sources */,\n\t\t\t\t${ids.link} /* Frameworks */,\n\t\t\t\t${ids.copy} /* Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tfileSystemSynchronizedGroups = (\n\t\t\t\t${ids.sources} /* Sources */,\n\t\t\t);\n\t\t\tname = ${quoted(name)};\n\t\t\tpackageProductDependencies = (\n${products.map(({ id: product, product: label }) => `\t\t\t\t${product} /* ${label} */,\n`).join('')}\t\t\t);\n\t\t\tproductName = ${quoted(name)};\n\t\t\tproductReference = ${ids.product} /* ${name}.app */;\n\t\t\tproductType = "com.apple.product-type.application";\n\t\t};`,
  ])}${section('PBXProject', [
    `\t\t${ids.project} /* Project object */ = {\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {\n\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 2600;\n\t\t\t\tLastUpgradeCheck = 2600;\n\t\t\t};\n\t\t\tbuildConfigurationList = ${ids.projectList};\n\t\t\tdevelopmentRegion = en;\n\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t);\n\t\t\tmainGroup = ${ids.main};\n\t\t\tminimizedProjectReferenceProxies = 1;\n\t\t\tpackageReferences = (\n${remote.map((found) => `\t\t\t\t${found.id},\n`).join('')}\t\t\t);\n\t\t\tpreferredProjectObjectVersion = 77;\n\t\t\tproductRefGroup = ${ids.products} /* Products */;\n\t\t\tprojectDirPath = "";\n\t\t\tprojectRoot = "";\n\t\t\ttargets = (\n\t\t\t\t${ids.target} /* ${name} */,\n\t\t\t);\n\t\t};`,
  ])}${section('PBXResourcesBuildPhase', [phase(ids.copy, 'PBXResourcesBuildPhase')])}${section(
    'PBXSourcesBuildPhase',
    [phase(ids.compile, 'PBXSourcesBuildPhase')],
  )}${section('XCBuildConfiguration', [
    configuration(ids.projectDebug, 'Debug', debug),
    configuration(ids.projectRelease, 'Release', release),
    configuration(ids.targetDebug, 'Debug', target),
    configuration(ids.targetRelease, 'Release', target),
  ])}${section('XCConfigurationList', [
    list(ids.projectList, ids.projectDebug, ids.projectRelease),
    list(ids.targetList, ids.targetDebug, ids.targetRelease),
  ])}${section(
    'XCRemoteSwiftPackageReference',
    remote.map(
      (found) =>
        `\t\t${found.id} = {\n\t\t\tisa = XCRemoteSwiftPackageReference;\n\t\t\trepositoryURL = ${JSON.stringify(found.url)};\n\t\t\trequirement = {\n\t\t\t\tkind = upToNextMajorVersion;\n\t\t\t\tminimumVersion = ${quoted(found.from)};\n\t\t\t};\n\t\t};`,
    ),
  )}${section(
    'XCSwiftPackageProductDependency',
    products.map(
      (found) =>
        `\t\t${found.id} /* ${found.product} */ = {\n\t\t\tisa = XCSwiftPackageProductDependency;\n\t\t\tpackage = ${found.package};\n\t\t\tproductName = ${quoted(found.product)};\n\t\t};`,
    ),
  )}\t};
\trootObject = ${ids.project} /* Project object */;
}
`
  const reference = `<BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${ids.target}"
               BuildableName = "${name}.app"
               BlueprintName = "${name}"
               ReferencedContainer = "container:${name}.xcodeproj">
            </BuildableReference>`
  const scheme = `<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "2600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            ${reference}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         ${reference.replace(/\n {3}/g, '\n')}
      </BuildableProductRunnable>
   </LaunchAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
`
  return [
    { path: `${name}.xcodeproj/project.pbxproj`, contents: pbxproj },
    { path: `${name}.xcodeproj/xcshareddata/xcschemes/${name}.xcscheme`, contents: scheme },
    { path: 'Info.plist', contents: info },
    { path: `${name}.entitlements`, contents: plistFile(entitlements(app)) },
    ...sources.map((file) => ({ ...file, path: `Sources/${file.path}` })),
  ].map((file) => ({ ...file, path: `${name}/${file.path}` }))
}
