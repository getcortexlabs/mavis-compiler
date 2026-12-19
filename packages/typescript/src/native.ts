import { relative, sep } from 'node:path'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { declaredSymbol, scriptSymbol } from './symbols.js'
import { refuse, type Context, type Typing } from './lower/context.js'
import type { Models } from './lower/models.js'
import { lowerType } from './lower/type.js'
import { AuthoredFile } from './origin.js'
import { recover } from './refusal.js'

export const NATIVE_MODULE = '@getcortexlabs/mavis-compiler/native'
const REQUEST_PERMISSION = 'requestPermission'

/**
 * The firebase-messaging that requestPushToken registers with on Android: the newest that asks for
 * no Google Play services newer than the emulators' images have, which 25.1 and later do.
 */
export const FIREBASE_MESSAGING = 'com.google.firebase:firebase-messaging:25.0.2'

/** The built-ins that give their result at once, and are not awaited. */
const SETTLED = new Set([
  ir.SHARE,
  ir.COPY_TO_CLIPBOARD,
  ir.HAPTIC,
  ir.SHOW_TOAST,
  ir.ANNOUNCE,
  ir.CANCEL_NOTIFICATION,
  ir.REPORT_ERROR,
  ir.WINDOW_WIDTH,
  ir.ROUTE_MATCHES,
  ir.ROUTE_PARAM,
  ir.ROUTE_PATH,
  ir.ROUTE_STACK,
  ir.ROUTE_QUERY,
  ir.routeReply('boolean'),
  ir.routeReply('double'),
  ir.routeReply('string'),
  ir.ROUTE_PRELOAD,
  ir.ROUTE_PRELOAD_DATA,
  ir.ROUTE_LINK,
  ir.ROUTE_FRAME,
  ir.ROUTE_METRIC,
  ir.ROUTE_RECORDS,
  ir.ROUTE_SNAPSHOT,
  ir.ROUTE_CLEAR,
  ir.ROUTE_CHECKPOINT,
  ir.ROUTE_NAVIGATE,
  ir.ROUTE_PRUNE,
])

/** What sells in an Android app: Google Play Billing. */
export const PLAY_BILLING = 'com.android.billingclient:billing:8.3.0'

/** What opens the page of a sign in on Android: a Custom Tab of the browser. */
export const CUSTOM_TABS = 'androidx.browser:browser:1.8.0'

/** What signs in with Google on Android: Credential Manager and its Google ID option. */
export const GOOGLE_SIGN_IN = [
  'androidx.credentials:credentials:1.5.0',
  'androidx.credentials:credentials-play-services-auth:1.5.0',
  'com.google.android.libraries.identity.googleid:googleid:1.1.1',
]

/** What schedules the notifications of scheduleNotification on Android, and keeps them past a restart. */
export const WORK_MANAGER = 'androidx.work:work-runtime-ktx:2.10.2'

