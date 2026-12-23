import type { Expression, Place } from './expression.js'
import type { Span } from './span.js'
import type { Statement } from './statement.js'
import type { Background, Color, Edges, Placement, Style } from './style.js'

export type View =
  Boxed | Screen | Navigation | Tabs | Deck | Cover | Instance | Slot | When | Each | ListItem

/**
 * A view that takes up room of its own, with a `style` that says how, and what VoiceOver and
 * TalkBack read of it.
 */
export type Boxed = { access?: Access } & (
  | Form
  | Section
  | Progress
  | Stack
  | Layers
  | Scroll
  | NativeList
  | Picker
  | DatePicker
  | Picture
  | Text
  | Image
  | Button
  | Pressable
  | TextInput
  | Toggle
  | Slider
  | Menu
  | WebPage
  | Video
  | MapView
  | Vector
)

/** What VoiceOver and TalkBack read of a view, past what the view says of itself. */
export interface Access {
  /** The identifier for UI tests, separate from the spoken label. */
  identifier?: string
  /** Read in place of what the view shows. */
  label?: Expression
  /** Read after a pause, to say what happens when it is used. */
  hint?: Expression
  role?: AccessRole
  /** A boolean: while it holds, the view and all it holds are not read at all. */
  navigationFocus?: true
  selected?: Expression
  hidden?: Expression
  /** What it holds is read as one element, with one stop. */
  combined?: true
  /** What it shows is read out each time it changes. */
  live?: true
}

export type AccessRole = 'header' | 'button' | 'link' | 'image'

export interface Form {
  kind: 'form'
  children: View[]
  style: Style
  span: Span
}

export interface Section {
  kind: 'section'
  title: Expression
  children: View[]
  style: Style
  span: Span
}

export interface Progress {
  kind: 'progress'
  label: Expression
  style: Style
  span: Span
}

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  url: Expression
  query?: Expression
  headers?: Expression
  trigger?: Expression
  body?: Expression
  response?: ControlValue
  refreshable: boolean
  handlers: Handler[]
  span: Span
}

/**
 * A WebSocket that a screen keeps open while it shows, and opens again after it closes. It sends
 * `send` each time `trigger` changes, and its handlers are `open`, `message` with the text that
 * came, `close`, and `error` with what went wrong.
 */
export interface Socket {
  url: Expression
  headers?: Expression
  send?: Expression
  trigger?: Expression
  handlers: Handler[]
  span: Span
}

export type Axis = 'vertical' | 'horizontal'

/**
 * Its children one after another from the start of its axis. Across the axis, each has the whole
 * of the stack for room. One that fills along the axis takes what the others leave, in equal
 * shares when several do.
 */
export interface Stack {
  kind: 'stack'
  /** Unequal flexible tracks by child, zero for fixed or intrinsic tracks. */
  weights?: number[]
  axis: Axis
  /** In points. */
  spacing: number
  /** Where its children stand along its axis when it is longer than they are. At its start when absent. */
  distribution?: Distribution
  /**
   * Where its children stand across it, given only when it is as large as they are, and no larger
   * than the room there is. Each may say where it stands itself.
   */
  align?: Placement
  children: View[]
  /**
   * Views laid over the box of the stack, out of the flow of its children and with no part in its
   * size: `under` behind its children, over its background, and `over` in front of them. Each
   * stands as the `pin` of its style says, and a later one is drawn over an earlier.
   */
  under?: View[]
  over?: View[]
  /** What it holds and what is laid over it is cut at its edges. */
  clips?: true
  style: Style
  span: Span
}

/** In the middle, at the end, or with the room left over between them, around them or evenly. */
export type Distribution = 'center' | 'end' | 'between' | 'around' | 'evenly'

/** Whether the room left over goes between the children, and not all before or after them. */
export function isSpread({ distribution }: Stack): boolean {
  return distribution !== undefined && distribution !== 'center' && distribution !== 'end'
}

/** Its children one over another, the first at the back. Each has the whole of it for room. */
export interface Layers {
  kind: 'layers'
  children: View[]
  style: Style
  span: Span
}

/**
 * What it holds, which is as large as it needs along the axis and is moved under the view when
 * that is more than the view has. Across the axis it has the view's extent for room.
 */
export interface Scroll {
  kind: 'scroll'
  indicators?: boolean
  pageScroll?: string
  /** Offset in points where the foreground changes from light to dark. */
  statusBoundary?: Expression
  axis: Axis
  content: View
  style: Style
  span: Span
}

