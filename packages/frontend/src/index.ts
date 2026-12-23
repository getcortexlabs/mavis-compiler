import { readFileSync, statSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import {
  AuthoredFile,
  createProject,
  modulePaths,
  changingReads,
  narrowIntegers,
  reached,
  sharedArrays,
  staleReads,
  Refusal,
  declareShared,
  Models,
  Natives,
  SharedFunctions,
  Stores,
  recover,
  type Bindings,
  type ModulePaths,
  type Project,
  type SharedModel,
  type SharedSource,
} from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import {
  resolveView,
  sameRoom,
  SCREEN,
  type Given,
  type Placing,
  type Room,
  type Node,
  type Sheet,
} from '@getcortexlabs/mavis-compiler-ui'
import { qualifiedNames } from './homonyms.js'
import { componentsIn, misplacedSlots } from './slots.js'

export type Shown = Pick<ir.Component, 'name' | 'props' | 'events' | 'slots'> & {
  /** The props that hold a style for its root, which whoever shows it lays around it. */
  boxes?: readonly string[]
}
export type Imported = ReadonlyMap<string, Shown | undefined>

export interface Draft {
  declared: Omit<ir.Component, 'view'>
  root: Node
  /** The props that hold a style for its root, which whoever shows it lays around it. */
  boxes?: readonly string[]
  finish?(component: ir.Component): void
}

export interface Source {
  /** NativeScript fields and stored text truncate on whole UTF-16 pairs. */
  nativeScript?: boolean
  /** Statically resolved injection keys must be provided on every path to a consumer. */
  focus?: string
  provides?: ReadonlySet<string>
  needs?: ReadonlySet<string>
  modules?: ReadonlyMap<string, string>
  /** The components that it shows: the one a file is known by, or another that the file declares. */
  imports: { name: string; from: string; span: ir.Span; component?: string }[]
  text: string
  sheet: Sheet
  /** The routes that the component shows, which `router.push({ name })` opens by their names. */
  routes?: readonly { name?: string; path: string; modal?: ir.RouteModal }[]
  presentations?: readonly { path: string; modal: ir.RouteModal }[]
  routeBudgets?: Stores['routeBudgets']
  routeLimits?: ir.RouteLimits
  draft(
    name: string,
    project: Project,
    models: Models,
    imported: Imported,
    diagnostics: ir.Diagnostic[],
  ): Draft | undefined
}

export interface Adapter {
  /** What the component of a file is called, when it is not by the name of the file. */
  named?(path: string): string | undefined
  /** Whether the types that a file of components declares are for every component of the app. */
  shares?(path: string): boolean
  /** What the functions that components share read that is worked out before the app runs. */
  settles?(project: Project): Pick<Bindings, 'expression' | 'holds'>
  /** Told what the app is compiled for, before any of it is read. */
  targets?(platform: 'ios' | 'android' | undefined): void
  name: string
  modulePath(path: string): string
  unreadable: string
  options?: ts.CompilerOptions
  read(
    file: AuthoredFile,
    path: string,
    diagnostics: ir.Diagnostic[],
    paths: ModulePaths,
    theme?: ir.ThemeVariables,
    /** The component to read, when it is not the one the file is known by. */
    component?: string,
  ): Source | undefined
}

/** A component of a file: the one the file is known by, or another that the file declares. */
interface Wanted {
  path: string
  component?: string | undefined
}

const keyOf = ({ path, component }: Wanted) =>
  component === undefined ? path : `${path}#${component}`

/** One component of an app, with what was refused in it. */
interface Unit extends Wanted {
  key: string
  file: AuthoredFile
  name: string | undefined
  source: Source | undefined
  /** The components that its script shows, by the name it gives each. */
  imports: Map<string, Wanted>
  diagnostics: ir.Diagnostic[]
}

/** The files given and, from one to the next, every component that they import. */
function readApp(
  root: string,
  files: string[],
  adapter: Adapter,
  paths: ModulePaths,
  theme?: ir.ThemeVariables,
): Unit[] {
  const units = new Map<string, Unit>()
  const pending: Wanted[] = files.map((file) => ({ path: resolve(root, file) }))
  for (const wanted of pending) {
    if (units.has(keyOf(wanted))) continue
    const unit = readUnit(root, wanted, adapter, paths, theme)
    units.set(unit.key, unit)
    pending.push(...unit.imports.values())
  }
  const all = [...units.values()]
  refuseHomonyms(all)
  refuseCircles(all, units, paths)
  const parents = new Map<Unit, Unit[]>()
  for (const unit of all)
    for (const child of unit.imports.values()) {
      const next = units.get(keyOf(child))
      if (next) parents.set(next, [...(parents.get(next) ?? []), unit])
    }
  for (const unit of all)
    for (const key of unit.source?.needs ?? []) {
      const provided = (node: Unit, seen: Set<Unit>): boolean => {
        if (seen.has(node)) return false
        const owners = parents.get(node)
        return (
          !!owners?.length &&
          owners.every(
            (owner) =>
              owner.source?.provides?.has(key) || provided(owner, new Set([...seen, node])),
          )
        )
      }
      if (!provided(unit, new Set()))
        unit.diagnostics.push({
          code: 'unsupported-route',
          message: 'Page actions need a provider on every path to this component',
          span: unit.file.span(0, 0),
        })
    }
  // Native hosts choose a single presentation per route. Reject conflicting
  // options instead of silently using whichever caller we visited last.
  const routes = all.flatMap((unit) => unit.source?.routes ?? [])
  for (const unit of all)
    for (const { path, modal } of unit.source?.presentations ?? []) {
      const route = routes.find((r) => r.path === path)
      if (
        !route?.modal ||
        (Object.keys(route.modal).length && JSON.stringify(route.modal) !== JSON.stringify(modal))
      ) {
        unit.diagnostics.push({
          code: 'unsupported-route',
          message: 'Use the same modal options for every presentation of ' + path,
          span: unit.file.span(0, 0),
        })
      } else route.modal = modal
    }
  return all
}

/**
 * Where a component is, for telling it from another of its name: its file, or a place inside the
 * file for one that is not the component the file is known by.
 */
function placeOf(unit: Unit): string {
  const { path } = unit.file
  return unit.component === undefined
    ? path
    : `${path.replace(/\.[A-Za-z]+$/, '')}/${unit.component}`
}

function shownPath(root: string, path: string): string {
  return relative(root, path).split(sep).join('/')
}

function readUnit(
  root: string,
  wanted: Wanted,
  adapter: Adapter,
  paths: ModulePaths,
  theme?: ir.ThemeVariables,
): Unit {
  const { path, component } = wanted
  const file = new AuthoredFile(shownPath(root, path), readFileSync(path, 'utf8'))
  const diagnostics: ir.Diagnostic[] = []
  const name = recover(diagnostics, () => componentName(file, component ?? adapter.named?.(path)))
  const source = recover(diagnostics, () =>
    adapter.read(file, path, diagnostics, paths, theme, component),
  )
  const imports = new Map<string, Wanted>()
  for (const imported of source?.imports ?? []) {
    const from = paths.resolve(imported.from, path)
    if (from && statSync(from, { throwIfNoEntry: false })?.isFile()) {
      imports.set(imported.name, { path: from, component: imported.component })
    } else {
      diagnostics.push({
        code: 'missing-component',
        message: `${imported.from} was not found`,
        span: imported.span,
      })
    }
  }
  return { key: keyOf(wanted), path, component, file, name, source, imports, diagnostics }
}

/**
 * A component is known by its name, in the module and in what a target makes of it. Files that
 * share a name are told apart by their folders, and what still collides is refused.
 */
function refuseHomonyms(units: Unit[]): void {
  const named = units.flatMap((unit) =>
    unit.name === undefined ? [] : [{ unit, path: placeOf(unit), name: unit.name }],
  )
  const qualified = qualifiedNames(named)
  for (const { unit, path, name } of named) {
    const given = qualified.get(path)
    if (given !== undefined) {
      unit.name = given
      continue
    }
    const other = named.find((each) => each.unit !== unit && each.name === name)?.unit
    unit.diagnostics.push({
      code: 'duplicate-component',
      message: `${other?.file.path ?? 'Another file'} is already the component named ${name}`,
      span: unit.file.span(0, 0),
    })
  }
}

function refuseCircles(units: Unit[], byKey: ReadonlyMap<string, Unit>, paths: ModulePaths): void {
  const settled = new Set<Unit>()
  const visit = (unit: Unit, above: Unit[]): void => {
    if (settled.has(unit)) return
    for (const wanted of unit.imports.values()) {
      const imported = byKey.get(keyOf(wanted))
      if (!imported) continue
      if (imported !== unit && !above.includes(imported)) {
        visit(imported, [...above, unit])
        continue
      }
      const written = unit.source?.imports.find(
        ({ from, component }) =>
          paths.resolve(from, unit.path) === wanted.path && component === wanted.component,
      )
      unit.diagnostics.push({
        code: 'unsupported-import',
        message: 'Components that show each other in a circle are not supported yet',
        span: written?.span ?? unit.file.span(0, 0),
      })
    }
    settled.add(unit)
  }
  for (const unit of units) visit(unit, [])
}

/** A component as far as it could be lowered, and whether nothing was refused on the way. */
export interface Lowered {
  component: ir.Component
  /** False as well when a component that it shows was refused. */
  isWhole: boolean
}

export interface LoweredApp {
  components: Lowered[]
  /** The functions of the `.ts` files that components import. */
  functions: SharedFunctions
  /** The refs and computed values of `.ts` files, which every component shares. */
  stores: Stores
  /** The models of the files that the components import their types from. */
  shared: SharedModel[]
  natives: Natives
}

/**
 * Lowers every component after the ones it shows, since it is lowered against what they declare.
 * What shows a refused component is left out there without a word: the refusal is said already.
 */
function lowerApp(root: string, units: Unit[], adapter: Adapter, paths: ModulePaths): LoweredApp {
  const readable = (unit: Unit) => unit.source !== undefined && unit.diagnostics.length === 0
  const texts = new Map<string, string>()
  for (const unit of units) {
    const path = adapter.modulePath(unit.path)
    const text = unit.source && readable(unit) ? unit.source.text : adapter.unreadable
    if (texts.get(path) !== adapter.unreadable) texts.set(path, text)
  }
  const modules = Array.from(texts, ([path, text]) => ({ path, text }))
  const generated = new Map(units.flatMap((u) => [...(u.source?.modules ?? [])]))
  const project = createProject(
    [...modules, ...Array.from(generated, ([path, text]) => ({ path, text }))],
    { ...adapter.options, ...paths.options },
  )
  const models = new Models(project.checker)
  const natives = new Natives(root, project.checker, models)
  project.natives = natives
  const functions = new SharedFunctions(root, project.program, project.checker, models, natives)
  const stores = new Stores(root, project.program, project.checker, models, natives)
  functions.stores = stores
  functions.settled = adapter.settles?.(project)
  stores.shared = functions
  stores.nativeScript = units.some((unit) => unit.source?.nativeScript)
  stores.routes = units.flatMap((unit) => unit.source?.routes ?? [])
  stores.routeBudgets = units.find((unit) => unit.source?.routeBudgets)?.source?.routeBudgets
  stores.routeLimits = units.find((unit) => unit.source?.routeLimits)?.source?.routeLimits
  project.shared = functions
  project.stores = stores
  const written = new Set(modules.map(({ path }) => path))
  const sharing = new Set(
    units
      .filter((unit) => adapter.shares?.(unit.path))
      .map((unit) => adapter.modulePath(unit.path)),
  )
  const shared = declareShared(typeFiles(root, project, models, written, sharing))
  const byKey = new Map(units.map((unit) => [unit.key, unit]))
  const drafted = new Map<Unit, Drafted | undefined>()
  /** Every draft after the ones it shows. */
  const drafts: Drafted[] = []

  const draft = (unit: Unit): Drafted | undefined => {
    if (drafted.has(unit)) return drafted.get(unit)
    drafted.set(unit, undefined)
    const { name, source, diagnostics } = unit
    if (name === undefined || !source || !readable(unit)) return undefined
    const shows = [...unit.imports].map(([local, wanted]) => {
      const shown = byKey.get(keyOf(wanted))
      return [local, shown && draft(shown)] as const
    })
    const views = nativeViews(project, adapter.modulePath(unit.path), natives)
    const imported = new Map([
      ...shows.map(
        ([local, shown]) =>
          [
            local,
            shown?.isWhole
              ? { ...shown.declared, ...(shown.boxes && { boxes: shown.boxes }) }
              : undefined,
          ] as const,
      ),
      ...views,
    ])
    const found = recover(diagnostics, () =>
      source.draft(name, project, models, imported, diagnostics),
    )
    const isWhole =
      diagnostics.length === 0 &&
      shows.every(([, shown]) => shown?.isWhole) &&
      views.every(([, view]) => view)
    const kept = found && {
      ...found,
      unit,
      diagnostics,
      sheet: source.sheet,
      isWhole,
      shows: shows.map(([, shown]) => shown),
    }
    drafted.set(unit, kept)
    if (kept) drafts.push(kept)
    return kept
  }

  stores.shownAt = (path) => {
    const unit = byKey.get(path)
    if (!unit) return undefined
    const shown = drafted.get(unit)
    return shown?.isWhole ? shown.declared : null
  }
  for (const unit of units) draft(unit)
  const views = placeComponents(drafts, natives.all)
  // Catalogs may first be referenced by a later sibling, such as the page
  // owning a card preview. Resolve these images once the whole graph is typed.
  for (const [draft, component] of views)
    if (draft.unit.source?.nativeScript) {
      ir.visitViews([component.view], {
        view(v) {
          if (v.kind !== 'picture' || v.source.kind !== 'uri') return
          const value = v.source.value
          const paths = stores.catalogImages(value)
          if (paths?.length)
            v.source = { kind: 'assets', value, choices: paths.map((path) => ({ path })) }
        },
      })
    }
  for (const draft of drafts) {
    const focus = draft.unit.source?.focus
    if (!focus) continue
    const seen = new Set<Drafted>()
    const mark = (current: Drafted) => {
      const component = views.get(current)
      if (!component || seen.has(current)) return
      seen.add(current)
      ir.visitViews([component.view], {
        view(view) {
          if ('access' in view && view.access?.identifier === focus)
            view.access.navigationFocus = true
        },
      })
      for (const child of current.shows) if (child) mark(child)
    }
    mark(draft)
  }
  functions.connectRoutes(views.values())
  for (const each of drafts) {
    const component = views.get(each)
    if (!component) continue
    const { functions: copies, clashes } = functions.reachedFrom(component)
    component.functions.push(...copies)
    for (const name of clashes) {
      each.unit.diagnostics.push({
        code: 'duplicate-function',
        message: `${name} is a function of this component and of a .ts file it imports: rename one`,
        span: component.span,
      })
    }
  }
  const whole = new Set<Drafted>()
  for (const each of drafts) {
    const component = views.get(each)
    if (component) each.finish?.(component)
    const isWhole =
      each.unit.diagnostics.length === 0 && each.shows.every((shown) => shown && whole.has(shown))
    if (isWhole) whole.add(each)
  }
  const lowered = new Map(
    drafts.flatMap((each) => {
      const component = views.get(each)
      return component ? [[each.unit, { component, isWhole: whole.has(each) }] as const] : []
    }),
  )
  return {
    components: units.flatMap((unit) => lowered.get(unit) ?? []),
    shared: [
      ...shared,
      ...models.instantiated,
      ...stores.frameModels.map((model) => ({ model, diagnostics: [] })),
    ],
    natives,
    functions,
    stores,
  }
}

/** The native views that a component imports, by the name it gives each. None for a refused one. */
function nativeViews(
  project: Project,
  path: string,
  natives: Natives,
): [string, Shown | undefined][] {
  const source = project.program.getSourceFile(path)
  if (!source) return []
  return source.statements.flatMap((statement) => {
    const bindings = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) return []
    return bindings.elements.flatMap((element): [string, Shown | undefined][] => {
      if (element.isTypeOnly) return []
      const native = natives.of(element.name)
      if (native === null) return [[element.name.text, undefined]]
      if (native?.kind !== 'view') return []
      const { name, props, events, slots } = native
      return [[element.name.text, { name, props, events, ...(slots && { slots }) }]]
    })
  })
}

