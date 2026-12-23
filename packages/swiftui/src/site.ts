import type {
  Axis,
  BundledAssets,
  Field,
  Component,
  Diagnostic,
  Model,
  Native,
  NativeRequirements,
  Platform,
  Span,
} from '@getcortexlabs/mavis-compiler-ir'
import type { Helper } from './emit/support.js'

/** What holds a view: a stack, by its axis, or layers. */
export type Holder = Axis | 'layers'

/** Where emitted code comes from, for what the backend refuses there, and the names in reach. */
export interface Site {
  span: Span
  diagnostics: Diagnostic[]
  /** The components of the module, each of which is a view that another can show. */
  components: ReadonlyMap<string, Component>
  /** The models of the module, each of which is a class of its own next to the views. */
  models: ReadonlyMap<string, Model>
  /** What the module shows or calls that is written in Swift by hand. */
  natives?: ReadonlyMap<string, Native>
  /** What the natives need from the package: its dependencies, and what iOS asks for. */
  requirements?: Omit<NativeRequirements, 'span'>
  assets?: BundledAssets
  writtenFields?: ReadonlySet<Field>
  storedModels?: ReadonlySet<Model>
  /** Where the views are to run: an iPhone and an iPad, or a Mac. */
  platform: Platform
  locals: ReadonlySet<string>
  /** The functions that give a result, which Swift wants used or dropped in so many words. */
  results: ReadonlySet<string>
  /**
   * The async functions that are awaited, or give a result, which are written as Swift async
   * functions. The others start a task of their own when they are called.
   */
  awaitable?: ReadonlySet<string>
  /** Whether a `{` is to follow, which a closure written after its call would be taken for. */
  beforeBrace: boolean
  /** What the file being written turned out to use that Swift does not have. */
  needs: Set<Helper>
  /** What holds the view being written, for what it already does with its children. */
  within: Holder | undefined
  /** The component whose file is being written, which a `slot` is a slot of. */
  component?: string
  /** The states of that component that a motion moves, each kept where it can be moved. */
  moved?: ReadonlySet<string>
  /** Whether each view comes with a preview for Xcode's canvas, as the views of an app do. */
  previews?: boolean
  /** The languages the app is translated to, which the settings of the app offer. */
  languages?: string[]
}

/** What every file of a module is written against. */
export type Whole = Pick<
  Site,
  | 'components'
  | 'models'
  | 'natives'
  | 'requirements'
  | 'diagnostics'
  | 'platform'
  | 'storedModels'
  | 'writtenFields'
  | 'assets'
  | 'previews'
  | 'languages'
>

/** Where a file starts, with nothing bound yet. */
export function start(whole: Whole, span: Span, results: string[] = []): Site {
  return {
    ...whole,
    span,
    locals: new Set(),
    results: new Set(results),
    beforeBrace: false,
    needs: new Set(),
    within: undefined,
  }
}

export function before(site: Site, beforeBrace: boolean): Site {
  return site.beforeBrace === beforeBrace ? site : { ...site, beforeBrace }
}

export function at(site: Site, span: Span): Site {
  return { ...site, span }
}

export function binding(site: Site, names: (string | undefined)[]): Site {
  const bound = names.filter((name) => name !== undefined)
  return { ...site, locals: new Set([...site.locals, ...bound]) }
}

export function refuse(site: Site, code: string, message: string): void {
  site.diagnostics.push({ code, message, span: site.span })
}
