type Callbacks<Props> = {
  [
    Name in keyof Props as Name extends `on${infer Event}` ? Uncapitalize<Event> : never
  ]-?: NonNullable<Props[Name]> extends (...values: infer Values) => void ? Values : never
}

/**
 * A view that each target implements by hand: a SwiftUI view in a .swift file and a composable in
 * a .kt file, beside the file that declares it. A prop named on and an event, as in onChange, is
 * a callback that the view calls.
 */
export interface NativeView<Props extends object> {
  (props: Props): null
  readonly props: Props
  readonly events: Callbacks<Props>
}

/**
 * Views that a native view is given to show where it chooses: `children` is what is written
 * between its tags, and any other name is a named slot.
 */
export type Slot = unknown

const elsewhere = (): never => {
  throw new Error('A native runs in the generated native application')
}

/** Declares a native view, by the type of its props: `export const MapView = nativeView<{ ... }>()`. */
export function nativeView<Props extends object>(): NativeView<Props> {
  return elsewhere as unknown as NativeView<Props>
}

/** Declares a native function, by its type: `export const vibrate = nativeFunction<() => void>()`. */
export function nativeFunction<Signature extends (...values: never[]) => unknown>(): Signature {
  return elsewhere as unknown as Signature
}

/** What a native may ask the person for, each with the reason that is shown when it asks. */
export type Permission =
  | 'camera'
  | 'microphone'
  | 'location'
  | 'photos'
  | 'contacts'
  | 'calendar'
  | 'bluetooth'
  | 'motion'
  | 'biometrics'
  | 'speech'

/** What the natives of a file need from the project an app is generated into. */
export interface Requirements {
  permissions?: Partial<Record<Permission, string>>
  /** Swift packages, each taken from a version up to the next major one. */
  swift?: { packages?: { url: string; from: string; products: string[] }[] }
  /** Gradle coordinates, as group:artifact:version, for Android and for the desktop. */
  kotlin?: {
    dependencies?: string[]
    /** Maven repositories to take them from, besides Google's and Maven Central. */
    repositories?: string[]
  }
  android?: {
    dependencies?: string[]
    /** Android permissions beyond the shared ones, as android.permission.VIBRATE. */
    permissions?: string[]
    /** Values the Android manifest gives the app, as an API key that an SDK reads. */
    metadata?: Record<string, string>
  }
  desktop?: { dependencies?: string[] }
}

/**
 * Asks the person for a permission, once, and gives whether it is granted. The reason is the one
 * iOS and macOS show, written into the app as `requirements` would write it.
 */
export function requestPermission(permission: Permission, reason: string): Promise<boolean> {
  void permission
  void reason
  return Promise.resolve(false)
}

/**
 * Asks the person to allow notifications, and gives the token that a server sends push
 * notifications to: on iOS the device token of APNs, as 64 hexadecimal digits, and on Android the
 * registration token of Firebase Cloud Messaging. It gives null when the person does not allow
 * them, when the device cannot be registered, and on a desktop. A notification that is opened
 * with a link in its data, as `"link": "shop://item/42"`, opens it through `onLink`.
 */
export function requestPushToken(): Promise<string | null> {
  return Promise.resolve(null)
}

/**
 * Lets the person choose a photo from their library, and gives the \`file:\` URL of a copy of it in
 * the app's cache, which an Image shows and fetchJson uploads, or null when they choose none.
 */
export function pickPhoto(): Promise<string | null> {
  return Promise.resolve(null)
}

/**
 * Lets the person take a photo with the camera, and gives the \`file:\` URL of it in the app's
 * cache, or null when they take none or there is no camera, as on a simulator and a computer.
 * The reason is the one iOS shows when it asks for the camera.
 */
export function takePhoto(reason: string): Promise<string | null> {
  void reason
  return Promise.resolve(null)
}

/**
 * The width of the window the app shows, in points on iOS and macOS and in dp on Android. A view
 * that reads it shows again as it changes, as when an iPad turns or shares its screen.
 */
export function windowWidth(): number {
  return 390
}

/**
 * The price of a product of the App Store or Google Play, as the person's store writes it, as in
 * `R$ 9,90`, or null when the store has no such product for the app.
 */
export function productPrice(productId: string): Promise<string | null> {
  void productId
  return Promise.resolve(null)
}

