import type { StandardAction, SymbolName } from '@rafaelaugusto/mavis-compiler-ir'

export type Size = string | number

type Side = '' | 'Top' | 'Right' | 'Bottom' | 'Left'

export interface Style extends Partial<Record<`${'margin' | 'padding'}${Side}`, Size>> {
  maxWidth?: string
  width?: Size
  height?: Size
  horizontalAlignment?: string
  verticalAlignment?: string
  backgroundColor?: string
  background?: string
  scaleX?: Size
  scaleY?: Size
  fontFamily?: string
  borderRadius?: Size
  opacity?: Size
  color?: string
  tintColor?: string
  fontSize?: Size
  fontWeight?: Size
  textAlignment?: string
  textWrap?: boolean | string
  /** `none` keeps the text at its size when the person asks the system for larger text. */
  textSizeAdjust?: 'auto' | 'none'
}

/** Where a child of a grid stands. A component shown in a grid takes it too. */
export interface Cell {
  row?: Size
  col?: Size
  rowSpan?: Size
  colSpan?: Size
}

export type Layout = Style & Cell

/** What VoiceOver and TalkBack read of an element, past what it says of itself. */
export interface Accessible {
  /** Read in place of what the element shows. */
  accessibilityLabel?: string
  /** Read after a pause, to say what happens when it is used. */
  accessibilityHint?: string
  accessibilityRole?: 'header' | 'button' | 'link' | 'image'
  /** While it holds, the element and all it holds are not read. */
  accessibilityHidden?: boolean
}

/** An element that takes up room of its own, and is read by VoiceOver and TalkBack. */
type Drawn = Layout & Accessible

/** What it holds is read as one element, with one stop, as a row of a list is. */
type Grouped = { accessible?: boolean }

/** The names a control gives the value it shows, which it reports with `onChange`. */
export type Bound = 'value' | 'checked' | 'open' | 'path'

type Control<Name extends Bound, Value> = { [K in Name]: Value } & {
  onChange: (value: Value) => void
}
type Free<Name extends Bound> = { [K in Name | 'onChange']?: never }

type Axis = { axis?: 'vertical' | 'horizontal' }
type Tracks = { rows?: string; columns?: string }
type Spacing = { spacing?: Size }
type Caption = { text?: string | number | boolean }
type Click = { onClick?: () => void; disabled?: boolean }
type Focus = { focused?: boolean; onFocus?: () => void; onBlur?: () => void }

export type NavigationAttributes<Route extends string | number | object> = Layout &
  (Free<'path'> | Control<'path', Route[]>)

type Write = { trigger: number } & (
  { method: 'POST' | 'PATCH'; body: unknown } | { method: 'DELETE'; body?: never }
)

export type RequestAttributes<T> = {
  url: string
  onStart?: () => void
  onSuccess?: () => void
  onError?: (message: string) => void
  onFieldError?: (field: string, message: string) => void
} & (
  | ({ method?: 'GET'; query?: string; trigger?: number; refreshable?: boolean } & Control<
      'value',
      T
    >)
  | (Write & (Control<'value', T> | Free<'value'>))
)

export type SocketAttributes = {
  url: string
  headers?: Record<string, string>
  onOpen?: () => void
  onMessage?: (text: string) => void
  onClose?: () => void
  onError?: (message: string) => void
} & ({ send: string; trigger: number } | { send?: never; trigger?: never })

/**
 * The attributes of every Mavis Compiler element, in the names all frontends share. Each frontend adds
 * what its language has: React its children and class name, Vue `v-model` for a control's value.
 */
export interface Elements {
  Tabs: Layout & (Control<'value', string> | Free<'value'>)
  Tab: Layout & { id: string; title: string; icon?: SymbolName }
  Navigation: NavigationAttributes<string | number | object>
  Screen: Layout & { toolbarHidden?: boolean; backButtonHidden?: boolean }
  Toolbar: Layout & { title?: string; largeTitle?: boolean }
  Action: Layout &
    Caption &
    Click & { action?: StandardAction; icon?: SymbolName; placement?: 'start' | 'end' }
  Search: Control<'value', string> & { placeholder?: string }
  Alert: Control<'open', boolean> & {
    title: string
    message?: string
    confirmText?: string
    cancelText?: string
    onConfirm?: () => void
  }
  Sheet: Control<'open', boolean>
  Request: RequestAttributes<unknown>
  Socket: SocketAttributes
  Column: Drawn & Grouped & Spacing
  Row: Drawn & Grouped & Spacing
  Stack: Drawn & Grouped & Axis & Spacing
  Box: Drawn & Grouped
  Grid: Drawn & Grouped & Tracks
  Scroll: Drawn & Axis
  List: Drawn & {
    initialAnchor?: 'start' | 'end'
    followEnd?: boolean
    scrollTo?: string | number
    scrollAlign?: 'start' | 'center' | 'end'
    scrollTrigger?: number
    reorder?: boolean
    onEndReached?: () => void
  }
  ListItem: {
    actions?: string[]
    onAction?: (name: string) => void
    onDelete?: () => void
  }
  Glass: Drawn &
    Tracks & {
      radius?: Size
      variant?: 'regular' | 'clear'
      interactive?: boolean
      fallback?: 'blur'
      tint?: string
    }
  GlassGroup: Drawn & Tracks & Spacing
  Text: Drawn & Caption & { accessibilityLiveRegion?: boolean }
  Pressable: Drawn & Click
  Button: Drawn & Caption & Click
  Input: Drawn &
    Control<'value', string> &
    Focus & {
      placeholder?: string
      secure?: boolean
      keyboard?: 'text' | 'email' | 'number' | 'decimal'
      submitLabel?: 'done' | 'go' | 'next' | 'search' | 'send'
      onSubmit?: () => void
      error?: string
    }
  TextArea: Drawn &
    Control<'value', string> &
    Focus & { placeholder?: string; minLines?: number; maxLines?: number }
  DatePicker: Drawn & Control<'value', string> & { label: string }
  TimePicker: Drawn & Control<'value', string> & { label: string }
  Slider: Drawn & Control<'value', number> & { min?: number; max?: number; step?: number }
  Menu: Drawn & { label: string; actions: string[]; onAction: (name: string) => void }
  WebView: Drawn & { src: string }
  Video: Drawn & { src: string }
  Map: Drawn & { latitude: number; longitude: number; zoom?: number; title?: string }
  Picker: Drawn & Control<'value', string> & { label: string; options: string[] }
  Toggle: Drawn & Control<'checked', boolean>
  Image: Drawn & {
    src: string
    assets?: string[]
    /** What VoiceOver and TalkBack read. Written empty, as on the web, the image is decorative. */
    alt?: string
    /** Shows nothing that has to be read, so VoiceOver and TalkBack skip it. */
    decorative?: boolean
    fit?: 'contain' | 'cover'
  }
  Icon: Drawn & { name: SymbolName }
  Progress: Drawn & { label?: string }
  Form: Drawn
  Section: Drawn & { title: string }
  Transition: { name?: 'fade' | 'slide' | 'scale' }
}
