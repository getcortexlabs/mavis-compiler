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
  borderRadius?: Size
  opacity?: Size
  color?: string
  tintColor?: string
  fontSize?: Size
  fontWeight?: Size
  textAlignment?: string
  textWrap?: boolean | string
}

/** Where a child of a grid stands. A component shown in a grid takes it too. */
export interface Cell {
  row?: Size
  col?: Size
  rowSpan?: Size
  colSpan?: Size
}

export type Layout = Style & Cell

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
  Column: Layout & Spacing
  Row: Layout & Spacing
  Stack: Layout & Axis & Spacing
  Box: Layout
  Grid: Layout & Tracks
  Scroll: Layout & Axis
  List: Layout & {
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
  Glass: Layout &
    Tracks & {
      radius?: Size
      variant?: 'regular' | 'clear'
      interactive?: boolean
      fallback?: 'blur'
      tint?: string
    }
  GlassGroup: Layout & Tracks & Spacing
  Text: Layout & Caption
  Pressable: Layout & Click & { accessibilityLabel: string }
  Button: Layout & Caption & Click
  Input: Layout &
    Control<'value', string> &
    Focus & {
      placeholder?: string
      secure?: boolean
      keyboard?: 'text' | 'email' | 'number' | 'decimal'
      submitLabel?: 'done' | 'go' | 'next' | 'search' | 'send'
      onSubmit?: () => void
      error?: string
    }
  TextArea: Layout &
    Control<'value', string> &
    Focus & { placeholder?: string; minLines?: number; maxLines?: number }
  DatePicker: Layout & Control<'value', string> & { label: string }
  TimePicker: Layout & Control<'value', string> & { label: string }
  Slider: Layout & Control<'value', number> & { min?: number; max?: number; step?: number }
  Menu: Layout & { label: string; actions: string[]; onAction: (name: string) => void }
  WebView: Layout & { src: string }
  Video: Layout & { src: string }
  Map: Layout & { latitude: number; longitude: number; zoom?: number; title?: string }
  Picker: Layout & Control<'value', string> & { label: string; options: string[] }
  Toggle: Layout & Control<'checked', boolean>
  Image: Layout & { src: string; assets?: string[]; alt?: string; fit?: 'contain' | 'cover' }
  Icon: Layout & { name: SymbolName }
  Progress: Layout & { label?: string }
  Form: Layout
  Section: Layout & { title: string }
  Transition: { name?: 'fade' | 'slide' | 'scale' }
}