/**
 * Buys a product of the store: the store shows what it costs and asks the person, and this
 * resolves whether it was bought. A product that is bought again and again, as coins, is consumed.
 */
export function purchase(productId: string, consume?: boolean): Promise<boolean> {
  void [productId, consume]
  return Promise.resolve(false)
}

/** Whether the person owns a product, or a subscription of it is active, on this store account. */
export function isPurchased(productId: string): Promise<boolean> {
  void productId
  return Promise.resolve(false)
}

/** Brings back what the person bought on another device: it resolves whether the store answered. */
export function restorePurchases(): Promise<boolean> {
  return Promise.resolve(false)
}

/**
 * Sends an error to the Sentry project that `mavis.json` names, with what the app did before it.
 * Crashes are sent without it, the next time the app opens.
 */
export function reportError(message: string): void {
  void message
}

/**
 * Opens `url` in a browser session of the app, as the page of an OAuth provider, and gives the
 * link that the page sends back to `callbackScheme`, with its code or token, or null when the
 * person closes it. The scheme is written as a literal, which Android opens the app on.
 */
export function authenticate(url: string, callbackScheme: string): Promise<string | null> {
  void [url, callbackScheme]
  return Promise.resolve(null)
}

/**
 * Signs in with Apple on iOS and macOS, and gives the identity token, a JWT that a server checks
 * with Apple, or null. Android and the desktop with Compose give null.
 */
export function signInWithApple(): Promise<string | null> {
  return Promise.resolve(null)
}

/**
 * Signs in with Google, and gives the ID token, a JWT that a server checks with Google, or null.
 * iOS and macOS sign in with the iOS client, and Android with Credential Manager for the web
 * client, which the token is for there.
 */
export function signInWithGoogle(iosClientId: string, webClientId: string): Promise<string | null> {
  void [iosClientId, webClientId]
  return Promise.resolve(null)
}

/**
 * Shows a notification on the device `seconds` from now, even when the app is closed, after asking
 * the person to allow notifications. One scheduled with the same id is replaced. Opening it opens
 * the app, and `link`, when given, as `onLink` is given links. Resolves whether it was scheduled.
 */
export function scheduleNotification(
  id: string,
  title: string,
  body: string,
  seconds: number,
  link?: string,
): Promise<boolean> {
  void [id, title, body, seconds, link]
  return Promise.resolve(false)
}

/** Takes back the notification scheduled with this id, if it has not shown yet. */
export function cancelNotification(id: string): void {
  void id
}

/** Opens a link in the app that handles it, as the browser does a web address. Resolves whether it opened. */
export function openUrl(url: string): Promise<boolean> {
  void url
  return Promise.resolve(false)
}

/** Offers a text to the apps and people the platform shares with. A computer puts it on the clipboard. */
export function share(text: string): void {
  void text
}

/** Puts a text on the clipboard. */
export function copyToClipboard(text: string): void {
  void text
}

/** The text on the clipboard, when there is one. */
export function readClipboard(): Promise<string | null> {
  return Promise.resolve(null)
}

/** A tap that is felt. A computer has nothing to feel it with. */
export function haptic(
  kind: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' | 'selection',
): void {
  void kind
}

/**
 * Asks the person to show it is them, with Face ID, Touch ID, a fingerprint, or the lock of the
 * screen. `reason` is what iOS shows, written as a literal. Resolves whether they did.
 */
export function confirmWithBiometrics(reason: string): Promise<boolean> {
  void reason
  return Promise.resolve(false)
}

/**
 * Where the device is, once the person allows it: `[latitude, longitude]`, or null. `reason` is
 * what iOS shows when it asks, written as a literal.
 */
export function currentLocation(reason: string): Promise<number[] | null> {
  void reason
  return Promise.resolve(null)
}

/** Shows a short message over the app, which goes away by itself. */
export function showToast(message: string): void {
  void message
}

/**
 * Has VoiceOver or TalkBack read a message out, when one of them is on: what an action did, as
 * "Saved" or "3 results", which nothing on the screen says.
 */
export function announce(message: string): void {
  void message
}

/** Declares what the natives of this file need: `requirements({ permissions: { camera: '…' } })`. */
export function requirements(needed: Requirements): void {
  void needed
}
