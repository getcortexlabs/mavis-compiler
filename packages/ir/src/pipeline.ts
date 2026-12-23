import type { Translations } from './translations.js'
import type { Diagnostic } from './diagnostic.js'
import type { FontFamily } from './style.js'
import type { Picture } from './view.js'
import type { Module } from './module.js'

export interface FrontendInput {
  /** Spans name files relative to this directory. */
  root: string
  files: string[]
  /** The custom properties that every stylesheet of the app reads, from its theme. */
  theme?: ThemeVariables
  /**
   * What the app is compiled for, for a source that is told so as it is bundled, as an app of
   * React Native is: what it reads of the platform is settled then, and so is what it shows on
   * that platform alone.
   */
  platform?: 'ios' | 'android'
}

/**
 * The custom properties of `:root`, as `--accent: #2563a8`, and those that
 * `@media (prefers-color-scheme: dark)` gives another value.
 */
export interface ThemeVariables {
  light: ReadonlyMap<string, string>
  dark: ReadonlyMap<string, string>
}

export interface FrontendResult {
  module: Module
  diagnostics: Diagnostic[]
}

export interface Frontend {
  name: string
  lower(input: FrontendInput): FrontendResult
}

export interface OutputFile {
  path: string
  contents: string
  /** Binary assets are carried as base64; text is UTF-8 by default. */
  encoding?: 'base64'
  executable?: boolean
}

export interface BackendResult {
  files: OutputFile[]
  diagnostics: Diagnostic[]
}

/** What makes an app of a module. */
export interface App {
  /** What it is called, in letters and digits. */
  name: string
  /** The component it opens on, which is given nothing. */
  root: string
  /** What tells it from every other app on a device, as in `com.example.expenses`. */
  identifier: string
  /** What the stores show as its version, as in `1.2.0`. */
  version?: string
  /** What tells one upload of a version from the next, a number that grows with each. */
  build?: number
  /** A square PNG with no transparency, 1024 pixels wide, as the App Store asks. */
  icon?: AppImage
  /** What shows while the app starts: an image on a color, as in `#0B1F33`. */
  splash?: { image?: AppImage; background?: string }
  /** What Apple signs the app with: the team, and the entitlements of an Xcode project. */
  apple?: {
    team?: string
    entitlements?: Readonly<Record<string, PlistValue>>
    /** The StoreKit configuration that flows on a simulator buy the products of, from the root. */
    storekit?: string
  }
  /** The links that open it: URLs of its own scheme, and https URLs of domains it owns. */
  links?: { scheme?: string; domains?: string[] }
  /** Push notifications, when the app asks for a token: Android registers with this Firebase project. */
  push?: { firebase?: FirebaseProject }
  /** Where crashes and reported errors are sent: the DSN of a Sentry project, and its environment. */
  sentry?: { dsn: string; environment?: string }
  /** The key of the Google Maps SDK that a Map shows on Android with. */
  maps?: { androidKey: string }
}

/** What google-services.json says of a Firebase project, and of each Android app in it. */
export interface FirebaseProject {
  projectId: string
  projectNumber: string
  storageBucket?: string
  apps: { packageName: string; appId: string; apiKey: string }[]
}

/** A PNG of the app, as base64. */
export interface AppImage {
  contents: string
  width: number
  height: number
}

/** A value of a property list, as entitlements are written. */
export type PlistValue = string | number | boolean | PlistValue[] | { [key: string]: PlistValue }

/** Where what is written runs: in the hand or on a desk. A backend says what each is for it. */
export type Platform = 'mobile' | 'desktop'

/** Packaged image bytes resolved relative to the component declaring each asset. */
export type ImageAssets = ReadonlyMap<Picture | { path: string }, OutputFile>

export type BundledAssets = ReadonlyMap<Picture | { path: string } | FontFamily, OutputFile>

/** The file that implements the natives of one declaration for a target, as it was written. */
export interface NativeSource {
  /** Relative to the root, as diagnostics name it. */
  path: string
  contents: string
}

/** What implements the natives that a file declares, by the extension of each implementation. */
export interface NativeSources {
  swift?: NativeSource
  kotlin?: NativeSource
  android?: NativeSource
  desktop?: NativeSource
}

export interface EmitOptions {
  assets?: BundledAssets
  /** By the file that declares the natives, relative to the root. */
  natives?: ReadonlyMap<string, NativeSources>
  /** Mobile, when it is not said. */
  platform?: Platform
  /** With an app, the files are a project of the target, which opens on the app's component. */
  app?: App
  /** The texts that `t(…)` reads, by language. */
  translations?: Translations
}

export interface Backend {
  name: string
  emit(module: Module, options?: EmitOptions): BackendResult
}
