import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element, Event, Node } from './element.js'

const CODE = 'unsupported-nativescript'

/** What each value of an attribute of NativeScript is called in Mavis Compiler. */
type Values = Readonly<Record<string, string>>

interface Translation {
  tag: string
  /** Attributes whose names change, with the values that change with them. */
  attributes?: Readonly<Record<string, string | { name: string; values: Values }>>
  events?: Readonly<Record<string, string>>
}

const AXIS = { name: 'axis', values: { vertical: 'vertical', horizontal: 'horizontal' } }

/** The numbers of `UIBarButtonSystemItem` that `ios.systemIcon` takes, as the actions of Mavis. */
const SYSTEM_ICONS: Values = {
  0: 'done',
  1: 'cancel',
  2: 'edit',
  3: 'save',
  4: 'add',
  7: 'compose',
  8: 'reply',
  9: 'share',
  10: 'organize',
  11: 'bookmarks',
  12: 'search',
  13: 'refresh',
  14: 'stop',
  15: 'camera',
  16: 'trash',
  17: 'play',
  18: 'pause',
  19: 'rewind',
  20: 'fastForward',
  21: 'undo',
  22: 'redo',
}

/** The icons of Android that `android.systemIcon` takes, as the actions of Mavis. */
const ANDROID_ICONS: Values = {
  ic_menu_add: 'add',
  ic_menu_edit: 'edit',
  ic_menu_save: 'save',
  ic_menu_search: 'search',
  ic_menu_delete: 'trash',
  ic_menu_close_clear_cancel: 'cancel',
  ic_menu_share: 'share',
  ic_menu_camera: 'camera',
  ic_menu_revert: 'undo',
  ic_menu_send: 'reply',
}

const FIELD = {
  hint: 'placeholder',
  keyboardType: {
    name: 'keyboard',
    values: { email: 'email', number: 'decimal', integer: 'number' },
  },
  returnKeyType: {
    name: 'submitLabel',
    values: { done: 'done', go: 'go', next: 'next', search: 'search', send: 'send' },
  },
} as const

const ELEMENTS: Readonly<Record<string, Translation>> = {
  Frame: { tag: 'Navigation' },
  RouterTabs: { tag: 'Tabs' },
  RouterTab: { tag: 'Tab', attributes: { name: 'id' } },
  TabView: { tag: 'Tabs' },
  TabViewItem: { tag: 'Tab' },
  Page: { tag: 'Screen', attributes: { actionBarHidden: 'toolbarHidden' } },
  ActionBar: { tag: 'Toolbar' },
  ActionItem: {
    tag: 'Action',
    attributes: {
      'ios.position': { name: 'placement', values: { left: 'start', right: 'end' } },
      'ios.systemIcon': { name: 'action', values: SYSTEM_ICONS },
      'android.systemIcon': { name: 'action', values: ANDROID_ICONS },
    },
    events: { tap: 'click' },
  },
  NavigationButton: { tag: 'BackButton' },
  StackLayout: { tag: 'Stack', attributes: { orientation: AXIS } },
  GridLayout: { tag: 'Grid' },
  ScrollView: { tag: 'Scroll', attributes: { orientation: AXIS } },
  ContentView: { tag: 'Box' },
  Label: { tag: 'Text' },
  Button: { tag: 'Button', events: { tap: 'click' } },
  TextField: { tag: 'Input', attributes: FIELD, events: { returnPress: 'submit' } },
  TextView: { tag: 'TextArea', attributes: FIELD, events: { returnPress: 'submit' } },
  Switch: { tag: 'Toggle' },
  Slider: { tag: 'Slider', attributes: { minValue: 'min', maxValue: 'max' } },
  Image: {
    tag: 'Image',
    attributes: {
      accessibilityLabel: 'alt',
      stretch: { name: 'fit', values: { aspectFit: 'contain', aspectFill: 'cover' } },
    },
  },
  WebView: { tag: 'WebView' },
  ListView: { tag: 'List' },
}

/** Elements of NativeScript whose names Mavis Compiler gives other elements. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  Progress:
    'A Progress with a value is not supported yet: an ActivityIndicator shows one that turns',
  DatePicker: 'The DatePicker of NativeScript is not supported yet',
  TimePicker: 'The TimePicker of NativeScript is not supported yet',
}

/**
 * The elements of NativeScript, as `<StackLayout>` and `<Label>`, as the elements of Mavis Compiler
 * that they show, keeping the names they were written with for what is said of them.
 */
export function fromNativeScript(node: Node, diagnostics: ir.Diagnostic[]): Node[] {
  const all = (nodes: Node[]) => nodes.flatMap((child) => fromNativeScript(child, diagnostics))
  switch (node.kind) {
    case 'when':
      return [{ ...node, then: all(node.then), else: all(node.else) }]
    case 'each':
      return [{ ...node, children: all(node.children) }]
    case 'slot':
      return [{ ...node, fallback: all(node.fallback) }]
    case 'instance':
      return [
        {
          ...node,
          ...(node.slots && {
            slots: node.slots.map((given) => ({ ...given, children: all(given.children) })),
          }),
        },
      ]
    case 'element':
      return element(node, diagnostics, all)
  }
}