/**
 * Views of which one is shown at a time, each with all the room of the deck. The others stay as
 * they were left while they are not shown: they are not drawn, not touched and not read.
 */
export interface Deck {
  kind: 'deck'
  /** The `id` of the one that is shown, as text. */
  shown: Expression
  items: { id: string; content: View }[]
  span: Span
}

/**
 * What is shown over the whole screen while it is open, over the bars of the app too, as a modal
 * of React Native is. It takes no room where it is written, and what it holds is laid as a
 * column that has the screen. Nothing closes it but the app.
 */
export interface Cover {
  kind: 'cover'
  open: Expression
  /** Whether what is under it shows where it draws nothing. It is drawn on white otherwise. */
  clear: boolean
  /** How it comes and goes: at once, up from the bottom of the screen, or by fading. */
  arrives: 'none' | 'slide' | 'fade'
  /** What runs when the system asks to close it, as Back does on Android. */
  dismiss: Statement[]
  children: View[]
  span: Span
}

/** One keyed repetition, rendered by a native lazy list. */
export interface NativeList {
  kind: 'list'
  rows: Each
  /** Rows with nothing drawn around them, as far apart as `spacing`, inside `padding`. */
  plain?: { spacing: number; padding?: Edges }
  initialAnchor?: 'start' | 'end'
  followEnd?: true
  scrollTo?: Expression
  scrollAlign?: Placement
  scrollTrigger?: Expression
  /**
   * The array the rows come from, when holding a row and dragging it moves it there: the row goes
   * out of where it was and in where it is dropped.
   */
  reorder?: Place
  /** What runs when the last row comes into view, as to load the rows that come after it. */
  endReached?: Statement[]
  style: Style
  span: Span
}

/**
 * The row of a List, which is swiped away to delete it and held for a menu of what can be done
 * with it. What runs reads the element of its row.
 */
export interface ListItem {
  kind: 'listItem'
  content: View
  delete?: Statement[]
  actions?: RowActions
  span: Span
}

/** The names of what holding a row offers, and what runs with the one chosen in `parameter`. */
export interface RowActions {
  names: Expression
  parameter: string
  body: Statement[]
}

export interface Picker {
  kind: 'picker'
  selection: ControlValue
  options: Expression
  label: Expression
  style: Style
  span: Span
}

export interface DatePicker {
  kind: 'datePicker'
  /** A day as `2026-12-31`, or with `time` a time of day as `09:30`. */
  value: ControlValue
  label: Expression
  time?: true
  style: Style
  span: Span
}

/** A number between `min` and `max` that is dragged, by `step` when one is given. */
export interface Slider {
  kind: 'slider'
  value: ControlValue
  min: Expression
  max: Expression
  step?: Expression
  style: Style
  span: Span
}

/** A button that opens a menu of the names given, and runs what is chosen with its name. */
export interface Menu {
  kind: 'menu'
  label: Expression
  actions: RowActions
  style: Style
  span: Span
}

/** A web page, loaded from `source` and loaded again when it changes. */
export interface WebPage {
  kind: 'web'
  source: Expression
  style: Style
  span: Span
}

/** A video from `source`, with the controls of the platform to play it. */
export interface Video {
  kind: 'video'
  source: Expression
  style: Style
  span: Span
}

/**
 * A map around a place, with a pin on it when it has a title. `zoom` is the zoom level of web maps,
 * from 1 for the whole world to 20 for a building.
 */
export interface MapView {
  kind: 'map'
  latitude: Expression
  longitude: Expression
  zoom?: Expression
  title?: Expression
  style: Style
  span: Span
}

export interface Picture {
  transitionTag?: Expression
  /** Destination of a shared image in a zoom link. */
  zoomRoute?: Expression
  kind: 'picture'
  source:
    | { kind: 'asset'; path: string }
    | { kind: 'uri'; value: Expression }
    | { kind: 'assets'; choices: { path: string }[]; value: Expression }
  alt: Expression
  fit: 'contain' | 'cover'
  style: Style
  span: Span
}

export interface TabBar {
  selectedTabTextColor?: Color
  tabTextColor?: Color
  tabBackgroundColor?: Color
  tabTextFontSize?: number
}