/** What the compiler writes for every target, by name, as each is declared. */
const BUILT_INS: Readonly<Record<string, Pick<ir.NativeFunction, 'parameters' | 'result'>>> = {
  [REQUEST_PERMISSION]: {
    parameters: [{ name: 'permission', type: { kind: 'string' } }],
    result: { kind: 'boolean' },
  },
  [ir.PUSH_TOKEN]: { parameters: [], result: ir.optional({ kind: 'string' }) },
  [ir.PICK_PHOTO]: { parameters: [], result: ir.optional({ kind: 'string' }) },
  [ir.TAKE_PHOTO]: {
    parameters: [{ name: 'reason', type: { kind: 'string' } }],
    result: ir.optional({ kind: 'string' }),
  },
  [ir.WINDOW_WIDTH]: { parameters: [], result: { kind: 'double' } },
  [ir.ROUTE_MATCHES]: {
    parameters: [
      { name: 'route', type: { kind: 'string' } },
      { name: 'pattern', type: { kind: 'string' } },
    ],
    result: { kind: 'boolean' },
  },
  [ir.ROUTE_PATH]: {
    parameters: [{ name: 'route', type: { kind: 'string' } }],
    result: { kind: 'string' },
  },
  [ir.ROUTE_CHECKPOINT]: { parameters: [], result: undefined },
  [ir.ROUTE_SNAPSHOT]: { parameters: [], result: { kind: 'string' } },
  [ir.ROUTE_RECORDS]: {
    parameters: [{ name: 'kinds', type: { kind: 'boolean' } }],
    result: { kind: 'array', element: { kind: 'string' } },
  },
  [ir.ROUTE_CLEAR]: { parameters: [], result: undefined },
  [ir.ROUTE_METRIC]: {
    parameters: [{ name: 'metric', type: { kind: 'string' } }],
    result: { kind: 'double' },
  },
  ...Object.fromEntries(
    (['boolean', 'string', 'double'] as const).flatMap((kind) => {
      const frame: ir.Parameter = { name: 'frame', type: { kind: 'string' } }
      const stack: ir.Parameter = {
        name: 'stack',
        type: { kind: 'array', element: { kind: 'string' } },
      }
      return [
        [
          ir.routeWait(kind),
          {
            parameters: [
              frame,
              stack,
              { ...stack, name: 'previous' },
              { name: 'target', type: { kind: 'string' } },
            ],
            result: ir.optional({ kind }),
          },
        ],
        [
          ir.routeReply(kind),
          { parameters: [frame, stack, { name: 'value', type: { kind } }], result: undefined },
        ],
      ]
    }),
  ),
  [ir.ROUTE_PRELOAD]: {
    parameters: [
      { name: 'route', type: { kind: 'string' } },
      { name: 'patterns', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'capacity', type: { kind: 'double' } },
      { name: 'ttl', type: { kind: 'double' } },
      { name: 'concurrency', type: { kind: 'double' } },
    ],
    result: undefined,
  },
  [ir.ROUTE_PRELOAD_DATA]: {
    parameters: [
      ...['route', 'pattern', 'param', 'prefix'].map((name) => ({
        name,
        type: { kind: 'string' } as const,
      })),
      { name: 'keys', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'capacity', type: { kind: 'double' } },
      { name: 'ttl', type: { kind: 'double' } },
      { name: 'concurrency', type: { kind: 'double' } },
    ],
    result: undefined,
  },
  [ir.ROUTE_LINK]: {
    parameters: [
      { name: 'url', type: { kind: 'string' } },
      { name: 'scheme', type: { kind: 'string' } },
      { name: 'patterns', type: { kind: 'array', element: { kind: 'string' } } },
    ],
    result: { kind: 'string' },
  },
  [ir.ROUTE_FRAME]: {
    parameters: [
      { name: 'route', type: { kind: 'string' } },
      { name: 'frames', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'fallback', type: { kind: 'string' } },
    ],
    result: { kind: 'string' },
  },
  [ir.ROUTE_QUERY]: {
    parameters: ['route', 'name'].map((name) => ({ name, type: { kind: 'string' } })),
    result: ir.optional({ kind: 'string' }),
  },
  [ir.ROUTE_PRUNE]: {
    parameters: [
      { name: 'stack', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'patterns', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'restricted', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'initial', type: { kind: 'string' } },
    ],
    result: { kind: 'array', element: { kind: 'string' } },
  },
  [ir.ROUTE_NAVIGATE]: {
    parameters: [
      { name: 'stack', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'target', type: { kind: 'string' } },
      { name: 'action', type: { kind: 'string' } },
      { name: 'patterns', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'parents', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'clearHistory', type: { kind: 'boolean' } },
      { name: 'modals', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'restricted', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'allowed', type: { kind: 'boolean' } },
      { name: 'redirect', type: { kind: 'string' } },
      { name: 'query', type: { kind: 'string' } },
    ],
    result: { kind: 'array', element: { kind: 'string' } },
  },
  [ir.ROUTE_STACK]: {
    parameters: [
      { name: 'stack', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'target', type: { kind: 'string' } },
      { name: 'action', type: { kind: 'string' } },
      { name: 'patterns', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'parents', type: { kind: 'array', element: { kind: 'string' } } },
      { name: 'clearHistory', type: { kind: 'boolean' } },
    ],
    result: { kind: 'array', element: { kind: 'string' } },
  },
  [ir.ROUTE_PARAM]: {
    parameters: [
      { name: 'route', type: { kind: 'string' } },
      { name: 'pattern', type: { kind: 'string' } },
      { name: 'name', type: { kind: 'string' } },
    ],
    result: { kind: 'string' },
  },
  [ir.PRODUCT_PRICE]: {
    parameters: [{ name: 'productId', type: { kind: 'string' } }],
    result: ir.optional({ kind: 'string' }),
  },
  [ir.PURCHASE]: {
    parameters: [
      { name: 'productId', type: { kind: 'string' } },
      { name: 'consume', type: { kind: 'boolean' } },
    ],
    result: { kind: 'boolean' },
  },
  [ir.IS_PURCHASED]: {
    parameters: [{ name: 'productId', type: { kind: 'string' } }],
    result: { kind: 'boolean' },
  },
  [ir.RESTORE_PURCHASES]: { parameters: [], result: { kind: 'boolean' } },
  [ir.REPORT_ERROR]: {
    parameters: [{ name: 'message', type: { kind: 'string' } }],
    result: undefined,
  },
  [ir.AUTHENTICATE]: {
    parameters: [
      { name: 'url', type: { kind: 'string' } },
      { name: 'callbackScheme', type: { kind: 'string' } },
    ],
    result: ir.optional({ kind: 'string' }),
  },
  [ir.SIGN_IN_WITH_APPLE]: { parameters: [], result: ir.optional({ kind: 'string' }) },
  [ir.SIGN_IN_WITH_GOOGLE]: {
    parameters: [
      { name: 'iosClientId', type: { kind: 'string' } },
      { name: 'webClientId', type: { kind: 'string' } },
    ],
    result: ir.optional({ kind: 'string' }),
  },
  [ir.SCHEDULE_NOTIFICATION]: {
    parameters: [
      { name: 'id', type: { kind: 'string' } },
      { name: 'title', type: { kind: 'string' } },
      { name: 'body', type: { kind: 'string' } },
      { name: 'seconds', type: { kind: 'double' } },
      { name: 'link', type: { kind: 'string' } },
    ],
    result: { kind: 'boolean' },
  },
  [ir.CANCEL_NOTIFICATION]: {
    parameters: [{ name: 'id', type: { kind: 'string' } }],
    result: undefined,
  },
  [ir.OPEN_URL]: {
    parameters: [{ name: 'url', type: { kind: 'string' } }],
    result: { kind: 'boolean' },
  },
  [ir.SHARE]: { parameters: [{ name: 'text', type: { kind: 'string' } }], result: undefined },
  [ir.COPY_TO_CLIPBOARD]: {
    parameters: [{ name: 'text', type: { kind: 'string' } }],
    result: undefined,
  },
  [ir.READ_CLIPBOARD]: { parameters: [], result: ir.optional({ kind: 'string' }) },
  [ir.HAPTIC]: { parameters: [{ name: 'kind', type: { kind: 'string' } }], result: undefined },
  [ir.CONFIRM_WITH_BIOMETRICS]: {
    parameters: [{ name: 'reason', type: { kind: 'string' } }],
    result: { kind: 'boolean' },
  },
  [ir.CURRENT_LOCATION]: {
    parameters: [{ name: 'reason', type: { kind: 'string' } }],
    result: ir.optional({ kind: 'array', element: { kind: 'double' } }),
  },
  [ir.SHOW_TOAST]: {
    parameters: [{ name: 'message', type: { kind: 'string' } }],
    result: undefined,
  },
  [ir.ANNOUNCE]: {
    parameters: [{ name: 'message', type: { kind: 'string' } }],
    result: undefined,
  },
}