function element(
  node: Element,
  diagnostics: ir.Diagnostic[],
  all: (nodes: Node[]) => Node[],
): Node[] {
  const refuse = (message: string, span = node.span): Node[] => {
    diagnostics.push({ code: CODE, message, span })
    return []
  }
  const elsewhere = ELSEWHERE[node.tag]
  if (elsewhere) return refuse(elsewhere)
  if (node.tag === 'ActivityIndicator') return activityIndicator(node, diagnostics)
  if (node.tag === 'NavigationButton' && node.events.length === 0 && !node.attributes.length)
    return []
  if (
    node.tag === 'TextView' &&
    !node.model &&
    node.attributes.some(
      (a) =>
        a.name === 'editable' && a.value.kind === 'literal' && String(a.value.value) === 'false',
    )
  ) {
    const text = node.attributes.filter((a) => a.name === 'text')
    if (text.length === 1)
      return all([
        {
          ...node,
          tag: 'ScrollView',
          attributes: node.attributes.filter((a) => !['editable', 'text'].includes(a.name)),
          children: [
            {
              ...node,
              tag: 'Label',
              events: [],
              children: [],
              attributes: [...text, { name: 'textWrap', value: ir.text('true'), span: node.span }],
            },
          ],
        },
      ])
  }
  const translation = ELEMENTS[node.tag]
  if (!translation) return [{ ...node, children: all(node.children) }]
  let attributes: Attribute[] = []
  const both = ['ios.systemIcon', 'android.systemIcon'].every((name) =>
    node.attributes.some((attribute) => attribute.name === name),
  )
  for (const attribute of node.attributes) {
    if (both && attribute.name === 'android.systemIcon') continue
    const { name, value } = attribute
    if (
      value.kind === 'literal' &&
      String(value.value) === 'false' &&
      (name === 'iosOverflowSafeArea' ||
        (name === 'isUserInteractionEnabled' && node.tag === 'Label' && !node.events.length))
    ) {
      // A non-interactive private-use glyph is often the decorative layer of
      // an icon button. Preserve ordinary text and explicit accessibility.
      if (
        name === 'isUserInteractionEnabled' &&
        !node.attributes.some((a) => a.name.startsWith('accessib')) &&
        node.attributes.some(
          (a) =>
            a.name === 'text' &&
            a.value.kind === 'literal' &&
            typeof a.value.value === 'string' &&
            /^\p{Co}$/u.test(a.value.value),
        )
      ) {
        attributes.push({
          ...attribute,
          name: 'accessibilityHidden',
          value: { kind: 'literal', value: true, type: { kind: 'boolean' } },
        })
      }
      continue
    }
    if (
      name === 'accessibilityState' &&
      value.kind === 'conditional' &&
      value.then.kind === 'literal' &&
      value.then.value === 'selected' &&
      value.else.kind === 'nothing'
    ) {
      attributes.push({ ...attribute, name: 'accessibilitySelected', value: value.condition })
      continue
    }
    if (
      node.tag === 'Slider' &&
      ['minValue', 'maxValue'].includes(name) &&
      value.kind === 'literal' &&
      typeof value.value === 'string' &&
      /^-?\d+(\.\d+)?$/.test(value.value)
    ) {
      attributes.push({
        ...attribute,
        name: name === 'minValue' ? 'min' : 'max',
        value: { kind: 'literal', value: Number(value.value), type: { kind: 'double' } },
      })
      continue
    }
    const read = translated(attribute, translation, diagnostics)
    if (read) attributes.push(read)
  }
  const visibility = attributes.find(({ name }) => name === 'visibility')
  if (visibility)
    return refuse('visibility is not supported yet: show it with v-if or v-show', visibility.span)
  const enabled = attributes.find(({ name }) => name === 'isEnabled')
  if (enabled) {
    const disabled = negated(enabled.value)
    if (!disabled) return refuse('isEnabled needs a boolean value', enabled.span)
    attributes = attributes.map((attribute) =>
      attribute === enabled
        ? { name: 'disabled', value: disabled, span: enabled.span, written: 'isEnabled' }
        : attribute,
    )
  }
  const events: Event[] = node.events.map((event) => {
    const name = translation.events?.[event.name]
    return name ? { ...event, name } : event
  })
  let children = all(node.children)
  // A NativeScript item may hold a bare layout. Give it the same screen boundary as a Page.
  if (node.tag === 'TabViewItem' && children.length === 1) {
    const child = children[0]!
    if (
      child.kind !== 'instance' &&
      !(child.kind === 'element' && ['Navigation', 'Screen'].includes(child.tag))
    ) {
      children = [
        {
          kind: 'element',
          tag: 'Screen',
          attributes: [],
          events: [],
          model: undefined,
          children,
          span: child.span,
        },
      ]
    }
  }
  if (
    node.tag === 'Label' &&
    children.length === 1 &&
    children[0]?.kind === 'element' &&
    children[0].tag === 'FormattedString'
  ) {
    const runs = children[0].children
    if (
      runs.some(
        (run) => run.kind === 'element' && run.attributes.some((a) => a.name === 'fontWeight'),
      ) &&
      runs.every(
        (run) =>
          run.kind === 'element' &&
          run.tag === 'Span' &&
          run.attributes.every((a) => ['text', 'fontWeight'].includes(a.name)),
      )
    ) {
      return [
        {
          ...node,
          tag: 'Stack',
          written: 'Label',
          attributes: [
            ...attributes,
            { name: 'axis', value: ir.text('horizontal'), span: node.span },
          ],
          children: runs.map((run) => ({ ...run, tag: 'Text', written: 'Span' })),
        },
      ]
    }
  }
  if (node.tag === 'Label' && children.length > 0) {
    const text = formatted(children, diagnostics)
    if (!text) return []
    attributes.push({ name: 'text', value: text, span: node.span })
    children = []
  }
  const shown: Element = {
    ...node,
    tag: translation.tag,
    written: node.tag,
    attributes,
    events,
    children,
  }
  const tap = events.find(({ name }) => name === 'tap')
  return [tap ? pressed(shown, tap) : shown]
}