interface Drafted extends LayoutDraft {
  unit: Unit
  /** Whether nothing was refused in it or in what it shows, as far as its script and template go. */
  isWhole: boolean
  shows: (Drafted | undefined)[]
}

export interface LayoutDraft extends Draft {
  sheet: Sheet
  diagnostics: ir.Diagnostic[]
}

/** Where a component is shown, and what it is offered there. */
interface Placement {
  screenSlot: boolean | 'tab'
  room: Room
  span: ir.Span
  diagnostics: ir.Diagnostic[]
}

/** What a component that is shown is given for a slot, until the room of the slot is known. */
interface Waiting<T> {
  owner: T
  component: string
  given: Given
  into: ir.View[]
}

/**
 * Gives the tags of every component their meaning, after those of the components that show it:
 * its views are laid out for the room they have there. A component that nothing shows is a
 * screen. What a component is given for a slot is laid out in the room that the slot has, once
 * that is known, so a component shown in it is placed after that.
 */
/**
 * What a slot of a native view is given is laid out as the children of a column are: across its
 * width and as tall as it needs. The native code places it.
 */
const NATIVE_SLOT: Room = { width: 'room', height: 'content' }

export function placeComponents<T extends LayoutDraft>(
  drafts: T[],
  natives: readonly ir.Native[] = [],
): Map<T, ir.Component> {
  const byName = new Map(drafts.map((draft) => [draft.declared.name, draft]))
  const shown = new Map<string, Placement[]>()
  const views = new Map<T, ir.Component>()
  const placed = new Set<T>()
  const waiting: Waiting<T>[] = []
  const slotRooms = new Map<string, Map<string, { room: Room; span: ir.Span }>>()
  for (const native of natives) {
    if (native.kind !== 'view' || !native.slots) continue
    const rooms = native.slots.map(({ name, span }) => [name, { room: NATIVE_SLOT, span }] as const)
    slotRooms.set(native.name, new Map(rooms))
  }

  const fill = ({ owner, given, into }: Waiting<T>, room: Room) => {
    for (const child of given.children) {
      const view = resolveView(child, placing(owner, room, false))
      if (view) into.push(view)
    }
  }

  const placing = (owner: T, room: Room, isRoot: boolean): Placing => ({
    diagnostics: owner.diagnostics,
    sheet: owner.sheet,
    room,
    isRoot,
    rootOf: (component) => byName.get(component)?.root,
    shows({ component, span }, room, screenSlot) {
      shown.set(component, [
        ...(shown.get(component) ?? []),
        { room, span, diagnostics: owner.diagnostics, screenSlot },
      ])
    },
    gives(component, given, into) {
      const known = slotRooms.get(component)?.get(given.slot)
      const next = { owner, component, given, into }
      if (known) fill(next, known.room)
      else waiting.push(next)
    },
    places(slot, room) {
      const name = owner.declared.name
      const rooms = slotRooms.get(name) ?? new Map<string, { room: Room; span: ir.Span }>()
      slotRooms.set(name, rooms)
      const first = rooms.get(slot.name)
      if (first) {
        if (!sameRoom(first.room, room)) owner.diagnostics.push(slotElsewhere(slot, first.span))
        return
      }
      rooms.set(slot.name, { room, span: slot.span })
      const ready = waiting.filter(
        (each) => each.component === name && each.given.slot === slot.name,
      )
      for (const each of ready) waiting.splice(waiting.indexOf(each), 1)
      for (const each of ready) fill(each, room)
    },
  })

  const place = (each: T) => {
    placed.add(each)
    const [first, ...others] = shown.get(each.declared.name) ?? []
    const sized =
      each.root.kind === 'element' &&
      each.root.written &&
      each.root.attributes.some((a) => a.name === 'width' && a.value.type.kind === 'optional')
    const covers =
      each.root.kind === 'element' && each.root.flexes === true && each.root.tag === 'cover'
    for (const other of others) {
      if (
        first &&
        !covers &&
        !sameRoom(first.room, other.room) &&
        !(
          sized &&
          [first.room, other.room].every(
            (r) => typeof r.width === 'string' && typeof r.height === 'string',
          )
        )
      )
        other.diagnostics.push(elsewhere(each, first, other))
    }
    const view = resolveView(
      each.root,
      placing(
        each,
        covers
          ? SCREEN
          : sized && others.length
            ? { width: 'room', height: 'content' }
            : (first?.room ?? SCREEN),
        true,
      ),
    )
    const component = view && { ...each.declared, view }
    if (component) views.set(each, component)
    const kind = component?.view.kind
    if (!kind) return
    for (const inside of first ? [first, ...others] : []) {
      if (inside.screenSlot === 'tab') {
        if (kind !== 'navigation' && kind !== 'screen')
          inside.diagnostics.push({
            code: 'unsupported-page',
            message: 'A Tab component must have a Navigation or Screen root',
            span: inside.span,
          })
        continue
      }
      if (
        inside.screenSlot
          ? kind === 'screen'
          : kind !== 'screen' && kind !== 'navigation' && kind !== 'tabs'
      )
        continue
      inside.diagnostics.push({
        code: 'unsupported-page',
        message: inside.screenSlot
          ? `${each.declared.name} must have Screen as its root to appear in Navigation or Sheet`
          : kind === 'screen'
            ? `${each.declared.name} owns a screen. Show it directly in Navigation or Sheet`
            : `${each.declared.name} owns a Navigation stack and must be shown as an app root`,
        span: inside.span,
      })
    }
  }

  const showers = new Map<T, T[]>()
  for (const draft of drafts) {
    for (const name of new Set(componentsIn([draft.root]))) {
      const other = byName.get(name)
      if (other && other !== draft) showers.set(other, [...(showers.get(other) ?? []), draft])
    }
  }
  const isReady = (draft: T) =>
    (showers.get(draft) ?? []).every((other) => placed.has(other)) &&
    !waiting.some(({ given }) => componentsIn(given.children).includes(draft.declared.name))
  const queue = drafts.toReversed()
  for (let next = queue.find(isReady); next; next = queue.find(isReady)) {
    queue.splice(queue.indexOf(next), 1)
    place(next)
  }
  const reaches = (names: string[], target: string, seen = new Set<string>()): boolean =>
    names.some((name) => {
      if (name === target) return true
      if (seen.has(name)) return false
      seen.add(name)
      const draft = byName.get(name)
      return draft !== undefined && reaches(componentsIn([draft.root]), target, seen)
    })
  const circular = waiting.filter(({ component, given }) =>
    reaches(componentsIn(given.children), component),
  )
  for (const { owner, component, given } of circular) {
    owner.diagnostics.push({
      code: 'unsupported-slot',
      message: `What is given to ${component} here shows ${component} again, which is not supported yet`,
      span: given.span,
    })
  }
  for (const each of queue) place(each)
  for (const { owner, component, given } of waiting) {
    if (circular.some((each) => each.given === given)) continue
    if (byName.get(component)?.diagnostics.length) continue
    owner.diagnostics.push({
      code: 'unsupported-slot',
      message: `${component} has no ${given.slot} slot where what is given to it can be laid out`,
      span: given.span,
    })
  }
  for (const [each, component] of views) misplacedSlots(component, each.diagnostics)
  return views
}