/** What a built-in that asks the person for something asks, with an example of its reason. */
const ASKING: Readonly<Record<string, { permission: ir.Permission; example: string }>> = {
  [ir.CONFIRM_WITH_BIOMETRICS]: {
    permission: 'biometrics',
    example: "confirmWithBiometrics('Shows your balance')",
  },
  [ir.CURRENT_LOCATION]: {
    permission: 'location',
    example: "currentLocation('Finds the stores near you')",
  },
}

const MAKERS: Readonly<Record<string, ir.Native['kind']>> = {
  nativeView: 'view',
  nativeFunction: 'function',
}

interface Declared {
  kind: ir.Native['kind']
  declaration: ts.VariableDeclaration & { name: ts.Identifier }
  call: ts.CallExpression
}

/** What a name is imported as from the native module, if it is imported from there. */
function importedName(node: ts.Node, checker: ts.TypeChecker): string | undefined {
  const specifier = scriptSymbol(node, checker)?.declarations?.[0]
  if (!specifier || !ts.isImportSpecifier(specifier)) return undefined
  const from = specifier.parent.parent.parent.moduleSpecifier
  if (!ts.isStringLiteral(from) || from.text !== NATIVE_MODULE) return undefined
  return (specifier.propertyName ?? specifier.name).text
}