export interface Tabs {
  /** A NativeScript TabView uses zero-based indices instead of string IDs. */
  indexed?: { initial: number; bar: TabBar }
  intentAlert?: { title: string; ok: string }
  /** Named stacks of vue-router-ns. The selection is the tab name. */
  routed?: { bar: TabBar; rail: number; visibility: { pattern: string; hidden: boolean }[] }
  kind: 'tabs'
  selection?: ControlValue
  items: {
    id: string
    title: Expression
    icon?: SymbolName
    content: Navigation | ScreenView
    initial?: string
    systemIcon?: string
    androidIcon?: string
    badge?: Expression
  }[]
  span: Span
}

export type Presentation =
  | {
      kind: 'alert'
      open: ControlValue
      title: Expression
      message: Expression
      confirmText: Expression
      cancelText: Expression
      confirm: Statement[]
      span: Span
    }
  | { kind: 'sheet'; open: ControlValue; content: ScreenView; span: Span }

export interface Text {
  kind: 'text'
  content: Expression
  /** Where its lines stand when it is wider than they are. */
  alignment: Placement
  /** Whether it goes on to another line when one is not enough. Cut short at the end otherwise. */
  wraps: boolean
  /** The most lines it goes on to, and is cut short after. */
  lines?: number
  style: Style
  span: Span
}

/** A picture, scaled to fit the size it is given without changing its shape. */
export interface Image {
  kind: 'image'
  source: ImageSource
  /** The color a symbol is drawn in. The accent color of the app when absent. */
  tint: Color | undefined
  style: Style
  span: Span
}

/**
 * A drawing of shapes, as an SVG is. Its shapes are written in the units of its box, which is laid
 * in the middle of the size the drawing has and scaled to it.
 */
export interface Vector {
  kind: 'vector'
  /** The box its shapes are written in. The size it has, in points, when absent. */
  box?: { x: Expression; y: Expression; width: Expression; height: Expression }
  /** Whether its box is scaled to be wholly inside its size, to cover it, or stretched to it. */
  fit: 'meet' | 'slice' | 'stretch'
  drawing: Drawing[]
  style: Style
  span: Span
}

/** What a drawing is made of, drawn in order, each over the ones before it. */
export type Drawing = Shape | DrawnGroup | DrawnWhen | DrawnEach

/** A length of a drawing, in the units of its box or as a percentage of its width or height. */
export interface Measure {
  value: Expression
  of?: 'width' | 'height'
}

export type Shape = Paint & { span: Span } & (
    | { kind: 'path'; data: Expression }
    | {
        kind: 'rect'
        x: Measure
        y: Measure
        width: Measure
        height: Measure
        /** How round its corners are, along and down. */
        rx?: Measure
        ry?: Measure
      }
    | { kind: 'circle'; cx: Measure; cy: Measure; r: Measure }
    | { kind: 'ellipse'; cx: Measure; cy: Measure; rx: Measure; ry: Measure }
    | { kind: 'line'; x1: Measure; y1: Measure; x2: Measure; y2: Measure }
  )

/** How a shape is drawn: what fills it and what goes along its outline. Neither when absent. */
export interface Paint {
  fill?: Ink
  stroke?: Ink
  /** How wide its outline is, which is 1 when absent. */
  strokeWidth?: Expression
  cap?: 'round' | 'square'
  join?: 'round' | 'bevel'
  /** The lengths of the strokes and of the gaps of an outline that is dashed. */
  dash?: number[]
  /** What it holds is where an odd number of its outlines go around, and not where any does. */
  evenOdd?: true
  /** From 0, which is not seen, to 1. */
  opacity?: Expression
  fillOpacity?: Expression
  strokeOpacity?: Expression
}

/** A color that is known, or one written as text that is read as the app runs, as `#336699`. */
export type Tint = { kind: 'color'; color: Color } | { kind: 'text'; value: Expression }

/**
 * What a shape is filled or outlined with: one color, colors that go from one to another, or one
 * of two as a condition holds, either of which may be nothing.
 */
export type Ink = Tint | Gradient | InkChoice

export interface InkChoice {
  kind: 'either'
  condition: Expression
  then?: Ink
  else?: Ink
}

/**
 * Colors that change along a line, or from a center outward. Its points are fractions of the box
 * of the shape it draws, or of the box of the drawing in the units of that box.
 */
export type Gradient = { stops: GradientStop[]; within: 'shape' | 'drawing' } & (
  | { kind: 'linear'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'radial'; cx: number; cy: number; r: number }
)

