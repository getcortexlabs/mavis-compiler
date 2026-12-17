import type { Expression, StateReference } from './expression.js'
import type { NativeRequirements } from './requirements.js'
import type { Span } from './span.js'
import type { Statement } from './statement.js'
import type { Type } from './type.js'
import type { Handler, View } from './view.js'

export const IR_VERSION = 31

export interface Module {
  version: typeof IR_VERSION
  /** The kinds of object that every component knows, which is what lets one hand one to another. */
  models: Model[]
  /** Each under a name of its own, which is how one names another that it shows. */
  components: Component[]
  /** What the components show or call that each target implements by hand. */
  natives?: Native[]
  /** The states that every component shares, each store made once for the whole app. */
  stores?: Store[]
  /** What the files that declare natives need from the project of an app. */
  requirements?: NativeRequirements[]
}

/** What a module is made of, whatever version of the representation says it. */
export type Parts = Omit<Module, 'version'>

/** A destination request that can wait for one login result at a time. */
export interface RouteIntent {
  busy: StateReference
  session: StateReference
  identity: Expression
  received: StateReference
  selected: StateReference
  maxAge: number
  prefix: string
  login: string
  primary: { frame: string; reason: string }
  other: { frame: string; reason: string }
  invalid: string
  unavailable: string
  ignored: string
  alert: { title: string; ok: string; fallback: string }
}

/** Independent bounds for navigation events and the optional checkpoint recording. */
export interface RouteLimits {
  maxEvents: number
  maxRecords: number
  maxBytes: number
}

/**
 * The refs and computed values of a `.ts` file, or the state of a React context, which every
 * component that reads them shares.
 */
export interface Store {
  routeIntent?: RouteIntent & { parents: string[] }
  routeHistory?: {
    patterns: string[]
    frames: { name: string; path: string; tab?: string }[]
    selection?: StateReference
  }
  /** Transient scalar inputs, scoped by the native frame and presentation depth. */
  routeInputs?: { source: StateReference; pattern: string; initial: Expression }[]
  routeResults?: { name: string; path: string }[]
  routeHooks?: {
    frames: { name: string; path: string }[]
    writes: { target: StateReference; from: boolean; full: boolean }[]
  }
  routeRestore?: {
    target: StateReference
    maxAge: number
    frames: { name: string; path: string; initial: string }[]
    patterns: string[]
    restricted: string[]
    modals: string[]
    allowed?: Expression
  }
  routeDiagnostics?: RouteLimits & {
    patterns: string[]
    frames: { name: string; path: string; tab?: string }[]
    selection?: StateReference
  }
  name: string
  state: State[]
  computed: Computed[]
  /** Synchronous helpers called by shared initializers or getters. */
  functions?: FunctionDeclaration[]
  span: Span
}

export interface RouteCatalog {
  file: string
  name: string
  data: string
  items: string
  field: string
  param: string
  prefix?: string
}
export interface RouteLinks {
  scheme: string
  frames: string[]
  fallback?: string
}
export interface PreloadBudget {
  concurrency: number
  maxEntries: number
  ttl: number
}

export interface Component {
  leaveGuard?: {
    dirty: string
    except: string
    title: string
    message: string
    ok: string
    cancel: string
  }
  routeScheme?: string
  pageEvents?: { enter?: string; leave?: string }
  name: string
  props: Prop[]
  events: Event[]
  /** The slots that its view shows, in the order they are first written. */
  slots?: SlotDeclaration[]
  /** The kinds of object that only this component knows. None is named like one of the module. */
  models: Model[]
  state: State[]
  computed: Computed[]
  functions: FunctionDeclaration[]
  watchers: Watcher[]
  effects: Effect[]
  /** Values captured by callbacks when the component renders. */
  captures?: { name: string; value: Expression }[]
  /** What it does with a link that opens the app, given the whole URL: in the root alone. */
  links?: Handler
  /**
   * What the app does when the system wakes it in the background, every `minutes` at the
   * earliest: the function of the component called `BACKGROUND`, which reads and changes stores.
   */
  background?: { minutes: number }
  view: View
  span: Span
}

/**
 * A value that whoever shows the component gives it. The component only reads it, unless it is
 * bound: then whoever shows it gives a place, and assigning the prop assigns that place.
 */
export interface Prop {
  /** A companion argument for an array whose reference identity is observed. */
  identityOf?: string
  name: string
  type: Type
  /** A constant that the prop holds when whoever shows the component gives none. */
  default?: Expression
  /** Whether it may be left out: a native view has its own default for it. */
  optional?: true
  /**
   * Whether the component assigns it. It is never read after it is assigned in one run of
   * statements, so a target may show the new value at once or once the place has it.
   */
  bound?: true
  /** Given by vue-router, from the param of the path that `useRoute().params` reads. */
  fromRoute?: true
  routeEntry?: true
  routeInput?: { source: StateReference; pattern: string }
  routeField?: 'path' | 'fullPath'
  routeQuery?: string
  span: Span
}