/** An attribute under the name it has in Mavis Compiler, with its value in the words of Mavis. */
function translated(
  attribute: Attribute,
  translation: Translation,
  diagnostics: ir.Diagnostic[],
): Attribute | undefined {
  const renamed = translation.attributes?.[attribute.name]
  if (!renamed) return attribute
  if (typeof renamed === 'string') return { ...attribute, name: renamed, written: attribute.name }
  const { value } = attribute
  const word = value.kind === 'literal' ? renamed.values[String(value.value)] : undefined
  if (!word) {
    const known = Object.keys(renamed.values).join(', ')
    diagnostics.push({
      code: CODE,
      message: `${attribute.name} takes ${known}, written in place, for now`,
      span: attribute.span,
    })
    return undefined
  }
  return {
    name: renamed.name,
    value: ir.text(word),
    span: attribute.span,
    written: attribute.name,
  }
}

/** `isEnabled` as the `disabled` of Mavis Compiler. */
function negated(value: ir.Expression): ir.Expression | undefined {
  if (value.kind === 'literal' && ['', 'true', 'false'].includes(String(value.value)))
    return { kind: 'literal', value: String(value.value) === 'false', type: { kind: 'boolean' } }
  if (value.type.kind !== 'boolean') return undefined
  return { kind: 'not', operand: value, type: { kind: 'boolean' } }
}

/** `<FormattedString>` and its `<Span>`s as the text of their Label. */
function formatted(children: Node[], diagnostics: ir.Diagnostic[]): ir.Expression | undefined {
  const [only, ...more] = children
  const refuse = (message: string, span: ir.Span) => {
    diagnostics.push({ code: CODE, message, span })
    return undefined
  }
  if (!only || more.length > 0 || only.kind !== 'element' || only.tag !== 'FormattedString')
    return refuse('A Label holds its text, or one FormattedString', (only ?? more[0])!.span)
  const parts: ir.Expression[] = []
  for (const span of only.children) {
    if (span.kind !== 'element' || span.tag !== 'Span')
      return refuse('A FormattedString holds Spans', span.span)
    const [text, ...others] = span.attributes
    const [other] = text?.name === 'text' ? others : span.attributes
    if (other || span.events.length > 0 || span.children.length > 0)
      return refuse(
        'A Span takes its text, for now: give the Label the style of its text',
        other?.span ?? span.span,
      )
    if (text?.name === 'text') parts.push(text.value)
  }
  return ir.interpolate(parts)
}

/** An element tapped as a whole, as a Pressable that holds it. */
function pressed(shown: Element, tap: Event): Element {
  const cell = new Set(['row', 'col', 'rowSpan', 'colSpan', 'disabled'])
  return {
    kind: 'element',
    tag: 'Pressable',
    menu: shown.menu,
    preparation: shown.preparation,
    written: shown.written,
    attributes: shown.attributes.filter(({ name }) => cell.has(name)),
    events: [{ ...tap, name: 'click' }],
    model: undefined,
    children: [
      {
        ...shown,
        attributes: shown.attributes.filter(({ name }) => !cell.has(name)),
        events: shown.events.filter((event) => event !== tap),
      },
    ],
    span: shown.span,
  }
}

/** `<ActivityIndicator :busy="loading" />` shows a Progress while it is busy. */
function activityIndicator(node: Element, diagnostics: ir.Diagnostic[]): Node[] {
  const busy = node.attributes.find(({ name }) => name === 'busy')
  const others = node.attributes.filter((attribute) => attribute !== busy)
  const progress: Element = {
    ...node,
    tag: 'Progress',
    written: node.tag,
    attributes: others,
  }
  if (!busy) return [progress]
  const condition = busy.value.type.kind === 'boolean' ? busy.value : undefined
  if (busy.value.kind === 'literal') return String(busy.value.value) === 'false' ? [] : [progress]
  if (!condition) {
    diagnostics.push({ code: CODE, message: 'busy needs a boolean value', span: busy.span })
    return []
  }
  return [{ kind: 'when', condition, then: [progress], else: [], span: node.span }]
}