function makerOf(callee: ts.Expression, checker: ts.TypeChecker): ir.Native['kind'] | undefined {
  const name = importedName(callee, checker)
  return name === undefined ? undefined : MAKERS[name]
}

/** Whether a member is written with the Slot type of the native module. */
function isSlot(member: ts.Symbol, checker: ts.TypeChecker): boolean {
  const written = member.valueDeclaration
  if (!written || !ts.isPropertySignature(written) || !written.type) return false
  const type = written.type
  return ts.isTypeReferenceNode(type) && importedName(type.typeName, checker) === 'Slot'
}

/** The declaration that a name stands for, where it is made with nativeView or nativeFunction. */
function declared(node: ts.Node, checker: ts.TypeChecker): Declared | undefined {
  const declaration = declaredSymbol(node, checker)?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined
  if (!ts.isIdentifier(declaration.name)) return undefined
  const call = declaration.initializer
  if (!call || !ts.isCallExpression(call)) return undefined
  const kind = makerOf(call.expression, checker)
  return kind && { kind, declaration: declaration as Declared['declaration'], call }
}

/**
 * The natives of an app, each read once from the file that declares it, whichever component
 * reaches it first. A refused declaration is said once, where it is written.
 */
export class Natives {
  readonly diagnostics: ir.Diagnostic[] = []
  private readonly read = new Map<ts.VariableDeclaration, ir.Native | undefined>()
  private readonly named = new Map<string, ir.Native>()
  private readonly needs = new Map<ts.SourceFile, ir.NativeRequirements[]>()
  private readonly asked: ir.NativeRequirements[] = []

  constructor(
    private readonly root: string,
    private readonly checker: ts.TypeChecker,
    private readonly models: Models,
  ) {}

  /** What a name stands for: a native, null for a native that is refused, or undefined. */
  of(node: ts.Node): ir.Native | null | undefined {
    const imported = importedName(node, this.checker)
    if (imported !== undefined && Object.hasOwn(BUILT_INS, imported))
      return this.builtIn(imported, node)
    const found = declared(node, this.checker)
    if (!found) return undefined
    if (!this.read.has(found.declaration)) {
      const native = recover(this.diagnostics, () => this.lower(found))
      this.read.set(found.declaration, native)
      if (native) this.named.set(native.name, native)
    }
    return this.read.get(found.declaration) ?? null
  }

  /** Every native read without a refusal, in the order they were reached. */
  get all(): ir.Native[] {
    return [...this.named.values()]
  }

  /** What the files of the natives that are reached need, and the permissions requested. */
  get requirements(): ir.NativeRequirements[] {
    return [...[...this.needs.values()].flat(), ...this.asked]
  }

  /**
   * A native that the compiler writes for every target. requestPushToken registers with Firebase
   * on Android, and shows notifications there from Android 13 once the person allows it.
   */
  private builtIn(name: string, node: ts.Node): ir.Native {
    return this.ensure(name, this.typing(node.getSourceFile()).span(node))
  }

  /** A built-in that the compiler calls on its own, as vue-router's matching of paths. */
  ensure(name: string, span: ir.Span): ir.Native {
    const known = this.named.get(name)
    if (known) return known
    const native: ir.NativeFunction = {
      kind: 'function',
      name,
      builtIn: true,
      ...(!SETTLED.has(name) && { async: true as const }),
      ...BUILT_INS[name]!,
      span,
    }
    this.named.set(name, native)
    if ([ir.PRODUCT_PRICE, ir.PURCHASE, ir.IS_PURCHASED, ir.RESTORE_PURCHASES].includes(name))
      this.asked.push({
        permissions: [],
        swiftPackages: [],
        dependencies: { android: [PLAY_BILLING], desktop: [] },
        repositories: [],
        androidPermissions: [],
        androidMetadata: [],
        span: native.span,
      })
    if (name === ir.SIGN_IN_WITH_GOOGLE)
      this.asked.push({
        permissions: [],
        swiftPackages: [],
        dependencies: { android: GOOGLE_SIGN_IN, desktop: [] },
        repositories: [],
        androidPermissions: [],
        androidMetadata: [],
        span: native.span,
      })
    if (name === ir.SCHEDULE_NOTIFICATION || name === ir.CANCEL_NOTIFICATION)
      this.asked.push({
        permissions: [],
        swiftPackages: [],
        dependencies: { android: [WORK_MANAGER], desktop: [] },
        repositories: [],
        androidPermissions: ['android.permission.POST_NOTIFICATIONS'],
        androidMetadata: [],
        span: native.span,
      })
    if (name === ir.PUSH_TOKEN)
      this.asked.push({
        permissions: [],
        swiftPackages: [],
        dependencies: { android: [FIREBASE_MESSAGING], desktop: [] },
        repositories: [],
        androidPermissions: ['android.permission.POST_NOTIFICATIONS'],
        androidMetadata: [],
        span: native.span,
      })
    return native
  }