/** Views that whoever shows a component may give it, for each `slot` of that name in its view. */
export interface SlotDeclaration {
  name: string
  /** Whether a `slot` of that name has views of its own for when it is given nothing. */
  fallback: boolean
  /** The values that a scoped slot hands to what it is given, in the order it first hands them. */
  parameters?: Parameter[]
  span: Span
}

/** What a component tells whoever shows it, with the values that it hands over. */
export interface Event {
  name: string
  parameters: Parameter[]
  span: Span
}

/**
 * A kind of object. An object is shared by whatever holds it: a change made through one holder
 * is seen through all of them.
 */
export interface Model {
  name: string
  fields: Field[]
  span: Span
}

export interface Field {
  name: string
  type: Type
}

export interface State {
  pageState?: {
    key: string
    field: string
    limit: number
    choices?: string[]
    indexCount?: number
    restoreModel?: string
  }
  /** Stable app-scoped key used to restore and persist this state. */
  storageKey?: string
  /** A module-level watch that writes the new ref value to ApplicationSettings. */
  setting?: { target: StateReference; json: boolean }
  /** Kept in the Keychain, or sealed with a key of the Android Keystore, rather than in a plain file. */
  secure?: true
  name: string
  type: Type
  initial: Expression
  span: Span
}

/** A value derived from state, read like state and never assigned. */
export interface Computed {
  /** Reuse the calculated value while these comparison keys stay equal. */
  dependencies?: Expression[]
  name: string
  type: Type
  value: Expression
  span: Span
}

export interface FunctionDeclaration {
  name: string
  /**
   * Whether it finishes later. Called without `await`, it runs on its own and whoever called it
   * goes on at once; awaited, it gives back its result, or fails.
   */
  async?: true
  /** A synchronous shared action that propagates an error to its caller. */
  throws?: true
  parameters: Parameter[]
  /** The type of what it gives back, when it gives anything. */
  result: Type | undefined
  body: Statement[]
  span: Span
}

export interface Parameter {
  name: string
  type: Type
}

/**
 * A view or a function that each target implements by hand, in the files beside the one that
 * declares it. What crosses to it is typed by that declaration.
 */
export type Native = NativeView | NativeFunction

export interface NativeView {
  kind: 'view'
  name: string
  props: Prop[]
  /** Each a callback of the view, in the order the declaration writes it among the props. */
  events: Event[]
  /** The views it is given to show where it chooses, `children` being the default slot. */
  slots?: SlotDeclaration[]
  span: Span
}

export interface NativeFunction {
  kind: 'function'
  name: string
  /** Whether the compiler writes it for every target, as requestPermission, and not the app. */
  builtIn?: true
  /** Whether it finishes later, so that it is awaited in an async function. */
  async?: true
  parameters: Parameter[]
  result: Type | undefined
  span: Span
}

/** The built-in that asks for a token of push notifications, which the compiler writes. */
export const PUSH_TOKEN = 'requestPushToken'
export const PICK_PHOTO = 'pickPhoto'
export const TAKE_PHOTO = 'takePhoto'

/** Whether a module chooses or takes photos, which each target writes the pickers of. */
export function asksForPhotos(natives: readonly Native[] | undefined): boolean {
  return (natives ?? []).some(
    (native) =>
      native.kind === 'function' &&
      native.builtIn &&
      (native.name === PICK_PHOTO || native.name === TAKE_PHOTO),
  )
}

/** Whether a module asks for a token of push notifications. */
export const ROUTE_MATCHES = 'routeMatches'
export const ROUTE_PARAM = 'routeParam'
export const ROUTE_PATH = 'routePath'
export const ROUTE_CHECKPOINT = 'routeCheckpoint'
export const ROUTE_METRIC = 'routeMetric'
export const ROUTE_SNAPSHOT = 'routeSnapshot'
export const ROUTE_RECORDS = 'routeRecords'
export const ROUTE_CLEAR = 'routeClearPreloads'
export type RouteResult = 'boolean' | 'double' | 'string'
export const routeWait = (kind: RouteResult) => 'routeWait' + kind[0]!.toUpperCase() + kind.slice(1)
export const routeReply = (kind: RouteResult) =>
  'routeReply' + kind[0]!.toUpperCase() + kind.slice(1)
export const ROUTE_PRELOAD = 'routePreload'
export const ROUTE_PRELOAD_DATA = 'routePreloadData'
export const ROUTE_LINK = 'routeLink'
export const ROUTE_FRAME = 'routeFrame'
export const ROUTE_QUERY = 'routeQuery'
export const ROUTE_PRUNE = 'routePrune'
export const ROUTE_NAVIGATE = 'routeNavigate'
export const ROUTE_STACK = 'routeStack'
/** The store of the path of vue-router, which its `<RouterView>` shows the screens of. */
export const ROUTER_STORE = 'RouterStore'

/** Whether a module shows the routes of vue-router, which each target matches paths against. */
export const routes = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && native.name === ROUTE_MATCHES,
  ) ?? false

export const WINDOW_WIDTH = 'windowWidth'