export interface GradientStop {
  /** Where it is along the gradient, from 0 to 1. */
  offset: number
  color: Tint
  opacity?: Expression
}

/** Shapes that are moved, turned, scaled and made faint as one. */
export interface DrawnGroup {
  kind: 'group'
  opacity?: Expression
  x?: Expression
  y?: Expression
  scale?: Expression
  /** How far it is turned, in degrees, around `origin`. */
  rotation?: Expression
  origin?: { x: Expression; y: Expression }
  children: Drawing[]
  span: Span
}

export interface DrawnWhen {
  kind: 'when'
  condition: Expression
  then: Drawing[]
  else: Drawing[]
  span: Span
}

/** Its shapes once for every element of `items`, which is an array. */
export interface DrawnEach {
  kind: 'each'
  items: Expression
  item: string
  index: string | undefined
  children: Drawing[]
  span: Span
}

/** A portable icon name resolved to a graphic by each target. */
export const SYMBOL_NAMES = [
  'add',
  'close',
  'check-circle',
  'circle',
  'bookmark',
  'edit',
  'star',
] as const
export type SymbolName = (typeof SYMBOL_NAMES)[number]
export type ImageSource = { kind: 'symbol'; name: SymbolName }

/** Rules are evaluated in order before looking up a route parameter in the catalog. */
export interface HistoryMenu {
  title: string
  cancel: string
  rules: { match: 'path' | 'suffix'; value: string; label: string }[]
  catalog?: { param: string; entries: [string, string][] }
  fallback: string
}

/** Its label stands in its middle when it is larger than the label, and all of it can be pressed. */
export interface Button {
  history?: HistoryMenu & { hold: boolean }
  kind: 'button'
  disabled?: Expression
  label: Expression
  action: Statement[]
  style: Style
  span: Span
}

/** What it holds, read as one element: its label is what is read of it. */
export interface Pressable extends Omit<Button, 'kind' | 'label'> {
  kind: 'pressable'
  menu?: {
    title: Expression
    open: string
    preview: Instance
    width: number
    height: number
    action: Statement[]
  }
  preparation?: { route: Expression; start: Statement[]; threshold: number; delay: number }
  /** Whether it looks the same while it is disabled, and what holds it says otherwise by its style. */
  undimmed?: true
  children: View[]
}

/** A controlled native field reads a value and calls its handler with each edit. */
export type ControlValue =
  Place | { kind: 'binding'; value: Expression; parameter: string; body: Statement[] }

export function controlRead(control: ControlValue): Expression {
  return control.kind === 'binding' ? control.value : control
}

/** One line of text that the user edits, kept in `text` as they type. */
export interface TextInput {
  kind: 'input'
  /** Nothing of the platform is drawn around it, whose style is all there is. */
  bare?: true
  maxLength?: number
  multiline?: true
  focused?: Expression
  focus?: Statement[]
  blur?: Statement[]
  minLines?: number
  maxLines?: number
  secure?: true
  keyboard?: 'text' | 'email' | 'number' | 'decimal'
  submitLabel?: 'done' | 'go' | 'next' | 'search' | 'send'
  submit?: Statement[]
  error?: Expression
  text: ControlValue
  /** What it shows while it is empty. */
  hint: Expression
  /** The color of the hint, where it is not the one of the system. */
  hintColor?: Color
  style: Style
  span: Span
}

/** A switch that shows `on` and changes it when flipped. */
export interface Toggle {
  kind: 'toggle'
  on: ControlValue
  style: Style
  span: Span
}

/**
 * Screens one over another: going to a screen puts it on top, and going back takes it away. It
 * shows the screen it starts with, and it is the root of its component.
 */
export interface Navigation {
  /** The first route can itself change on replace or clearHistory. */
  includesRoot?: true
  /** First matching route decides where to start a new modal stack. */
  routeFrame?: string
  formFrame?: { name: string; fields: string[] }
  routeModals?: { pattern: string; modal?: RouteModal }[]
  kind: 'navigation'
  root: ScreenView
  /** The screen shown for each value pushed onto the two-way path. */
  destination?: { path: ControlValue; item: string; screen: Destination }
  span: Span
}

export interface RouteModal {
  sheet?: true
  grabber?: boolean
  large?: true
  medium?: true
}

/** A navigation entry owns a screen, either inline or through an app component. */
export type ScreenView = Screen | Instance
export type Destination = ScreenView | DestinationChoice

export interface DestinationChoice extends When {
  then: [Destination]
  else: [Destination]
}

