import { readFileSync } from 'node:fs'
import {
  NAMED_COLORS,
  withFreeNames,
  holdsObjects,
  visitViews,
  byPosition,
  destinationComponents,
  serializationPlan,
  writtenModelFields,
  type Backend,
  type Diagnostic,
  type OutputFile,
  mergeRequirements,
  asksForNotifications,
  notifies,
  usesDevice,
  signsIn,
  reportsErrors,
  sells,
  measuresWindow,
  routes,
  asksForPhotos,
  flatTexts,
  Writer,
  type Translations,
} from '@getcortexlabs/mavis-compiler-ir'
import { escaped, USED_TYPES } from './swift.js'
import { nativeFiles } from './emit/native.js'
import { storageSource } from './emit/storage.js'
import { packaged } from './emit/app.js'
import { isXcodeProject } from './emit/xcode.js'
import { permissionsSource } from './emit/permissions.js'
import { pushSource } from './emit/push.js'
import { component } from './emit/component.js'
import { sharedModel } from './emit/model.js'
import { store } from './emit/store.js'
import { isCached } from './emit/computed.js'
import type { Whole } from './site.js'

export const swiftui: Backend = {
  name: 'swiftui',
  emit(authored, given = {}) {
    const [module, options] = withFreeNames(authored, given, USED_TYPES)
    const { platform = 'mobile', app, assets, natives, translations } = options
    const storage = serializationPlan(module)
    const diagnostics: Diagnostic[] = [...storage.diagnostics]
    if (storage.enabled) {
      for (const node of [
        ...module.components,
        ...module.models,
        ...module.components.flatMap((c) => c.models),
      ]) {
        if (node.name === 'MavisStorage')
          diagnostics.push({
            code: 'reserved-name',
            message: 'MavisStorage is the generated persistence helper',
            span: node.span,
          })
      }
    }
    const whole: Whole = {
      components: new Map(module.components.map((node) => [node.name, node])),
      models: new Map(module.models.map((node) => [node.name, node])),
      natives: new Map((module.natives ?? []).map((node) => [node.name, node])),
      requirements: mergeRequirements(module.requirements ?? [], diagnostics, 'swift'),
      diagnostics,
      platform,
      storedModels: storage.models,
      writtenFields: app ? writtenModelFields(module) : undefined,
      assets,
      previews: app !== undefined,
    }
    const pushed = destinationComponents(module)
    const sources: OutputFile[] = [
      ...module.models.map((node) => ({
        path: `Models/${node.name}.swift`,
        contents: sharedModel(node, whole),
      })),
      ...(module.stores ?? []).map((node) => ({
        path: `Stores/${node.name}.swift`,
        contents: store(node, whole),
      })),
      ...module.components.map((node) => ({
        path: `Views/${node.name}.swift`,
        contents: component(node, whole, pushed.has(node.name)),
      })),
      ...nativeFiles(module.natives ?? [], natives, diagnostics),
    ]
    const native = new Set<string>()
    if (
      module.components.some(
        (c) =>
          c.computed.some((computed) => isCached(computed, c)) ||
          c.state.some((state) => state.storageKey && holdsObjects(state.type)),
      )
    )
      native.add('MvComputed')
    if (storage.models.size) native.add('MvJSONField')
    if (storage.json) native.add('MvJSON')
    if (storage.jsonRecords) native.add('MvJSONRecord')
    if (sources.some((source) => /\bMvMap\b/.test(source.contents))) native.add('MvMap')
    if (sources.some((source) => /\bMvDate\b/.test(source.contents))) native.add('MvDate')
    if (sources.some((source) => /\bMvTimers\b/.test(source.contents))) {
      native.add('MvTimers')
      native.add('MvLog')
    }
    if (sources.some((source) => /\bMvMotion\b|\.mvPose \{/.test(source.contents))) {
      native.add('MvMotion')
      native.add('MvLog')
    }
    if (sources.some((source) => /\bMvLog\b/.test(source.contents))) native.add('MvLog')
    for (const control of [
      'MvTimePicker',
      'MvWebView',
      'MvVideo',
      'MvMapView',
      'MvFont',
      'MvHug',
      'MvSpreadStack',
      'MvIndexedTabs',
      'MvRouteHost',
      'MvRoutePreparation',
    ])
      if (sources.some((source) => new RegExp(`\\b${control}\\(`).test(source.contents)))
        native.add(control)
    if (native.has('MvRouteHost') || sources.some((s) => s.contents.includes('MvZoomSource(')))
      native.add('MvZoom')
    if (sources.some((source) => /\bmvDoubles\(/.test(source.contents))) native.add('MvSlider')
    if (sources.some((source) => /\bColor\(light: /.test(source.contents))) native.add('MvColor')
    if (asksForPhotos(module.natives)) native.add('MvPhotos')
    if (asksForNotifications(module.natives)) native.add('MvNotifications')
    if (usesDevice(module.natives)) native.add('MvDevice')
    if (signsIn(module.natives).size) native.add('MvSignIn')
    if (reportsErrors(module.natives)) native.add('MvSentry')
    if (sells(module.natives)) native.add('MvPurchases')
    if (measuresWindow(module.natives)) native.add('MvWindow')
    if (routes(module.natives)) native.add('MvRouter')
    if (module.stores?.some((s) => s.routeHistory)) native.add('MvHistoryButton')
    if (module.stores?.some((s) => s.routeResults)) native.add('MvRouteResults')
    if (module.stores?.some((s) => s.routeRestore)) native.add('MvSavedStacks')
    if (module.stores?.some((s) => s.routeDiagnostics)) native.add('MvRouteDiagnostics')
    if (platform === 'mobile' && module.components.some((c) => c.background))
      native.add('MvBackground')
    if (sources.some((source) => /\bMvSocket\(/.test(source.contents))) native.add('MvSocket')
    if (sources.some((source) => /\bMvI18n\b/.test(source.contents))) {
      native.add('MvI18n')
      sources.push({
        path: 'Support/MvTranslations.swift',
        contents: translationTable(translations),
      })
    }
    if (storage.http) native.add('MvRequest')
    for (const c of module.components)
      visitViews([c.view], {
        view(node) {
          if (
            ('access' in node && node.access?.navigationFocus) ||
            node.kind === 'pressable' ||
            ('style' in node && node.style.maxWidth !== undefined) ||
            (node.kind === 'input' && (node.focused || node.focus || node.blur))
          )
            native.add('MvInteraction')
          if (node.kind === 'list' && (node.initialAnchor || node.followEnd || node.scrollTo))
            native.add('MvAnchoredList')
          if (node.kind === 'stack' && node.weights) native.add('MvWeightedStack')
          if ('style' in node && node.style.fontFamily) native.add('MvBundledFont')
          if (node.kind === 'picture') native.add('MvPicture')
          if (node.kind === 'vector') native.add('MvVector')
          if (node.kind === 'stack' && (node.under || node.over)) native.add('MvPinned')
          if (node.kind === 'deck') native.add('MvDeck')
          if (node.kind === 'cover') native.add('MvCover')
          if (node.kind === 'scroll' && node.pageScroll) native.add('MvPageScroll')
          if (node.kind === 'input' && node.maxLength) native.add('MvLimitedText')
          if (node.kind === 'datePicker' && !node.time) native.add('MvCivilDatePicker')
          if (node.kind === 'input' && node.multiline && !node.minLines && !node.maxLines)
            native.add('MvTextArea')
        },
      })
    for (const helper of native) {
      const names =
        helper === 'MvInteraction'
          ? [helper, 'MvPressStyle', 'MvFieldFocus', 'MvMaxWidth']
          : helper === 'MvRequest'
            ? [helper, 'MvFetch']
            : helper === 'MvComputed'
              ? [helper, 'MvSame']
              : helper === 'MvPicture'
                ? [helper, 'MvPictureCache', 'MvDecodedPicture']
                : helper === 'MvPinned'
                  ? [helper, 'MvInset']
                  : helper === 'MvCover'
                    ? [helper, 'MvArrival']
                    : helper === 'MvMotion'
                      ? [
                          helper,
                          'MvMotions',
                          'MvStilled',
                          'MvCurve',
                          'MvEasing',
                          'MvFrames',
                          'MvPose',
                          'MvPosed',
                        ]
                      : helper === 'MvVector'
                        ? [
                            helper,
                            'MvPen',
                            'MvPaint',
                            'MvInk',
                            'MvStop',
                            'MvVectorFit',
                            'MvColorText',
                            'MvPathData',
                          ]
                        : [helper]
      for (const c of [
        ...module.components,
        ...module.models,
        ...module.components.flatMap((c) => c.models),
      ]) {
        if (names.includes(c.name))
          diagnostics.push({
            code: 'reserved-name',
            message: `${c.name} is a generated native view`,
            span: c.span,
          })
      }
      const contents = readFileSync(
        new URL(`../templates/${helper}.swift`, import.meta.url),
        'utf8',
      )
      sources.push({
        path: `Support/${helper}.swift`,
        contents: contents
          .replace(
            '/* asset bundle */',
            app && assets?.size && platform === 'desktop' && !isXcodeProject(app, platform)
              ? 'Bundle.module'
              : 'Bundle.main',
          )
          .replace(
            '/* named colors */',
            Object.entries(NAMED_COLORS)
              .map(([name, hexadecimal]) => `"${name}": "${hexadecimal}"`)
              .join(', '),
          ),
      })
    }
    for (const asset of new Set(assets?.values())) {
      const path = 'Resources/' + asset.path
      if (!sources.some((f) => f.path === path)) sources.push({ ...asset, path })
    }
    if (module.natives?.some((native) => native.kind === 'function' && native.builtIn))
      sources.push({
        path: 'Support/MavisPermissions.swift',
        contents: permissionsSource(whole.requirements?.permissions ?? []),
      })
    if (notifies(module.natives))
      sources.push({ path: 'Support/MavisPush.swift', contents: pushSource() })
    if (storage.enabled)
      sources.push({
        path: 'Support/MavisStorage.swift',
        contents: storageSource(app?.identifier),
      })
    const root = app && whole.components.get(app.root)
    if (app && !root) throw new Error(`${app.root} is not a component of the module`)
    const languages = native.has('MvI18n') ? [...(translations?.languages.keys() ?? [])] : []
    const files = root
      ? packaged(app, root, sources, languages.length > 1 ? { ...whole, languages } : whole)
      : sources
    return { files: diagnostics.length > 0 ? [] : files, diagnostics: diagnostics.sort(byPosition) }
  },
}

/** The texts of every language, which `MvI18n` chooses from. */
function translationTable(translations: Translations | undefined): string {
  const out = new Writer()
  out.line('extension MvI18n {')
  out.indent(() => {
    out.line(`static let fallback = "${escaped(translations?.fallback ?? 'en')}"`)
    if (!translations?.languages.size)
      return out.line('static let languages: [String: [String: String]] = [:]')
    out.line('static let languages: [String: [String: String]] = [')
    out.indent(() => {
      for (const [language, texts] of translations.languages) {
        const flat = flatTexts(texts)
        if (!flat.length) {
          out.line(`"${escaped(language)}": [:],`)
          continue
        }
        out.line(`"${escaped(language)}": [`)
        out.indent(() => {
          for (const [key, text] of flat) out.line(`"${escaped(key)}": "${escaped(text)}",`)
        })
        out.line('],')
      }
    })
    out.line(']')
  })
  out.line('}')
  return out.toString()
}