  /** The scheme that a sign in comes back to, which Android opens the app on. */
  callback(call: ts.CallExpression, context: Pick<Context, 'span'>): void {
    const scheme = call.arguments[1]
    const given =
      scheme && (ts.isStringLiteral(scheme) || ts.isNoSubstitutionTemplateLiteral(scheme))
        ? scheme.text
        : ''
    if (!/^[a-z][a-z0-9+.-]*$/.test(given))
      throw refuse(
        context,
        scheme ?? call,
        'invalid-requirement',
        "Give authenticate the scheme of the link it comes back to, as a literal in lowercase: authenticate(url, 'myapp')",
      )
    this.asked.push({
      permissions: [],
      swiftPackages: [],
      dependencies: { android: [CUSTOM_TABS], desktop: [] },
      repositories: [],
      androidPermissions: [],
      androidMetadata: [],
      androidSchemes: [given],
      span: context.span(call),
    })
  }

  /** What a built-in asks the person for, with the reason it gives as a literal. */
  asking(call: ts.CallExpression, name: string, context: Pick<Context, 'span'>): void {
    const asked = ASKING[name]
    if (!asked) return
    const [reason, ...more] = call.arguments
    const why =
      reason && (ts.isStringLiteral(reason) || ts.isNoSubstitutionTemplateLiteral(reason))
        ? reason.text.trim()
        : ''
    if (!why || more.length)
      throw refuse(
        context,
        call,
        'invalid-requirement',
        `Give ${name} the reason iOS shows when it asks, as a literal: ${asked.example}`,
      )
    this.asked.push({
      permissions: [{ name: asked.permission, reason: why }],
      swiftPackages: [],
      dependencies: { android: [], desktop: [] },
      repositories: [],
      androidPermissions: [],
      androidMetadata: [],
      span: context.span(call),
    })
  }

  /** The camera that takePhoto asks iOS for, with the reason it gives as a literal. */
  camera(call: ts.CallExpression, context: Pick<Context, 'span'>): void {
    const [reason, ...more] = call.arguments
    const why =
      reason && (ts.isStringLiteral(reason) || ts.isNoSubstitutionTemplateLiteral(reason))
        ? reason.text.trim()
        : ''
    if (!why || more.length)
      throw refuse(
        context,
        call,
        'invalid-requirement',
        "Give takePhoto the reason iOS shows when it asks for the camera, as a literal: takePhoto('Takes the photo of your profile')",
      )
    this.asked.push({
      permissions: [{ name: 'camera', reason: why }],
      swiftPackages: [],
      dependencies: { android: [], desktop: [] },
      repositories: [],
      androidPermissions: [],
      androidMetadata: [],
      span: context.span(call),
    })
  }

  /** The permission a call to requestPermission asks for, with the reason that it gives. */
  permission(call: ts.CallExpression, context: Pick<Context, 'span'>): string {
    const [permission, reason, ...more] = call.arguments
    const literal = (node: ts.Expression | undefined) =>
      node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        ? node.text
        : undefined
    const name = literal(permission)
    const why = literal(reason)?.trim()
    if (!name || !(ir.PERMISSIONS as readonly string[]).includes(name) || !why || more.length) {
      throw refuse(
        context,
        call,
        'invalid-requirement',
        "Name the permission and give the reason in literals, as requestPermission('camera', 'Scans the barcode of a product')",
      )
    }
    this.asked.push({
      permissions: [{ name: name as ir.Permission, reason: why }],
      swiftPackages: [],
      dependencies: { android: [], desktop: [] },
      repositories: [],
      androidPermissions: [],
      androidMetadata: [],
      span: context.span(call),
    })
    return name
  }

