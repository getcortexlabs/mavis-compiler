import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { describeType } from '@getcortexlabs/mavis-compiler-ir'
import type { Attribute, Element, Event, Model, Node } from '../element.js'
import { cascade, type Ancestor, type Case } from '../style/cascade.js'
import { propertyOf, type Alignment, type Declared } from '../style/declared.js'
import { CODE, type Sheet } from '../style/sheet.js'
import type { Offer, Over, Room } from './room.js'

const NEEDED = { string: 'a string', boolean: 'a boolean', number: 'a number' }

type Side = 'Top' | 'Right' | 'Bottom' | 'Left'

const BORDERS = [
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
] as const satisfies (keyof Declared)[]

const BOX = [
  'width',
  'maxWidth',
  'height',
  'horizontalAlignment',
  'verticalAlignment',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'backgroundColor',
  'borderRadius',
  'opacity',
  'scaleX',
  'scaleY',
  'color',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'textSizeAdjust',
  ...BORDERS,
  'boxShadow',
  'minWidth',
  'minHeight',
  'letterSpacing',
  'lineHeight',
  'textDecoration',
] as const satisfies (keyof Declared)[]

/** The attributes that say how a view is drawn apart from where it is laid, as the app runs. */
const POSED: Record<keyof ir.Pose, string> = {
  opacity: 'poseOpacity',
  x: 'poseX',
  y: 'poseY',
  scaleX: 'poseScaleX',
  scaleY: 'poseScaleY',
  rotation: 'poseRotation',
}

/** What a case gives where `box-shadow: none` takes away the shadow there is otherwise. */
const NO_SHADOW: ir.Shadow = { x: 0, y: 0, blur: 0, color: { red: 0, green: 0, blue: 0, alpha: 0 } }

/** The elements whose own text is written in capitals or in small letters. */
const CASED = new Set(['Text', 'Button'])

const ROLES = ['header', 'button', 'link', 'image'] as const

const TRUE: ir.Expression = { kind: 'literal', value: true, type: { kind: 'boolean' } }

/** The views whose state Android reads where it would read a hint. */
const STATEFUL = new Set<ir.Boxed['kind']>(['toggle', 'slider'])

/** What a case can change, as the app runs: what is drawn, and not where it stands. */
const CHANGES = new Set<keyof Declared>([
  'backgroundColor',
  'color',
  'opacity',
  'fontSize',
  'fontWeight',
  'borderRadius',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  ...BORDERS,
  'boxShadow',
])

/** An element that has its size stands at the start of the room that it would stretch across. */
const placement = (stands: Alignment | undefined): ir.Placement | undefined =>
  stands === 'stretch' ? 'start' : stands

const AXES = {
  width: { alignment: 'horizontalAlignment', track: 'column' },
  height: { alignment: 'verticalAlignment', track: 'row' },
} as const

export interface Reading {
  diagnostics: ir.Diagnostic[]
  sheet: Sheet
  /** What the element is offered by what holds it. */
  room: Room
  /** Whether the element is the root of its component. */
  isRoot: boolean
  /** The elements that hold it in the template of its component, from the outermost. */
  ancestors?: readonly Ancestor[]
  rootOf?(component: string): Node | undefined
  resolve(
    child: Node,
    room: Room,
    isRoot?: boolean,
    screenSlot?: boolean | 'tab',
  ): ir.View | undefined
}

/** Reads one element for its definition and reports whatever the definition left unread. */
export class ElementReader {
  /** What the styles of the element come to, whatever the definition makes of them. */
  readonly declared: Declared
  /** What its styles come to while a condition holds. */
  private readonly cases: Case[]
  private tookCases = false
  private readonly unread: Set<Attribute | Event | Model>
  private readonly untaken: Set<keyof Declared>
  private readChildren = false
  private flexing: ElementReader['flex'] | undefined