function slotElsewhere({ name, span }: ir.Slot, first: ir.Span): ir.Diagnostic {
  return {
    code: 'unsupported-slot',
    message: `The ${name} slot is laid out for the room it has at ${first.file}:${first.start.line}:${first.start.column}, and it has another here: a slot is shown in one kind of place for now`,
    span,
  }
}

function elsewhere({ declared }: LayoutDraft, first: Placement, other: Placement): ir.Diagnostic {
  const { file, start } = first.span
  return {
    code: 'unsupported-layout',
    message: `${declared.name} is laid out for the room it has at ${file}:${start.line}:${start.column}, and it has another here: a component is shown in one kind of place for now`,
    span: other.span,
  }
}

/**
 * The files of the app that TypeScript read on its way from the components and that are not one
 * of them: where they import their types from.
 */
function typeFiles(
  root: string,
  { program, checker }: Project,
  models: Models,
  components: ReadonlySet<string>,
  sharing: ReadonlySet<string>,
): SharedSource[] {
  return program
    .getSourceFiles()
    .filter(
      (source) =>
        !source.isDeclarationFile &&
        (!components.has(source.fileName) || sharing.has(source.fileName)) &&
        !program.isSourceFileFromExternalLibrary(source),
    )
    .map((source): SharedSource => {
      const file = new AuthoredFile(shownPath(root, source.fileName), source.text)
      const span = (node: ts.Node) => file.span(node.getStart(), node.getEnd())
      const typing = { checker, models, span }
      return sharing.has(source.fileName) ? [source, typing, componentName(file)] : [source, typing]
    })
}