  private typing(source: ts.SourceFile): Typing {
    const path = relative(this.root, source.fileName).split(sep).join('/')
    const file = new AuthoredFile(path, source.text)
    return {
      checker: this.checker,
      models: this.models,
      span: (node) => file.span(node.getStart(source), node.getEnd()),
    }
  }

  /** The requirements written in a file, read the first time one of its natives is reached. */
  private require(source: ts.SourceFile): void {
    if (this.needs.has(source)) return
    const found: ir.NativeRequirements[] = []
    this.needs.set(source, found)
    const typing = this.typing(source)
    for (const statement of source.statements) {
      if (!ts.isExpressionStatement(statement)) continue
      const call = statement.expression
      if (!ts.isCallExpression(call)) continue
      if (importedName(call.expression, this.checker) !== 'requirements') continue
      const read = recover(this.diagnostics, () => readRequirements(call, typing))
      if (read) found.push(read)
    }
  }

  private lower({ kind, declaration, call }: Declared): ir.Native {
    const source = declaration.getSourceFile()
    this.require(source)
    const typing = this.typing(source)
    const name = declaration.name.text
    const maker = kind === 'view' ? 'nativeView' : 'nativeFunction'
    const [written, ...more] = call.typeArguments ?? []
    if (!written || more.length || call.arguments.length) {
      const what = kind === 'view' ? 'the type of its props' : 'the type of the function'
      throw refuse(typing, call, 'invalid-native', `${maker} takes ${what}, and no arguments`)
    }
    const other = this.named.get(name)
    if (other) {
      throw refuse(
        typing,
        declaration.name,
        'duplicate-native',
        `${other.span.file} already declares a native named ${name}`,
      )
    }
    const span = typing.span(declaration.name)
    const type = this.checker.getTypeFromTypeNode(written)
    if (kind === 'function') return { kind, name, ...this.signature(type, written, typing), span }
    if (!/^[A-Z]/.test(name)) {
      throw refuse(
        typing,
        declaration.name,
        'unsupported-name',
        `${name} cannot name a native view: it has to start with a capital letter`,
      )
    }
    return { kind, name, ...this.members(type, written, typing), span }
  }

  /** Its props, and the callbacks among them, which are its events. */
  private members(
    type: ts.Type,
    written: ts.TypeNode,
    typing: Typing,
  ): Pick<ir.NativeView, 'props' | 'events' | 'slots'> {
    const props: ir.Prop[] = []
    const events: ir.Event[] = []
    const slots: ir.SlotDeclaration[] = []
    for (const member of this.checker.getPropertiesOfType(type)) {
      const node = member.valueDeclaration ?? written
      const span = typing.span(node)
      if (isSlot(member, this.checker)) {
        const name = member.name === 'children' ? ir.DEFAULT_SLOT : member.name
        slots.push({ name, fallback: false, span })
        continue
      }
      const held = this.checker.getNonNullableType(
        this.checker.getTypeOfSymbolAtLocation(member, node),
      )
      const [callback, ...overloads] = held.getCallSignatures()
      if (!callback) {
        const optional = member.flags & ts.SymbolFlags.Optional ? { optional: true as const } : {}
        props.push({ name: member.name, type: lowerType(held, node, typing), ...optional, span })
        continue
      }
      if (overloads.length || !/^on[A-Z]/.test(member.name)) {
        throw refuse(
          typing,
          node,
          'unsupported-native',
          `A callback of a native view is named on and its event, as in onChange, and has one signature`,
        )
      }
      const { parameters, result } = this.signature(held, node, typing)
      if (result) {
        throw refuse(typing, node, 'unsupported-native', `${member.name} gives nothing back`)
      }
      events.push({ name: member.name[2]!.toLowerCase() + member.name.slice(3), parameters, span })
    }
    return { props, events, ...(slots.length > 0 && { slots }) }
  }