  constructor(
    private readonly element: Element,
    private readonly reading: Reading,
  ) {
    const { declared, cases, read } = cascade(
      element,
      reading.sheet,
      reading.diagnostics,
      reading.ancestors,
    )
    this.declared = declared
    this.cases = cases
    this.untaken = new Set(Object.keys(declared) as (keyof Declared)[])
    this.unread = new Set([...element.attributes, ...element.events])
    for (const attribute of read) this.unread.delete(attribute)
    if (element.model) this.unread.add(element.model)
    this.clips = this.boolean('clips') === true
  }

  /** Whether what the element holds is cut at its edges, which a box with views laid over it reads. */
  readonly clips: boolean

  get span(): ir.Span {
    return this.element.span
  }

  get tag(): string {
    return this.element.tag
  }

  get menu() {
    return this.element.menu
  }
  get preparation() {
    return this.element.preparation
  }
  get history() {
    return this.element.history
  }
  get zoomRoute() {
    return this.element.zoomRoute
  }
  get pageScroll() {
    return this.element.pageScroll
  }

  get writtenTag(): string {
    return this.element.written ?? this.element.tag
  }

  get flexes(): boolean {
    return this.element.flexes === true
  }

  get isRoot(): boolean {
    return this.reading.isRoot
  }

  /** The room that the element has, which an element that adds no layout gives its child. */
  get room(): Room {
    return this.reading.room
  }

  /** A reader for an element that this one gives a meaning to itself, such as the items of a bar. */
  part(child: Element, room = this.reading.room): ElementReader {
    return new ElementReader(child, { ...this.reading, room })
  }

  refuse(code: string, message: string): void {
    this.report({ code, message, span: this.span })
  }

  report(diagnostic: ir.Diagnostic): void {
    this.reading.diagnostics.push(diagnostic)
  }

  attribute(name: string): ir.Expression | undefined {
    return this.take(this.element.attributes, name)?.value
  }

  /** What an attribute says, for a definition that only looks: the attribute is still to be read. */
  peek(name: string): ir.Expression | undefined {
    return this.element.attributes.find((attribute) => attribute.name === name)?.value
  }

  disabled(): { disabled?: ir.Expression } {
    const disabled = this.condition('disabled')
    return disabled ? { disabled } : {}
  }

  /** A boolean attribute that may change as the app runs. */
  private condition(name: string): ir.Expression | undefined {
    const value = this.attribute(name)
    if (!value) return undefined
    if (value.type.kind === 'boolean') return value
    if (value.kind === 'literal' && ['', 'true', 'false'].includes(String(value.value)))
      return { kind: 'literal', value: value.value !== 'false', type: { kind: 'boolean' } }
    this.refuse('unsupported-value', `${name} needs a boolean value`)
    return undefined
  }

  /**
   * What VoiceOver and TalkBack read of the view, which every view takes. A view that holds others
   * and is given a label, a hint or a role is read as one element.
   */
  access(view: ir.View | undefined): ir.Access | undefined {
    const label = this.described('accessibilityLabel')
    const hint = this.described('accessibilityHint')
    const role = this.constant('accessibilityRole', ROLES)
    const hidden = this.condition('accessibilityHidden')
    const selected = this.condition('accessibilitySelected')
    if (!view || !('style' in view)) return undefined
    const holds = view.kind === 'stack' || view.kind === 'layers'
    const identifier = this.element.written ? this.written('id') : undefined
    const accessible =
      holds || (this.element.written && view.kind === 'text')
        ? this.boolean('accessible')
        : undefined
    const combined = holds && accessible
    const live = view.kind === 'text' ? this.boolean('accessibilityLiveRegion') : undefined
    const alt = view.kind === 'picture' ? view.alt : undefined
    const blank =
      alt?.kind === 'literal' &&
      alt.value === '' &&
      this.element.attributes.some(({ name }) => name === 'alt')
    const decorative = view.kind === 'picture' ? this.boolean('decorative') || blank : undefined
    if (decorative && alt && !(alt.kind === 'literal' && alt.value === '')) {
      this.refuse('unsupported-value', 'A decorative Image is not read, so it has no alt')
    }
    if (view.kind === 'picture' && label) {
      this.refuse(
        'unsupported-value',
        'An Image is read by its alt: write accessibilityLabel as alt',
      )
    }
    if (hint && STATEFUL.has(view.kind)) {
      this.refuse(
        'unsupported-value',
        `Android reads whether a ${this.tag} is on or where it stands in the place of a hint: say what it does in its accessibilityLabel`,
      )
    }
    const access: ir.Access = {
      ...(identifier && { identifier }),
      ...(selected && { selected }),
      ...(label && view.kind !== 'picture' && { label }),
      ...(hint && { hint }),
      ...(role && { role }),
      ...(decorative || (!holds && accessible === false) ? { hidden: TRUE } : hidden && { hidden }),
      ...((combined || (holds && (label || hint || role))) && { combined: true }),
      ...(live && { live: true }),
    }
    return Object.keys(access).length > 0 ? access : undefined
  }