/** Whether a module reads the width of the window, which the root of the app then measures. */
export const measuresWindow = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && native.name === WINDOW_WIDTH,
  ) ?? false

export const PRODUCT_PRICE = 'productPrice'
export const PURCHASE = 'purchase'
export const IS_PURCHASED = 'isPurchased'
export const RESTORE_PURCHASES = 'restorePurchases'

/** Whether a module sells in the app, which each target writes the store of. */
export const sells = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) =>
      native.kind === 'function' &&
      native.builtIn &&
      [PRODUCT_PRICE, PURCHASE, IS_PURCHASED, RESTORE_PURCHASES].includes(native.name),
  ) ?? false

/** The built-in that sends an error to the Sentry project of the app. */
export const REPORT_ERROR = 'reportError'

export const reportsErrors = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && native.name === REPORT_ERROR,
  ) ?? false

export const AUTHENTICATE = 'authenticate'
export const SIGN_IN_WITH_APPLE = 'signInWithApple'
export const SIGN_IN_WITH_GOOGLE = 'signInWithGoogle'

/** The built-ins that sign in, which each target writes the sessions of. */
export const signsIn = (natives: readonly Native[] | undefined): Set<string> =>
  new Set(
    (natives ?? []).flatMap((native) =>
      native.kind === 'function' &&
      native.builtIn &&
      [AUTHENTICATE, SIGN_IN_WITH_APPLE, SIGN_IN_WITH_GOOGLE].includes(native.name)
        ? [native.name]
        : [],
    ),
  )

export const SCHEDULE_NOTIFICATION = 'scheduleNotification'
export const CANCEL_NOTIFICATION = 'cancelNotification'

/** Whether a module schedules notifications on the device, which each target writes the scheduler of. */
export const asksForNotifications = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) =>
      native.kind === 'function' &&
      native.builtIn &&
      (native.name === SCHEDULE_NOTIFICATION || native.name === CANCEL_NOTIFICATION),
  ) ?? false

export const OPEN_URL = 'openUrl'
export const SHARE = 'share'
export const COPY_TO_CLIPBOARD = 'copyToClipboard'
export const READ_CLIPBOARD = 'readClipboard'
export const HAPTIC = 'haptic'
export const CONFIRM_WITH_BIOMETRICS = 'confirmWithBiometrics'
export const CURRENT_LOCATION = 'currentLocation'
export const SHOW_TOAST = 'showToast'
export const ANNOUNCE = 'announce'

/**
 * The built-ins that reach the device: its links, clipboard, haptics, biometrics, place, toasts,
 * and what VoiceOver and TalkBack are told to read out.
 */
export const DEVICE = [
  OPEN_URL,
  SHARE,
  COPY_TO_CLIPBOARD,
  READ_CLIPBOARD,
  HAPTIC,
  CONFIRM_WITH_BIOMETRICS,
  CURRENT_LOCATION,
  SHOW_TOAST,
  ANNOUNCE,
]

/** Whether a module calls a built-in that reaches the device, which each target writes. */
export const usesDevice = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && DEVICE.includes(native.name),
  ) ?? false

/** Whether a module shows toasts, which the window of the app shows over everything. */
export const showsToasts = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && native.name === SHOW_TOAST,
  ) ?? false

/** The async function of the root component that the app runs in the background. */
export const BACKGROUND = '__mvBackground'

/** The start of the names of what `onMounted` runs, a function of the component each. */
export const MOUNTED = '__mvMounted'

/** Whether a module shows notifications, pushed or scheduled, whose links open in the app. */
export const notifies = (natives: readonly Native[] | undefined): boolean =>
  asksForPush(natives) || asksForNotifications(natives)

export const asksForPush = (natives: readonly Native[] | undefined): boolean =>
  natives?.some(
    (native) => native.kind === 'function' && native.builtIn && native.name === PUSH_TOKEN,
  ) ?? false

/** The natives of each file that declares some, which one file of a target implements. */
export function nativesByFile(natives: readonly Native[]): Map<string, Native[]> {
  const files = new Map<string, Native[]>()
  for (const native of natives) {
    if (native.kind === 'function' && native.builtIn) continue
    const declared = files.get(native.span.file)
    if (declared) declared.push(native)
    else files.set(native.span.file, [native])
  }
  return files
}

/**
 * Runs `body` after any of its sources changes, once however many of them changed in one update.
 * A source that is an array changes when what it holds does.
 */
export interface Watcher {
  /** Compare dependencies by object identity and the SameValue rule for numbers. */
  sameValue?: true
  sources: Watched[]
  /** Whether `body` also runs once at the start, when no source has a previous value. */
  immediate: boolean
  body: Statement[]
  span: Span
}

export interface Watched {
  source: Expression
  /** The local that holds the source's value after the change. */
  value: string | undefined
  /** The local that holds the source's value before the change. */
  previous: string | undefined
}

/** Runs `body` once at the start and again after anything that it read changes. */
export interface Effect {
  body: Statement[]
  span: Span
}