  private signature(
    type: ts.Type,
    node: ts.Node,
    typing: Typing,
  ): Pick<ir.NativeFunction, 'parameters' | 'result' | 'async'> {
    const [signature, ...overloads] = type.getCallSignatures()
    if (!signature || overloads.length) {
      throw refuse(
        typing,
        node,
        'invalid-native',
        'A native function is declared with one signature',
      )
    }
    const parameters = signature.getParameters().map((parameter) => {
      const written = parameter.valueDeclaration
      if (
        !written ||
        !ts.isParameter(written) ||
        written.questionToken ||
        written.dotDotDotToken ||
        written.initializer ||
        !ts.isIdentifier(written.name)
      ) {
        throw refuse(
          typing,
          written ?? node,
          'unsupported-native',
          'A native function takes named, required parameters',
        )
      }
      const held = this.checker.getTypeOfSymbolAtLocation(parameter, written)
      return { name: parameter.name, type: lowerType(held, written, typing) }
    })
    const returned = signature.getReturnType()
    const isAsync = returned.getSymbol()?.name === 'Promise'
    const given = isAsync ? (this.checker.getAwaitedType(returned) ?? returned) : returned
    const later = isAsync ? { async: true as const } : {}
    if (given.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined))
      return { parameters, result: undefined, ...later }
    return { parameters, result: lowerType(given, node, typing), ...later }
  }
}