  /** Text that is read out, which is not left empty. */
  private described(name: string): ir.Expression | undefined {
    if (!this.element.attributes.some((attribute) => attribute.name === name)) return undefined
    const value = this.string(name)
    if (value?.kind === 'literal' && !String(value.value).trim()) {
      this.refuse('unsupported-value', `${name} needs some text`)
      return undefined
    }
    return value
  }

  string(name: string, fallback?: string): ir.Expression | undefined {
    const value = this.attribute(name)
    if (value?.type.kind === 'string') return value
    if (!value && fallback !== undefined) return ir.text(fallback)
    this.refuse('unsupported-value', `${this.tag} needs a string for ${name}`)
    return undefined
  }

  constant<const T extends string>(name: string, allowed: readonly T[]): T | undefined {
    const attribute = this.take(this.element.attributes, name)
    if (!attribute) return undefined
    const { value } = attribute
    const match = value.kind === 'literal' && allowed.find((option) => option === value.value)
    if (match) return match
    this.reading.diagnostics.push({
      code: 'unsupported-value',
      message: `${name} must be written as ${allowed.join(' or ')}`,
      span: attribute.span,
    })
    return undefined
  }

  /** Accept both a Vue boolean attribute and its explicit literal forms. */
  boolean(name: string): boolean | undefined {
    const attribute = this.take(this.element.attributes, name)
    if (!attribute) return undefined
    const { value } = attribute
    if (value.kind === 'literal') {
      if (value.value === '' || value.value === 'true' || value.value === true) return true
      if (value.value === 'false' || value.value === false) return false
    }
    this.report({
      code: 'unsupported-value',
      message: `${name} must be written as true or false`,
      span: attribute.span,
    })
    return undefined
  }

  /** A whole number from 1 up, written out. */
  count(name: string): number | undefined {
    const value = this.attribute(name)
    if (!value) return undefined
    const count = value.kind === 'literal' ? Number(value.value) : NaN
    if (Number.isSafeInteger(count) && count > 0) return count
    this.refuse('unsupported-value', `${name} needs a positive integer literal`)
    return undefined
  }

  /** An attribute that is text written in the template, with nothing to work out. */
  written(name: string): string | undefined {
    const attribute = this.take(this.element.attributes, name)
    if (!attribute) return undefined
    const { value } = attribute
    if (value.kind === 'literal' && typeof value.value === 'string') return value.value
    this.reading.diagnostics.push({
      code: 'unsupported-value',
      message: `${name} has to be written out for now`,
      span: attribute.span,
    })
    return undefined
  }

  handler(name: string): ir.Handler | undefined {
    const event = this.take(this.element.events, name)
    return event && { event: name, parameters: event.parameters ?? [], body: event.action }
  }

  event(name: string): ir.Statement[] | undefined {
    return this.take(this.element.events, name)?.action
  }

  /** Navigation paths and tab selections can be owned by the native control. */
  optionalModel(): Model | undefined {
    const { model } = this.element
    if (model) this.unread.delete(model)
    return model
  }