/** A native is named in the generated code as a component is, so no component may share its name. */
function homonyms(natives: ir.Native[], components: ir.Component[]): ir.Diagnostic[] {
  const named = new Map(components.map((component) => [component.name, component]))
  return natives.flatMap((native) => {
    const component = named.get(native.name)
    if (!component) return []
    return [
      {
        code: 'duplicate-component',
        message: `${component.span.file} is already the component named ${native.name}`,
        span: native.span,
      },
    ]
  })
}

function componentName(file: AuthoredFile, given?: string): string {
  const base = given ?? file.path.slice(file.path.lastIndexOf('/') + 1).replace(/\.(vue|tsx)$/, '')
  const name = base
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
  if (/^[A-Z]/.test(name)) return name
  throw new Refusal({
    code: 'unsupported-name',
    message: `${base} cannot name a component: it has to start with a letter`,
    span: file.span(0, 0),
  })
}

export function componentFrontend(adapter: Adapter): ir.Frontend {
  return {
    name: adapter.name,
    lower({ root, files, theme, platform }) {
      adapter.targets?.(platform)
      const paths = modulePaths(resolve(root, files[0] ?? '.'))
      const units = readApp(root, files, adapter, paths, theme)
      const {
        components: lowered,
        shared,
        natives,
        functions,
        stores,
      } = lowerApp(root, units, adapter, paths)
      const all = lowered.map(({ component }) => component)
      const kept = stores.all
      const used = reached(shared, [...all, ...kept.map(ir.storeComponent)])
      const found = [
        ...sharedArrays(all),
        ...all.flatMap((component) => [...changingReads(component), ...staleReads(component)]),
      ]
      const diagnostics = [
        ...units.flatMap((unit) =>
          [...unit.diagnostics, ...found.filter(({ span }) => span.file === unit.file.path)].sort(
            ir.byPosition,
          ),
        ),
        ...used.flatMap((model) => model.diagnostics).sort(ir.byPosition),
        ...[...natives.diagnostics, ...homonyms(natives.all, all)].sort(ir.byPosition),
        ...functions.diagnostics.sort(ir.byPosition),
        ...stores.diagnostics.sort(ir.byPosition),
        ...clashes(kept, all, used),
      ]
      const seen = new Set<string>()
      const unique = diagnostics.filter(({ code, message, span }) => {
        const key = `${span.file}:${span.start.line}:${span.start.column}:${code}:${message}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      const refused = new Set(unique.map(({ span }) => span.file))
      const components = lowered.flatMap(({ component, isWhole }) =>
        isWhole && !refused.has(component.span.file) ? [component] : [],
      )
      const models = used.flatMap((model) => (model.diagnostics.length > 0 ? [] : [model.model]))
      // A routed page and its domain model often share a file stem. Keep the
      // model's public name and use a fresh native name for the page and its uses.
      const pages = new Set(stores.routes.filter((r) => r.native && r.file).map((r) => r.file))
      if (pages.size) {
        const reserved = new Set([...all, ...models, ...kept, ...natives.all].map((c) => c.name))
        const renamed = new Map<string, string>()
        for (const c of components) {
          if (!pages.has(resolve(root, c.span.file)) || !models.some((m) => m.name === c.name))
            continue
          const base = c.name + 'Page'
          let name = base
          for (let n = 2; reserved.has(name); n++) name = base + n
          reserved.add(name)
          renamed.set(c.name, name)
          c.name = name
        }
        if (renamed.size)
          for (const c of components)
            ir.visit(c, {
              view(node) {
                if (node.kind === 'instance')
                  node.component = renamed.get(node.component) ?? node.component
              },
            })
      }
      const reachedNatives = natives.all
      const requirements = natives.requirements
      return {
        module: {
          version: ir.IR_VERSION,
          ...narrowIntegers({
            models,
            components,
            ...(kept.length > 0 && { stores: kept }),
          }),
          ...(reachedNatives.length > 0 && { natives: reachedNatives }),
          ...(requirements.length > 0 && { requirements }),
        },
        diagnostics: unique,
      }
    },
  }
}

/** A store is a type of each target, so it is named like no component and no model. */
function clashes(
  stores: ir.Store[],
  components: ir.Component[],
  models: SharedModel[],
): ir.Diagnostic[] {
  const taken = new Set([
    ...components.map(({ name }) => name),
    ...models.map(({ model }) => model.name),
  ])
  return stores
    .filter(({ name }) => taken.has(name))
    .map(({ name, span }) => ({
      code: 'duplicate-store',
      message: `${name} is the name of this file's store and of a component or a model: rename one`,
      span,
    }))
}
export * from './router.js'