/** The native function that a call calls, if it calls one. */
export function nativeCalled(
  node: ts.CallExpression,
  context: Pick<Context, 'natives' | 'span'>,
  awaited = false,
): ir.NativeFunction | undefined {
  const native = context.natives?.of(node.expression)
  if (native === undefined) return undefined
  if (native === null) {
    throw refuse(
      context,
      node.expression,
      'refused-native',
      `${node.expression.getText()} cannot be called: its declaration is refused`,
    )
  }
  if (native.kind === 'view') {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${native.name} is a native view: show it among the views`,
    )
  }
  if (native.async && !awaited) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      `${native.name} finishes later: await it in an async function`,
    )
  }
  return native
}

/**
 * Whether a function is async, which it is to await natives, requests and async functions. One
 * that ends in `load().then(…)` waits there too.
 */
export function isAsyncFunction(node: ts.FunctionLikeDeclaration): boolean {
  const isMarked = ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
  return isMarked === true || endsInChain(node)
}

/** Whether a function ends in `.then(…)`, `.catch(…)` or `.finally(…)` on what finishes later. */
export function endsInChain(node: ts.FunctionLikeDeclaration): boolean {
  const { body } = node
  if (!body) return false
  if (!ts.isBlock(body)) return isPromiseChain(body)
  const last = body.statements.at(-1)
  return !!last && ts.isExpressionStatement(last) && isPromiseChain(last.expression)
}

const CHAINED = new Set(['then', 'catch', 'finally'])

/** `load().then(…)`, with a `.catch(…)` and a `.finally(…)` after it or not. */
export function isPromiseChain(node: ts.Expression): node is ts.CallExpression {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    CHAINED.has(node.expression.name.text) &&
    !ts.isIdentifier(node.expression.expression)
  )
}

/** The native function that an awaited call calls, where natives are awaited. */
export function nativeAwaited(
  node: ts.AwaitExpression,
  context: Pick<Context, 'natives' | 'span' | 'async'>,
): { call: ts.CallExpression; native: ir.NativeFunction; permission?: string } {
  let call: ts.Expression = node.expression
  while (ts.isParenthesizedExpression(call)) call = call.expression
  const native = ts.isCallExpression(call) ? nativeCalled(call, context, true) : undefined
  if (!native || !ts.isCallExpression(call) || !native.async) {
    throw refuse(
      context,
      node,
      'unsupported-expression',
      'Only fetchJson, async functions and natives that finish later are awaited, for now',
    )
  }
  if (!context.async) {
    throw refuse(context, node, 'unsupported-expression', 'await is written in an async function')
  }
  if (native.builtIn && native.name === REQUEST_PERMISSION)
    return { call, native, permission: context.natives!.permission(call, context) }
  if (native.builtIn && native.name === ir.TAKE_PHOTO) context.natives!.camera(call, context)
  if (native.builtIn) context.natives!.asking(call, native.name, context)
  if (native.builtIn && native.name === ir.AUTHENTICATE) context.natives!.callback(call, context)
  return { call, native }
}

const COORDINATE = /^[\w.-]+:[\w.-]+:[\w.+-]+$/
const VERSION = /^\d+\.\d+\.\d+$/

/** What a call to requirements asks for, which is written with literals only. */
function readRequirements(call: ts.CallExpression, typing: Typing): ir.NativeRequirements {
  const invalid = (node: ts.Node, message: string) =>
    refuse(typing, node, 'invalid-requirement', message)
  const [given, ...more] = call.arguments
  if (!given || more.length) throw invalid(call, 'requirements takes one object')
  const object = (node: ts.Node, what: string): Map<string, ts.Expression> => {
    if (!ts.isObjectLiteralExpression(node)) throw invalid(node, `${what} is written as an object`)
    const members = new Map<string, ts.Expression>()
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name))
        throw invalid(property, `${what} is written with plain properties`)
      members.set(property.name.text, property.initializer)
    }
    return members
  }
  const known = (members: Map<string, ts.Expression>, names: string[], what: string) => {
    for (const [name, value] of members) {
      if (!names.includes(name)) {
        throw invalid(value.parent, `${what} has no ${name}: it has ${names.join(', ')}`)
      }
    }
  }
  const text = (node: ts.Node, what: string, shape?: RegExp, example?: string): string => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node))
      throw invalid(node, `${what} is written as a string`)
    if (node.text.trim() === '') throw invalid(node, `${what} is empty`)
    if (shape && !shape.test(node.text)) throw invalid(node, `${what} is written as ${example}`)
    return node.text
  }
  const texts = (node: ts.Node | undefined, what: string, shape?: RegExp, example?: string) => {
    if (node === undefined) return []
    if (!ts.isArrayLiteralExpression(node)) throw invalid(node, `${what} is written as an array`)
    return node.elements.map((element) => text(element, what, shape, example))
  }
  const top = object(given, 'requirements')
  known(top, ['permissions', 'swift', 'kotlin', 'android', 'desktop'], 'requirements')
  const part = (name: string, members: string[]) => {
    const node = top.get(name)
    if (!node) return new Map<string, ts.Expression>()
    const read = object(node, name)
    known(read, members, name)
    return read
  }
  const permissions = part('permissions', [...ir.PERMISSIONS])
  const swift = part('swift', ['packages'])
  const kotlin = part('kotlin', ['dependencies', 'repositories'])
  const android = part('android', ['dependencies', 'permissions', 'metadata'])
  const desktop = part('desktop', ['dependencies'])
  const packages = swift.get('packages')
  if (packages && !ts.isArrayLiteralExpression(packages))
    throw invalid(packages, 'packages is written as an array')
  const coordinate = 'group:artifact:version'
  const shared = texts(kotlin.get('dependencies'), 'A dependency', COORDINATE, coordinate)
  const metadata = android.get('metadata')
  return {
    permissions: [...permissions].map(([name, reason]) => ({
      name: name as ir.Permission,
      reason: text(reason, `The reason for ${name}`),
    })),
    swiftPackages: (packages?.elements ?? []).map((element) => {
      const each = object(element, 'A package')
      known(each, ['url', 'from', 'products'], 'A package')
      const url = each.get('url')
      const from = each.get('from')
      const products = each.get('products')
      if (!url || !from || !products)
        throw invalid(element, 'A package has a url, from and products')
      const named = texts(products, 'A product')
      if (!named.length) throw invalid(products, 'A package gives at least one product')
      return {
        url: text(url, 'Its url'),
        from: text(from, 'Its version', VERSION, '1.2.3'),
        products: named,
      }
    }),
    dependencies: {
      android: [
        ...shared,
        ...texts(android.get('dependencies'), 'A dependency', COORDINATE, coordinate),
      ],
      desktop: [
        ...shared,
        ...texts(desktop.get('dependencies'), 'A dependency', COORDINATE, coordinate),
      ],
    },
    repositories: texts(
      kotlin.get('repositories'),
      'A repository',
      /^https:\/\/[^\s"$\\]+$/,
      'an https:// url',
    ),
    androidPermissions: texts(
      android.get('permissions'),
      'An Android permission',
      /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)+$/,
      'android.permission.VIBRATE',
    ),
    androidMetadata: metadata
      ? [...object(metadata, 'metadata')].map(([name, value]) => ({
          name,
          value: text(value, `The value of ${name}`),
        }))
      : [],
    span: typing.span(call),
  }
}