  /** Where `v-model` keeps the element's value, which the element needs and is of one kind. */
  model(kind: keyof typeof NEEDED): ir.ControlValue | undefined {
    const { tag, model, span } = this.element
    if (!model) {
      this.reading.diagnostics.push({
        code: 'missing-model',
        message: `${tag} needs a v-model for now`,
        span,
      })
      return undefined
    }
    this.unread.delete(model)
    const { place } = model
    if (!place) return undefined
    const type = place.kind === 'binding' ? place.value.type : place.type
    if (type.kind === kind || (kind === 'number' && ir.isNumeric(type))) return place
    this.reading.diagnostics.push({
      code: 'unsupported-model',
      message: `v-model on ${tag} needs ${NEEDED[kind]}, and this is ${describeType(type)}`,
      span: model.span,
    })
    return undefined
  }

  /** A length of the element that is worked out as the app runs, which no style holds. */
  private measure(field: string): Attribute | undefined {
    if (!this.element.written) return undefined
    const found = this.element.attributes.find((a) => a.name === field && this.unread.has(a))
    return found && ir.isNumeric(ir.present(found.value.type)) ? found : undefined
  }

  /** What the element says of standing over what holds it, read once. */
  private pinning?: { pin: ir.Pin | undefined }

  /**
   * Where an element that is laid over what holds it stands. Each side is a number of points,
   * which may be less than none, or a percentage of the box it is laid over, and its margin
   * moves it further from the side. With no side along an axis, it stands inside the padding of
   * the box, where what flows in the box would start.
   */
  private pin(): ir.Pin | undefined {
    if (this.pinning) return this.pinning.pin
    const { attributes } = this.element
    const told = this.take(attributes, 'pinned')
    this.take(attributes, 'zIndex')
    const side = (name: string): ir.Inset | undefined => {
      const attribute = this.take(attributes, name)
      if (!attribute) return undefined
      const { value } = attribute
      const text = value.kind === 'literal' ? String(value.value).trim() : undefined
      const percent = text === undefined ? undefined : /^(-?\d*\.?\d+)%$/.exec(text)?.[1]
      if (percent !== undefined) return { share: Number(percent) / 100 }
      if (text !== undefined && text !== '' && Number.isFinite(Number(text)))
        return { points: Number(text) }
      if (text === undefined && ir.isNumeric(value.type)) return { measured: value }
      this.refuse(
        CODE,
        `${attribute.written ?? attribute.name} is a number of points or a percentage, where a view is laid over another`,
      )
      return undefined
    }
    const margin = (name: string): number => {
      const { value } = this.take(attributes, name) ?? {}
      return value?.kind === 'literal' ? Number(value.value) || 0 : 0
    }
    const { width, height } = this.reading.room
    const over = (offer: Offer) =>
      typeof offer === 'object' && 'over' in offer ? offer : undefined
    const self = this.flex.self
    const along = (offer: Over | undefined, near: string, far: string) => {
      const sides = { near: side(`pin${near}`), far: side(`pin${far}`) }
      const margins = { near: margin(`pinMargin${near}`), far: margin(`pinMargin${far}`) }
      const moved = (inset: ir.Inset, by: number): ir.Inset =>
        by === 0 ? inset : { ...inset, points: (inset.points ?? 0) + by }
      if (sides.near || sides.far)
        return {
          near: sides.near && moved(sides.near, margins.near),
          far: sides.far && moved(sides.far, margins.far),
        }
      if (!offer) return {}
      const stands = offer.across && self && self !== 'stretch' ? self : offer.over
      if (stands === 'center') return { stands }
      const from = stands === 'end' ? 'far' : 'near'
      const points = (stands === 'end' ? offer.after : offer.before) + margins[from]
      return { ...(points !== 0 && { [from]: { points } }), ...(stands === 'end' && { stands }) }
    }
    const across = along(over(width), 'Left', 'Right')
    const down = along(over(height), 'Top', 'Bottom')
    if (!told) return (this.pinning = { pin: undefined }).pin
    if (!over(width) || !over(height)) {
      this.refuse(
        CODE,
        `${this.element.written ?? this.element.tag} with position: 'absolute' is laid over the View that holds it, and nothing holds it here: put it inside a View`,
      )
      return (this.pinning = { pin: undefined }).pin
    }
    const pin: ir.Pin = {
      ...(down.near && { top: down.near }),
      ...(down.far && { bottom: down.far }),
      ...(across.near && { leading: across.near }),
      ...(across.far && { trailing: across.far }),
      ...(across.stands && !across.far && { horizontal: across.stands }),
      ...(down.stands && !down.far && { vertical: down.stands }),
    }
    return (this.pinning = { pin }).pin
  }