/**
 * A screen of the app: what it shows, which has the whole of the screen for room, under a bar with
 * its title and what can be done there. The navigation it is in draws the bar. A screen that is
 * the root of its component is in none of its own: whatever shows it puts it in one.
 */
export interface Screen {
  kind: 'screen'
  backButtonHidden?: true
  requests?: HttpRequest[]
  sockets?: Socket[]
  search?: { text: ControlValue; hint: Expression }
  presentations?: Presentation[]
  /** Absent when it is shown with no bar. */
  bar: Bar | undefined
  /** Behind the content and the bar. */
  background: Background | undefined
  content: View
  span: Span
}

export interface Bar {
  title: Expression
  /** Whether the title is large, and grows smaller as the content is moved under it. */
  isLarge: boolean
  items: BarEntry[]
}

/** An item of a bar, or the ones it has while a condition holds and while it does not. */
export type BarEntry = BarItem | BarWhen

export interface BarWhen {
  kind: 'when'
  condition: Expression
  then: BarEntry[]
  else: BarEntry[]
  span: Span
}

/** Something to do from the bar, at the edge where reading starts or at the other. */
export interface BarItem {
  kind: 'item'
  disabled?: Expression
  /** What it is called: shown when it has no icon, and read out when it has one. */
  label: Expression | undefined
  icon: Icon | undefined
  placement: 'leading' | 'trailing'
  action: Statement[]
  span: Span
}

/** A standard icon is whatever the target shows for an action every app has. */
export type Icon = { kind: 'standard'; action: StandardAction } | ImageSource

export type StandardAction =
  | 'done'
  | 'cancel'
  | 'edit'
  | 'save'
  | 'add'
  | 'compose'
  | 'reply'
  | 'share'
  | 'organize'
  | 'bookmarks'
  | 'search'
  | 'refresh'
  | 'stop'
  | 'camera'
  | 'trash'
  | 'play'
  | 'pause'
  | 'rewind'
  | 'fastForward'
  | 'undo'
  | 'redo'
  | 'close'

/**
 * Another component of the module, shown here with the props it is given. It has the room that
 * the views it puts here are styled for.
 */
export interface Instance {
  identity?: Expression
  kind: 'instance'
  component: string
  props: Argument[]
  /** The place each bound prop of the component reads and assigns. */
  bound?: BoundArgument[]
  handlers: Handler[]
  /** What it is given for its slots. A slot that is not given shows its fallback. */
  slots?: SlotContent[]
  span: Span
}

/**
 * The views given to one slot of a component that is shown. They read and change what the
 * component that gives them holds, and they are laid out in the room that the slot has.
 */
export interface SlotContent {
  slot: string
  /** The locals it gives the values that a scoped slot hands it, each by the name it is handed. */
  values?: SlotValue[]
  children: View[]
  span: Span
}

/** A value that a scoped slot hands, and the local that what it is given reads it as. */
export interface SlotValue {
  name: string
  local: string
}

/** The slot that what is written between the tags of a component fills. */
export const DEFAULT_SLOT = 'default'

/**
 * Where a component shows the views that whoever shows it gives one of its slots, each in the room
 * the slot has here. Its own `fallback` is shown when it is given nothing.
 */
export interface Slot {
  kind: 'slot'
  name: string
  /** What a scoped slot hands to what it is given, by name. */
  arguments?: Argument[]
  fallback: View[]
  span: Span
}

export interface Argument {
  name: string
  value: Expression
}

export interface BoundArgument {
  name: string
  place: Place
}

/** What to run when the component shown raises an event. */
export interface Handler {
  event: string
  /** The locals that hold the event's values, in their order, for as many as the body names. */
  parameters: string[]
  body: Statement[]
}

export interface When {
  kind: 'when'
  condition: Expression
  then: View[]
  else: View[]
  /** How the views of its branches come and go, when they are animated. */
  transition?: Transition
  span: Span
}

/** Views that fade, that slide in from the leading edge and out to the trailing one, or that grow. */
export type Transition = 'fade' | 'slide' | 'scale'

/** Its children once for every element of `items`, which is an array. */
export interface Each {
  kind: 'each'
  items: Expression
  /** The local that holds the element. */
  item: string
  /** The local that holds the element's position, counted from 0. */
  index: string | undefined
  /** What tells one element from another between updates. Their positions, when absent. */
  key: Expression | undefined
  children: View[]
  span: Span
}