  /** Over what holds it, an element is as large as it is told, as its two sides leave, or as it needs. */
  private laidOver(axis: 'width' | 'height', size: number | undefined): { extent?: ir.Extent } {
    this.untaken.delete(AXES[axis].alignment)
    const pin = this.pin()
    const [near, far] =
      axis === 'width' ? (['leading', 'trailing'] as const) : (['top', 'bottom'] as const)
    if (size !== undefined || this.measure(axis)) return { extent: size }
    return this.flex.whole.has(axis) || (pin?.[near] && pin[far]) ? { extent: 'fill' } : {}
  }

  /** How the element is sized, placed and drawn in the room it has. */
  box(): ir.Style {
    const { declared } = this
    for (const field of BOX) this.untaken.delete(field)
    const across = this.along('width')
    const down = this.along('height')
    const edges = (of: 'margin' | 'padding'): ir.Edges | undefined => {
      const side = (name: Side) => declared[`${of}${name}`] ?? 0
      const all = {
        top: side('Top'),
        trailing: side('Right'),
        bottom: side('Bottom'),
        leading: side('Left'),
      }
      return Object.values(all).some((points) => points !== 0) ? all : undefined
    }
    const measured: NonNullable<ir.Style['measured']> = {}
    for (const field of ['width', 'height', 'marginTop', 'paddingBottom'] as const) {
      const attr = this.measure(field)
      if (attr) {
        measured[field] = attr.value
        this.unread.delete(attr)
      }
    }
    const pose: ir.Pose = {}
    for (const [field, name] of Object.entries(POSED) as [keyof ir.Pose, string][]) {
      const attr = this.measure(name)
      if (!attr) continue
      pose[field] = attr.value
      this.unread.delete(attr)
    }
    const style: ir.Style = {
      measured: Object.keys(measured).length ? measured : undefined,
      pose: Object.keys(pose).length ? pose : undefined,
      maxWidth: declared.maxWidth,
      width: across.extent,
      height: down.extent,
      horizontal: across.position,
      vertical: down.position,
      padding: edges('padding'),
      margin: edges('margin'),
      pin: this.pin(),
      background: declared.backgroundColor,
      corners: Array.isArray(declared.borderRadius) ? declared.borderRadius : undefined,
      cornerRadius:
        (typeof declared.borderRadius === 'number' && declared.borderRadius) || undefined,
      opacity: declared.opacity,
      scaleX: declared.scaleX,
      scaleY: declared.scaleY,
      color: declared.color,
      fontFamily: declared.fontFamily && { ...declared.fontFamily, ...this.fontFile() },
      fontSize: declared.fontSize,
      fontWeight: declared.fontWeight,
      fixedText: declared.textSizeAdjust === 'none' || undefined,
      border: this.border(),
      shadow: declared.boxShadow,
      minWidth: declared.minWidth || undefined,
      minHeight: declared.minHeight || undefined,
      letterSpacing: declared.letterSpacing || undefined,
      lineSpacing: declared.lineHeight || undefined,
      decoration: declared.textDecoration === 'none' ? undefined : declared.textDecoration,
      textCase: this.textCase(),
    }
    const when = this.changing(edges)
    if (when.length > 0) style.when = when
    return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined))
  }

  /** What the box changes to while each condition holds. */
  private changing(base: (of: 'margin' | 'padding') => ir.Edges | undefined): ir.StyleCase[] {
    this.tookCases = true
    return this.cases.flatMap(({ condition, declared: changed, span }) => {
      for (const field of Object.keys(changed) as (keyof Declared)[]) {
        if (
          this.element.written &&
          (field === 'width' || field === 'height') &&
          typeof changed[field] === 'number' &&
          typeof this.declared[field] === 'number'
        )
          continue
        if (CHANGES.has(field) && !Array.isArray(changed[field])) continue
        const { css } = propertyOf(field)
        this.report({
          code: CODE,
          message: `${css} is the same whatever holds, for now: what changes with a condition is colors, opacity, the font, corners, borders, shadows, padding and margins`,
          span,
        })
      }
      const edges = (of: 'margin' | 'padding'): ir.Edges | undefined => {
        const sides = ['Top', 'Right', 'Bottom', 'Left'] as const
        if (!sides.some((side) => changed[`${of}${side}`] !== undefined)) return undefined
        const before = base(of) ?? { top: 0, trailing: 0, bottom: 0, leading: 0 }
        return {
          top: changed[`${of}Top`] ?? before.top,
          trailing: changed[`${of}Right`] ?? before.trailing,
          bottom: changed[`${of}Bottom`] ?? before.bottom,
          leading: changed[`${of}Left`] ?? before.leading,
        }
      }
      const style: ir.Changing = Object.fromEntries(
        Object.entries({
          width: changed.width,
          height: changed.height,
          background: changed.backgroundColor,
          color: changed.color,
          opacity: changed.opacity,
          fontSize: changed.fontSize,
          fontWeight: changed.fontWeight,
          cornerRadius: changed.borderRadius,
          padding: edges('padding'),
          margin: edges('margin'),
          border: BORDERS.some((field) => field in changed)
            ? (this.border({ ...this.declared, ...changed }) ?? {})
            : undefined,
          shadow: 'boxShadow' in changed ? (changed.boxShadow ?? NO_SHADOW) : undefined,
        }).filter(([, value]) => value !== undefined),
      )
      return Object.keys(style).length > 0 ? [{ condition, style }] : []
    })
  }

  /** The lines along the edges, black where a side is given a width and no color. */
  private border(declared: Declared = this.declared): ir.Border | undefined {
    const sides = { top: 'Top', trailing: 'Right', bottom: 'Bottom', leading: 'Left' } as const
    const black: ir.Color = { red: 0, green: 0, blue: 0, alpha: 1 }
    const lines = Object.entries(sides).flatMap(([edge, side]) => {
      const width = declared[`border${side}Width`]
      if (!width) return []
      return [[edge, { width, color: declared[`border${side}Color`] ?? black }]]
    })
    return lines.length > 0 ? Object.fromEntries(lines) : undefined
  }

  /**
   * Capitals or small letters, which a Text or a Button writes its text in: `none` is what any
   * element does.
   */
  /** The file of a font of a package, which only an element read from another vocabulary names. */
  private fontFile(): { file?: string } {
    if (!this.element.written) return {}
    const file = this.written('fontFile')
    return file === undefined ? {} : { file }
  }

  private textCase(): 'upper' | 'lower' | undefined {
    const { textTransform } = this.declared
    if (textTransform === 'none' || (textTransform && CASED.has(this.element.tag)))
      this.untaken.delete('textTransform')
    return textTransform === 'none' || !CASED.has(this.element.tag) ? undefined : textTransform
  }

  /** The color of what a field shows while it is empty. */
  placeholderColor(): ir.Color | undefined {
    this.untaken.delete('placeholderColor')
    return this.declared.placeholderColor
  }

  /** A Page gives its text defaults to its content, whose own declarations win. */
  inheritText(style: ir.Style): void {
    for (const key of ['color', 'fontSize', 'fontWeight', 'fontFamily'] as const) {
      this.untaken.delete(key)
      if (style[key] === undefined && this.declared[key] !== undefined)
        Object.assign(style, {
          [key]: key === 'fontFamily' ? { ...this.declared[key] } : this.declared[key],
        })
    }
  }

  tabBar(): ir.TabBar {
    const bar: ir.TabBar = {}
    for (const key of [
      'tabBackgroundColor',
      'tabTextColor',
      'selectedTabTextColor',
      'tabTextFontSize',
    ] as const) {
      this.untaken.delete(key)
      if (this.declared[key] !== undefined) Object.assign(bar, { [key]: this.declared[key] })
    }
    return bar
  }

  /** The one style of an element that has no box of its own: what is drawn behind it. */
  background(): ir.Background | undefined {
    this.untaken.delete('backgroundColor')
    return this.declared.backgroundColor
  }

  /** The color it is drawn in, where it has one of its own that is no text color. */
  tint(): ir.Color | undefined {
    this.untaken.delete('tintColor')
    return this.declared.tintColor
  }

  /** Whether a style was declared, for an element that asks more of it than its box does. */
  declares(field: keyof Declared): boolean {
    return this.declared[field] !== undefined
  }

  /** Where the lines of its text stand. */
  textAlignment(): ir.Placement {
    this.untaken.delete('textAlignment')
    return this.declared.textAlignment ?? 'start'
  }

  /** Whether its text goes on to another line, which it does not do unless it is told to. */
  wraps(): boolean {
    this.untaken.delete('textWrap')
    return this.declared.textWrap ?? false
  }

  children(room: Room): ir.View[] {
    return this.nodes().flatMap((child) => this.place(child, room) ?? [])
  }

  /** The children as they were read, for a definition that gives each a room of its own. */
  nodes(): Node[] {
    this.readChildren = true
    return this.element.children
  }

  /** The root of a component that the app declares, as its template says it. */
  rootOf(component: string): Node | undefined {
    return this.reading.rootOf?.(component)
  }

  place(child: Node, room: Room): ir.View | undefined {
    return this.reading.resolve(child, room)
  }

  /** A child that is what its element would be without it: a root when the element is one. */
  stead(child: Node, room: Room, screenSlot: boolean | 'tab' = false): ir.View | undefined {
    return this.reading.resolve(child, room, this.isRoot, screenSlot)
  }

  finish(): void {
    const { attributes, events, model, children } = this.element
    const tag = this.element.written ?? this.element.tag
    const { diagnostics } = this.reading
    if (model && this.unread.has(model)) {
      diagnostics.push({
        code: 'unknown-attribute',
        message: `v-model is not supported on ${tag} yet`,
        span: model.span,
      })
    }
    for (const attribute of attributes.filter((attribute) => this.unread.has(attribute))) {
      diagnostics.push({
        code: 'unknown-attribute',
        message: `${attribute.written ?? attribute.name} is not supported on ${tag} yet`,
        span: attribute.span,
      })
    }
    for (const event of events.filter((event) => this.unread.has(event))) {
      diagnostics.push({
        code: 'unknown-event',
        message: `The ${event.name} event is not supported on ${tag} yet`,
        span: event.span,
      })
    }
    const [changes] = this.cases
    if (changes && !this.tookCases) {
      this.report({
        code: CODE,
        message: `${tag} looks the same whatever holds, for now: a class or a style with a condition is not supported on it`,
        span: changes.span,
      })
    }
    for (const field of this.untaken) {
      const { css, attribute } = propertyOf(field)
      const name = attributes.some((written) => written.name === attribute) ? attribute : css
      this.refuse(CODE, `${name} is not supported on ${tag} yet`)
    }
    const [child] = children
    if (child && !this.readChildren) {
      diagnostics.push({
        code: 'unexpected-children',
        message: `${tag} cannot have children`,
        span: child.span,
      })
    }
  }

  /**
   * How large the element is along an axis and where it stands. One that is given its size and
   * told to stretch cannot do both: it keeps its size and stands in the middle.
   */
  private along(axis: 'width' | 'height'): { extent?: ir.Extent; position?: ir.Placement } {
    const offer = this.reading.room[axis]
    const size = this.declared[axis]
    if (typeof offer === 'object' && 'over' in offer) return this.laidOver(axis, size)
    if (this.flexes) return this.flexed(axis, size)
    if (offer === 'flex' || (typeof offer === 'object' && 'stands' in offer)) {
      const stands = typeof offer === 'object' ? offer.stands : undefined
      if (size !== undefined || !stands) return { extent: size, position: placement(stands) }
      return stands === 'stretch' ? { extent: 'fill' } : { position: stands }
    }
    const { alignment, track } = AXES[axis]
    const told: Alignment =
      this.declared[alignment] ??
      (axis === 'width' && this.declared.maxWidth !== undefined ? 'start' : 'stretch')
    if (offer === 'content') return { extent: size }
    if (offer === 'room') {
      if (size !== undefined)
        return { extent: size, position: told === 'stretch' ? 'center' : told }
      return told === 'stretch' ? { extent: 'fill' } : { position: told }
    }
    if (size !== undefined || told !== 'stretch') {
      this.refuse(
        CODE,
        `${this.element.tag} takes the whole of its ${track} for now: ${axis} and ${alignment} are not supported in a ${track} that is * or a number of points`,
      )
    }
    return { extent: offer.size }
  }

  /**
   * As React Native has it: across what holds it, an element stretches unless it is told where to
   * stand or how large to be. Along it, it is as large as it needs unless it grows. The room of a
   * whole screen is a column of it.
   */
  private flexed(
    axis: 'width' | 'height',
    size: number | undefined,
  ): { extent?: ir.Extent; position?: ir.Placement } {
    const given = this.reading.room[axis]
    if (typeof given === 'object' && 'over' in given) return this.laidOver(axis, size)
    const offer =
      given === 'room' ? (axis === 'height' ? 'flex' : { stands: 'stretch' as const }) : given
    this.untaken.delete(AXES[axis].alignment)
    const { grows, whole, self } = this.flex
    if (offer === 'content') return { extent: size }
    if (whole.has(axis)) return { extent: 'fill' }
    if (offer === 'flex') {
      if (grows) return { extent: 'fill' }
      return { extent: size, position: given === 'room' ? 'start' : undefined }
    }
    if ('size' in offer) return { extent: size ?? offer.size }
    const stands = self ?? (this.declared.maxWidth !== undefined ? 'start' : offer.stands)
    const position = placement(stands)
    const isUsual = offer.hugs && position === placement(offer.stands)
    const placed = isUsual ? {} : { position }
    if (size !== undefined || this.measure(axis)) return { extent: size, ...placed }
    const isHeld = stands !== 'stretch' || (offer.hugs && !this.showsRoom())
    return isHeld ? placed : { extent: 'fill' }
  }

  /** Whether the room of a Text can be told from the text in it, which is free to wrap otherwise. */
  private showsRoom(): boolean {
    const { backgroundColor, textAlignment, boxShadow } = this.declared
    const isAside = textAlignment !== undefined && textAlignment !== 'start'
    return (
      this.element.tag !== 'Text' ||
      backgroundColor !== undefined ||
      boxShadow !== undefined ||
      isAside ||
      BORDERS.some((field) => field in this.declared) ||
      this.cases.some(({ declared }) => 'backgroundColor' in declared)
    )
  }

  /** What an element of React Native says of its place in the flexbox that holds it. */
  private get flex(): { grows: boolean; whole: Set<string>; self: Alignment | undefined } {
    return (this.flexing ??= {
      grows: this.boolean('grows') ?? false,
      whole: new Set((this.written('whole') ?? '').split(' ')),
      self: this.constant('alignSelf', ['start', 'center', 'end', 'stretch']),
    })
  }

  private take<T extends Attribute | Event>(from: T[], name: string): T | undefined {
    const found = from.find((candidate) => candidate.name === name)
    if (found) this.unread.delete(found)
    return found
  }
}
