import { basename, relative, sep } from 'node:path'
import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { intentCounter } from './intent.js'
import { staticData } from './constants.js'
import type { SharedFunctions } from './functions.js'
import { AuthoredFile } from './origin.js'
import { recover } from './refusal.js'
import { storedInitial } from './storage.js'
import { declaredSymbol, scriptDeclaration } from './symbols.js'
import { refuse, type Context } from './lower/context.js'
import { settingsMethod, watchSetting } from './lower/settings.js'
import { lowerExpression } from './lower/expression.js'

/** The store of the path of the Frame of a NativeScript app, and the model of each of its screens. */
export const FRAME_STORE = 'FrameStore'
export const FRAME_ROUTE = 'FrameRoute'
/** The store of what ApplicationSettings of NativeScript keeps on the device, a state for each key. */
export const SETTINGS_STORE = 'SettingsStore'

/** What a component that is shown is known by, as a screen opened in a Frame is. */
export type Shown = Pick<ir.Component, 'name' | 'props'>

/** The modules that give what Vue gives: Vue, and nativescript-vue, which hands Vue on. */
export const VUE_MODULES: ReadonlySet<string> = new Set(['vue', 'nativescript-vue'])
import { getterResult } from './lower/getter.js'
import type { Models } from './lower/models.js'
import { conform, lowerType } from './lower/type.js'
import type { Natives } from './native.js'

/** A ref or a computed value of a store, as every component reads it. */
export type Kept = ir.StateReference | ir.ComputedReference

const STORE =
  'A .ts file that holds state declares refs, computed values, functions and types, for now'
const SETUP_STORE =
  "A Pinia store is one defineStore with an id, written as a setup store, as in defineStore('cart', () => { const items = ref([]); return { items } }), or as an options store, as in defineStore('cart', { state: () => ({ items: [] }) })"
const OPTIONS_STORE =
  'An options store takes state, a function that returns an object, getters that take the state and only return an expression, and actions written as methods, for now'

/** The function of `defineStore(id, () => { … })` that declares a Pinia store. */
type Setup = (ts.ArrowFunction | ts.FunctionExpression) & { body: ts.Block }

/** The object of `defineStore(id, { state, getters, actions })` that declares a Pinia store. */
type Options = ts.ObjectLiteralExpression

/** A Pinia store, as a setup store or as an options store declares it. */
export type Definition = Setup | Options

/** A getter of an options store, `total: (state) => …` or `total(): number { return … }`. */
type Getter = ts.PropertyAssignment | ts.MethodDeclaration

/** What an options store declares: its state, its getters and its actions. */
interface Parts {
  state: ts.PropertyAssignment[]
  getters: Getter[]
  actions: ts.MethodDeclaration[]
  refused: ts.Node[]
}

/**
 * The refs and computed values that `.ts` files declare at their top, which every component that
 * imports them shares. A file is read once, the first time a component reads one of them, and it
 * is one store, named after the file.
 */
export class Stores {
  readonly diagnostics: ir.Diagnostic[] = []
  private readonly tokens = new Map<ts.Declaration, ir.StateReference>()
  private readonly tokenGetters = new Map<ts.Declaration, ir.ComputedReference>()

  /** A fresh, empty object used solely for its identity, e.g. the lifetime of a session. */
  token(node: ts.Expression): ir.StateReference | undefined {
    if (!ts.isIdentifier(node)) return
    const declaration = scriptDeclaration(node, this.checker)
    return declaration && this.tokens.get(declaration)
  }

  tokenGetter(node: ts.Expression): ir.ComputedReference | undefined {
    if (!ts.isIdentifier(node)) return
    const declaration = scriptDeclaration(node, this.checker)
    return declaration && this.tokenGetters.get(declaration)
  }

  private readonly constants = new Map<ts.VariableDeclaration, ir.ComputedReference | undefined>()
  private readonly data = new Map<ts.SourceFile, ir.Store>()

  /** Keep static data separate from the store it seeds, so a helper can consult it before
   * the first ref has been constructed. A computed reference prevents reassigning a const. */
  private constant(declaration: ts.VariableDeclaration): ir.ComputedReference | undefined {
    if (this.constants.has(declaration)) return this.constants.get(declaration)
    const file = declaration.getSourceFile()
    if (
      file.isDeclarationFile ||
      !/\.m?ts$/.test(file.fileName) ||
      file.fileName.includes('/node_modules/')
    )
      return
    const name = storeName(file.fileName) + 'Data'
    const state = staticData(declaration, this.context(file), name)
    if (!state) {
      this.constants.set(declaration, undefined)
      return
    }
    let data = this.data.get(file)
    if (!data) {
      data = { name, span: state.span, state: [], computed: [] }
      this.data.set(file, data)
      this.adopt(data)
    }
    data.state.push(state)
    const held: ir.ComputedReference = {
      kind: 'computed',
      store: name,
      name: state.name,
      type: state.type,
    }
    this.constants.set(declaration, held)
    return held
  }

  /** The helpers called by initial values and getters. */
  shared: SharedFunctions | undefined
  /** The routes of vue-router, which `router.push({ name, params })` opens by their names. */
  pageState?: ir.Span
  routeRestore?: { target: ir.StateReference; maxAge: number }
  routeLinks?: ir.RouteLinks
  routeBudgets?: { preload?: ir.PreloadBudget; preloadData?: ir.PreloadBudget }
  routeIntent?: { value: ir.RouteIntent; span: ir.Span }
  routeHistory?: ir.Span
  routeLimits?: ir.RouteLimits
  afterNavigation?: NonNullable<ir.Store['routeHooks']>['writes']
  routerGuard?: { allowed: Kept; redirect: string; query?: string }
  nativeScript = false
  routes: readonly {
    file?: string
    loader?: ir.RouteCatalog
    name?: string
    path: string
    hideTabBar?: boolean
    modal?: ir.RouteModal
    protected?: boolean
    parent?: string
    native?: boolean
  }[] = []
  private readonly files = new Map<ts.SourceFile, ir.Store | null>()
  private readonly kept = new Map<ts.Declaration, Kept>()
  private readonly options = new Map<Options, Parts>()
  private readonly named = new Map<string, ts.SourceFile>()
  private readonly lowering = new Set<ts.SourceFile>()
  private readonly adopted: ir.Store[] = []
  /**
   * The component in each file that has been read, which `$navigateTo` opens by its import: null
   * when the file is refused, which says why itself.
   */
  shownAt: (path: string) => Shown | null | undefined = () => undefined
  /** The screens that `$navigateTo` opens in the Frame, with the field of the route for each prop. */
  readonly frameScreens = new Map<string, { shown: Shown; fields: Map<string, string> }>()
  private frameModel: ir.Model | undefined
  private readonly frameRoutes: ir.ObjectLiteral[] = []

  constructor(
    private readonly root: string,
    private readonly program: ts.Program,
    private readonly checker: ts.TypeChecker,
    private readonly models: Models,
    private readonly natives: Natives | undefined,
  ) {}

  /**
   * What a name stands for when it is a ref or a computed value of a store: null when the store
   * is refused, and undefined when the name is not one of a store.
   */
  of(node: ts.Node, evenRefused = false): Kept | null | undefined {
    const declaration = declaredSymbol(node, this.checker)?.valueDeclaration
    return declaration && this.declared(declaration, evenRefused)
  }

  /**
   * `items.value`, which reads a ref or a computed value of a store, and `cart.items`, which reads
   * one of a Pinia store.
   */
  read(node: ts.Node): Kept | null | undefined {
    if (ts.isCallExpression(node) && !node.arguments.length)
      return this.tokenGetter(node.expression)
    if (ts.isIdentifier(node)) {
      const decl = scriptDeclaration(node, this.checker)
      if (
        decl &&
        ts.isVariableDeclaration(decl) &&
        decl.initializer &&
        ts.isSourceFile(decl.parent.parent.parent)
      )
        return this.tokens.get(decl) ?? this.constant(decl)
    }
    if (!ts.isPropertyAccessExpression(node)) return undefined
    if (node.name.text === 'value') return this.of(node.expression)
    const member = this.member(node)
    return member && this.declared(member)
  }

  /** `useCartStore`, the function that gives a Pinia store, when a node names one. */
  hook(node: ts.Node): Definition | undefined {
    const declaration = declaredSymbol(node, this.checker)?.valueDeclaration
    return declaration && ts.isVariableDeclaration(declaration)
      ? this.definitionOf(declaration)
      : undefined
  }

  /**
   * The Pinia store that a node holds: `cart` after `const cart = useCartStore()`, `this` in a
   * getter or an action of an options store, the state that a getter takes, and the state that
   * `$patch` gives to its function.
   */
  instance(node: ts.Node): Definition | undefined {
    if (node.kind === ts.SyntaxKind.ThisKeyword) return this.ownerOf(thisContainer(node))
    if (ts.isCallExpression(node))
      return node.arguments.length === 0 ? this.hook(node.expression) : undefined
    if (!ts.isIdentifier(node)) return undefined
    const declaration = scriptDeclaration(node, this.checker)
    if (declaration && ts.isParameter(declaration)) return this.stateGiven(declaration)
    const call = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
    return call && ts.isCallExpression(call) && call.arguments.length === 0
      ? this.hook(call.expression)
      : undefined
  }

  /** Whether a store is an options store, whose `$reset` gives each state its first value. */
  isOptions(definition: Definition): definition is Options {
    return ts.isObjectLiteralExpression(definition)
  }

  /** Whether a method is an action of an options store, which components call as a function. */
  isAction(node: ts.Node): node is ts.MethodDeclaration {
    const owner = ts.isMethodDeclaration(node) ? this.ownerOf(node) : undefined
    return owner !== undefined && this.parts(owner).actions.includes(node as ts.MethodDeclaration)
  }

  /**
   * Each state of a store with its first value, as `$reset` gives it back: null when the store
   * is refused.
   */
  initials(definition: Definition): ir.State[] | null {
    const source = definition.getSourceFile()
    if (!this.files.has(source)) this.lower(source)
    const store = this.files.get(source)
    return store ? store.state.map((state) => structuredClone(state)) : null
  }

  /** The name of the store that a Pinia store becomes. */
  nameOf(definition: Definition): string {
    const id = (definition.parent as ts.CallExpression).arguments[0]
    return storeName(
      id && ts.isStringLiteralLike(id) ? id.text : definition.getSourceFile().fileName,
    )
  }

  /** The store that a parameter holds: the state of a getter, or of the function of `$patch`. */
  private stateGiven(parameter: ts.ParameterDeclaration): Definition | undefined {
    const holder = parameter.parent
    if (holder.parameters[0] !== parameter) return undefined
    const owner = this.ownerOf(holder)
    if (owner && this.parts(owner).getters.some((getter) => functionOf(getter) === holder))
      return owner
    const call = holder.parent
    const isPatch =
      (ts.isArrowFunction(holder) || ts.isFunctionExpression(holder)) &&
      ts.isCallExpression(call) &&
      call.arguments[0] === holder &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === '$patch'
    return isPatch ? this.instance(call.expression.expression) : undefined
  }

  /** The options store that a getter or an action belongs to, from the function it is written as. */
  private ownerOf(node: ts.Node | undefined): Options | undefined {
    const member =
      node && ts.isMethodDeclaration(node)
        ? node
        : node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
          ? node.parent
          : undefined
    const group = member?.parent
    const named = group && ts.isObjectLiteralExpression(group) ? group.parent : undefined
    const holder =
      named &&
      ts.isPropertyAssignment(named) &&
      ts.isIdentifier(named.name) &&
      (named.name.text === 'getters' || named.name.text === 'actions')
        ? named.parent
        : undefined
    return holder && ts.isObjectLiteralExpression(holder) && this.isDefined(holder)
      ? holder
      : undefined
  }

  /** Whether an object is the one that `defineStore(id, { … })` of Pinia is given. */
  private isDefined(node: ts.ObjectLiteralExpression): boolean {
    const call = node.parent
    return (
      ts.isCallExpression(call) &&
      call.arguments[1] === node &&
      this.imported(call.expression, 'pinia') === 'defineStore'
    )
  }

  /** The state, the getters and the actions of an options store, and what of it is refused. */
  private parts(options: Options): Parts {
    const known = this.options.get(options)
    if (known) return known
    const parts: Parts = { state: [], getters: [], actions: [], refused: [] }
    for (const property of options.properties) {
      const key = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
      const group =
        ts.isPropertyAssignment(property) && ts.isObjectLiteralExpression(property.initializer)
          ? property.initializer.properties
          : undefined
      if (key === 'state') {
        const fields = stateObject(property)?.properties
        if (!fields) parts.refused.push(property)
        for (const field of fields ?? []) {
          if (ts.isPropertyAssignment(field) && hasName(field)) parts.state.push(field)
          else parts.refused.push(field)
        }
      } else if (key === 'getters' && group) {
        for (const getter of group) {
          const isGetter =
            hasName(getter) &&
            (ts.isMethodDeclaration(getter) ||
              (ts.isPropertyAssignment(getter) &&
                (ts.isArrowFunction(getter.initializer) ||
                  ts.isFunctionExpression(getter.initializer))))
          if (isGetter) parts.getters.push(getter as Getter)
          else parts.refused.push(getter)
        }
      } else if (key === 'actions' && group) {
        for (const action of group) {
          if (ts.isMethodDeclaration(action) && hasName(action)) parts.actions.push(action)
          else parts.refused.push(action)
        }
      } else {
        parts.refused.push(property)
      }
    }
    this.options.set(options, parts)
    return parts
  }

  /** What `cart.items` or `cart.add` names: a ref, a computed value or a function of the store. */
  member(node: ts.PropertyAccessExpression): ts.Declaration | undefined {
    const definition = this.instance(node.expression)
    return definition && this.given(definition).get(node.name.text)
  }

  /** A ref or a computed value that a Pinia store gives under a name, as `storeToRefs` gives it. */
  givenRef(definition: Definition, name: string): Kept | null | undefined {
    const declaration = this.given(definition).get(name)
    return declaration && this.declared(declaration)
  }

  /** The path of vue-router, a store of its own that the app shows the screens of. */
  readonly routerViews = new Map<
    string,
    { name: string; path: ir.StateReference; reset: boolean; initial: string }
  >()

  routing(span: ir.Span, name = 'path', initial?: string): ir.StateReference {
    const type: ir.ArrayType = { kind: 'array', element: { kind: 'string' } }
    const store = this.routerStore(span)
    if (!store.state.some((s) => s.name === name))
      store.state.push({
        name,
        type,
        initial: { kind: 'array', elements: initial ? [ir.text(initial)] : [], type },
        span,
      })
    return { kind: 'state', name, store: ir.ROUTER_STORE, type }
  }

  routerStore(span: ir.Span): ir.Store {
    let store = this.adopted.find((s) => s.name === ir.ROUTER_STORE)
    if (!store) {
      store = { name: ir.ROUTER_STORE, state: [], computed: [], span }
      this.adopted.push(store)
    }
    return store
  }

  /**
   * What ApplicationSettings keeps under a key, kept on the device: missing until it is set, of
   * the type that the gets and sets of the key give it.
   */
  setting(key: string, type: ir.Type, span: ir.Span): ir.StateReference {
    let store = this.adopted.find(({ name }) => name === SETTINGS_STORE)
    if (!store) {
      store = { name: SETTINGS_STORE, state: [], computed: [], span }
      this.adopted.push(store)
    }
    const kept: ir.Type = { kind: 'optional', of: type }
    let state = store.state.find((each) => each.storageKey === key)
    if (!state) {
      const words = key.split(/[^A-Za-z0-9]+/).filter(Boolean)
      const joined = words
        .map((word, at) => (at === 0 ? word : word[0]!.toUpperCase() + word.slice(1)))
        .join('')
      const base = /^[A-Za-z_]/.test(joined) ? joined : `setting${joined}`
      let name = base
      for (let n = 2; store.state.some((each) => each.name === name); n++) name = `${base}${n}`
      state = { storageKey: key, name, type: kept, initial: { kind: 'nothing', type: kept }, span }
      store.state.push(state)
    }
    return { kind: 'state', name: state.name, store: SETTINGS_STORE, type: kept }
  }

  /** The path of the Frame of a NativeScript app: the screens opened over its first one. */
  frame(span: ir.Span): ir.StateReference {
    const route: ir.Type = { kind: 'object', name: FRAME_ROUTE }
    const type: ir.Type = { kind: 'array', element: route }
    if (!this.frameModel) {
      this.frameModel = {
        name: FRAME_ROUTE,
        fields: [{ name: 'screen', type: { kind: 'string' } }],
        span,
      }
      this.adopted.push({
        name: FRAME_STORE,
        state: [{ name: 'path', type, initial: { kind: 'array', elements: [], type }, span }],
        computed: [],
        span,
      })
    }
    return { kind: 'state', name: 'path', store: FRAME_STORE, type }
  }

  /** The route that opens a screen with its props, as `$navigateTo(Detail, { props })` does. */
  frameRoute(
    shown: Shown,
    given: ReadonlyMap<string, ir.Expression>,
    span: ir.Span,
  ): ir.ObjectLiteral {
    this.frame(span)
    const known = this.frameScreens.get(shown.name)
    const fields = known?.fields ?? new Map<string, string>()
    if (!known) {
      this.frameScreens.set(shown.name, { shown, fields })
      for (const prop of shown.props) {
        const field = `${shown.name[0]!.toLowerCase()}${shown.name.slice(1)}${prop.name[0]!.toUpperCase()}${prop.name.slice(1)}`
        fields.set(prop.name, field)
        const type: ir.Type =
          prop.type.kind === 'optional' ? prop.type : { kind: 'optional', of: prop.type }
        this.frameModel!.fields.push({ name: field, type })
      }
    }
    const route: ir.ObjectLiteral = {
      kind: 'object',
      fields: [
        { name: 'screen', value: ir.text(shown.name) },
        ...[...given].map(([prop, value]) => ({ name: fields.get(prop)!, value })),
      ],
      type: { kind: 'object', name: FRAME_ROUTE },
    }
    this.frameRoutes.push(route)
    return route
  }

  /** The model of the routes of the Frame, once every screen it opens is known. */
  get frameModels(): ir.Model[] {
    const model = this.frameModel
    if (!model) return []
    for (const route of this.frameRoutes) {
      const given = new Map(route.fields.map((field) => [field.name, field.value]))
      route.fields = model.fields.map(({ name, type }) => ({
        name,
        value: given.get(name) ?? { kind: 'nothing', type: type as ir.OptionalType },
      }))
    }
    return [model]
  }

  /** Whether a name holds the router, as `router` does after `const router = useRouter()`. */
  isRouter(node: ts.Node): boolean {
    return ['useRouter', 'createRouter'].includes(this.routerCall(node) ?? '')
  }

  /** `useRouter` or `useRoute` of vue-router, when a name holds what one gave. */
  routerCall(node: ts.Node): string | undefined {
    if (!ts.isIdentifier(node)) return undefined
    const declaration = scriptDeclaration(node, this.checker)
    const call = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
    if (!call || !ts.isCallExpression(call)) return
    const ns = this.imported(call.expression, 'vue-router-ns')
    if (
      ns === 'createRouter' &&
      call.arguments.length === 1 &&
      /[\/]router(?:[\/]index)?\.ts$/.test(call.getSourceFile().fileName)
    )
      return ns
    if (
      ns === 'useRoute' &&
      call.arguments.length === 1 &&
      ts.isStringLiteralLike(call.arguments[0]!)
    )
      return ns
    if (call.arguments.length) return
    return ns ?? this.imported(call.expression, 'vue-router')
  }

  /** `storeToRefs(cart)`, as Pinia gives the refs of a store. */
  refsOf(node: ts.Node): Definition | undefined {
    if (!ts.isCallExpression(node) || node.arguments.length !== 1) return undefined
    return this.imported(node.expression, 'pinia') === 'storeToRefs'
      ? this.instance(node.arguments[0]!)
      : undefined
  }

  /** What a Pinia store gives, by the name a component reads it under. */
  private given(definition: Definition): Map<string, ts.Declaration> {
    const given = new Map<string, ts.Declaration>()
    if (this.isOptions(definition)) {
      const { state, getters, actions } = this.parts(definition)
      for (const member of [...state, ...getters, ...actions])
        given.set((member.name as ts.Identifier | ts.StringLiteral).text, member)
      return given
    }
    const setup = definition
    const last = setup.body.statements.at(-1)
    const returned = last && ts.isReturnStatement(last) ? last.expression : undefined
    if (!returned || !ts.isObjectLiteralExpression(returned)) return given
    for (const property of returned.properties) {
      const symbol = ts.isShorthandPropertyAssignment(property)
        ? this.checker.getShorthandAssignmentValueSymbol(property)
        : ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)
          ? this.checker.getSymbolAtLocation(property.initializer)
          : undefined
      const declaration = symbol?.valueDeclaration
      const isOwn =
        declaration &&
        (ts.isFunctionDeclaration(declaration)
          ? declaration.parent === setup.body
          : ts.isVariableDeclaration(declaration) &&
            declaration.parent.parent.parent === setup.body)
      if (isOwn && property.name && ts.isIdentifier(property.name))
        given.set(property.name.text, declaration)
    }
    return given
  }

  private declared(declaration: ts.Declaration, evenRefused = false): Kept | null | undefined {
    const source = declaration.getSourceFile()
    if (ts.isVariableDeclaration(declaration)) {
      const holder = declaration.parent.parent.parent
      const isTop =
        holder === source ||
        (ts.isBlock(holder) &&
          this.definitions(source).some(
            (definition) => !this.isOptions(definition) && definition.body === holder,
          ))
      if (!isTop) return undefined
    } else if (!this.isOptionMember(declaration)) {
      return undefined
    }
    if (!this.holdsState(source)) return undefined
    if (!this.files.has(source)) this.lower(source)
    const isRead = evenRefused || this.files.get(source) || this.lowering.has(source)
    return isRead ? this.kept.get(declaration) : null
  }

  /** Whether a node is a state or a getter of an options store. */
  private isOptionMember(node: ts.Declaration): boolean {
    if (!ts.isPropertyAssignment(node) && !ts.isMethodDeclaration(node)) return false
    return this.definitions(node.getSourceFile()).some((definition) => {
      if (!this.isOptions(definition)) return false
      const { state, getters } = this.parts(definition)
      return (
        (state as ts.Declaration[]).includes(node) || (getters as ts.Declaration[]).includes(node)
      )
    })
  }

  /** The Pinia stores that a file defines. */
  private definitions(source: ts.SourceFile): Definition[] {
    return source.statements.flatMap((statement) =>
      ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.flatMap((declaration) => {
            const definition = this.definitionOf(declaration)
            return definition ? [definition] : []
          })
        : [],
    )
  }

  private definitionOf(declaration: ts.VariableDeclaration): Definition | undefined {
    const call = declaration.initializer
    if (!call || !ts.isCallExpression(call)) return undefined
    if (this.imported(call.expression, 'pinia') !== 'defineStore') return undefined
    const given = call.arguments[1]
    if (given && ts.isObjectLiteralExpression(given)) return given
    const isSetup =
      given !== undefined &&
      (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) &&
      ts.isBlock(given.body)
    return isSetup ? (given as Setup) : undefined
  }

  /** `defineStore` and `storeToRefs` from `pinia`, or what else a module gives. */
  routeLoader(node: ts.Node) {
    const d = scriptDeclaration(node, this.checker)
    if (!d || !ts.isVariableDeclaration(d) || !ts.isIdentifier(d.name)) return
    const name = d.name.text
    return this.routes.find(
      (r) => r.loader?.file === d.getSourceFile().fileName && r.loader?.name === name,
    )
  }

  /** Only a read-only literal catalog guarantees its initial bounds at every read. */
  catalogLength(node: ts.Identifier): number | undefined {
    const decl = scriptDeclaration(node, this.checker)
    if (
      !decl ||
      !ts.isVariableDeclaration(decl) ||
      !decl.initializer ||
      !ts.isAsExpression(decl.initializer) ||
      decl.initializer.type.getText() !== 'const'
    )
      return
    const held = this.constant(decl)
    const initial =
      held && this.data.get(decl.getSourceFile())?.state.find((s) => s.name === held.name)?.initial
    return initial?.kind === 'array' ? initial.elements.length : undefined
  }

  /** Local files that a string field of a static catalog can give an Image.
   * Leave URL-valued fields and non-catalog models to the URI renderer. */
  catalogImages(source: ir.Expression): string[] | undefined {
    if (source.kind === 'conditional') {
      const a = this.catalogImages(source.then),
        b = this.catalogImages(source.else)
      return a && b ? [...new Set([...a, ...b])] : undefined
    }
    if (source.kind === 'computed' && source.store) {
      for (const store of this.data.values())
        if (store.name === source.store) {
          const value = store.state.find((s) => s.name === source.name)?.initial
          if (
            value?.kind === 'literal' &&
            typeof value.value === 'string' &&
            value.value.startsWith('~/')
          )
            return [value.value]
        }
    }
    if (source.kind !== 'member') return
    const model = ir.present(source.of.type)
    if (model.kind !== 'object') return
    const paths = new Set<string>()
    for (const data of this.data.values())
      for (const { initial } of data.state) {
        if (
          initial.kind !== 'array' ||
          initial.type.element.kind !== 'object' ||
          initial.type.element.name !== model.name
        )
          continue
        for (const row of initial.elements) {
          const field =
            row.kind === 'object' && row.fields.find((f) => f.name === source.name)?.value
          if (
            !field ||
            field.kind !== 'literal' ||
            typeof field.value !== 'string' ||
            !field.value.startsWith('~/')
          )
            return
          paths.add(field.value)
        }
      }
    return paths.size ? [...paths] : undefined
  }

  /** The allowed keys of a literal catalog used to validate a restored selection. */
  catalogChoices(node: ts.Identifier, field: string): string[] | undefined {
    const declared = scriptDeclaration(node, this.checker)
    if (!declared || !ts.isVariableDeclaration(declared)) return
    const held = this.constant(declared)
    const initial =
      held &&
      this.data.get(declared.getSourceFile())?.state.find((s) => s.name === held.name)?.initial
    if (initial?.kind !== 'array' || !initial.elements.length) return
    const choices: string[] = []
    for (const row of initial.elements) {
      const value = row.kind === 'object' && row.fields.find((f) => f.name === field)?.value
      if (!value || value.kind !== 'literal' || typeof value.value !== 'string') return
      choices.push(value.value)
    }
    return choices
  }

  catalog(loader: ir.RouteCatalog) {
    const file = this.program.getSourceFile(loader.data)
    if (!file) return
    for (const s of file.statements) {
      if (
        !ts.isVariableStatement(s) ||
        !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      )
        continue
      const decl = s.declarationList.declarations.find(
        (d) => ts.isIdentifier(d.name) && d.name.text === loader.items,
      )
      const of = decl && this.constant(decl)
      if (!of || of.type.kind !== 'array' || of.type.element.kind !== 'object') continue
      const element = of.type.element
      const field = this.models.named(element.name)?.fields.find((f) => f.name === loader.field)
      if (field?.type.kind !== 'string') return
      const item = 'mvEntry'
      const key: ir.Member = {
        kind: 'member',
        name: field.name,
        of: { kind: 'local', name: item, type: element },
        type: field.type,
      }
      return { of, element, item, key }
    }
  }

  imported(callee: ts.Expression, module: string): string | undefined {
    const specifier = this.checker.getSymbolAtLocation(callee)?.declarations?.[0]
    if (!specifier || !ts.isImportSpecifier(specifier)) return undefined
    const from = specifier.parent.parent.parent.moduleSpecifier
    if (!ts.isStringLiteral(from) || from.text !== module) return undefined
    return (specifier.propertyName ?? specifier.name).text
  }

  /** Every store read without a refusal, in the order they were reached. */
  get all(): ir.Store[] {
    const read = [...this.files.values()].filter((store): store is ir.Store => store !== null)
    return [...read, ...this.adopted]
  }

  /** The store of a React context, which its provider declares. */
  adopt(store: ir.Store): void {
    if (this.adopted.some(({ name }) => name === store.name)) {
      this.diagnostics.push({
        code: 'duplicate-store',
        message: `${store.name} is already the store of another context: rename its provider`,
        span: store.span,
      })
      return
    }
    this.adopted.push(store)
  }

  /** Where a node of a file of the app is, as diagnostics say it. */
  spans(source: ts.SourceFile): (node: ts.Node) => ir.Span {
    return this.context(source).span
  }

  /** Whether a `.ts` file of the app declares a ref or a computed value at its top. */
  private holdsState(source: ts.SourceFile): boolean {
    // A Vue virtual module includes compiler-generated template locals. Those
    // are never module stores, even when a failed declaration is read again.
    if (source.fileName.endsWith('.vue.ts')) return false
    if (source.isDeclarationFile || this.program.isSourceFileDefaultLibrary(source)) return false
    if (!/\.m?ts$/.test(source.fileName) || source.fileName.includes('/node_modules/')) return false
    if (this.definesStore(source)) return true
    return source.statements.some(
      (statement) =>
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          ({ initializer }) =>
            initializer !== undefined &&
            ts.isCallExpression(initializer) &&
            this.maker(initializer.expression) !== undefined,
        ),
    )
  }

  /** Whether a file calls `defineStore` of Pinia at its top. */
  private definesStore(source: ts.SourceFile): boolean {
    return source.statements.some(
      (statement) =>
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          ({ initializer }) =>
            initializer !== undefined &&
            ts.isCallExpression(initializer) &&
            this.imported(initializer.expression, 'pinia') === 'defineStore',
        ),
    )
  }

  /** `ref` or `computed`, as Vue gives them. */
  private maker(callee: ts.Expression): 'ref' | 'computed' | undefined {
    const name = [...VUE_MODULES].map((module) => this.imported(callee, module)).find(Boolean)
    return name === 'ref' || name === 'computed' ? name : undefined
  }

  private context(source: ts.SourceFile): Context {
    const path = relative(this.root, source.fileName).split(sep).join('/')
    const file = new AuthoredFile(path, source.text)
    return {
      program: this.program,
      checker: this.checker,
      models: this.models,
      natives: this.natives,
      shared: this.shared,
      stores: this,
      bindings: { read: () => undefined, function: () => undefined, emission: () => undefined },
      locals: new Map(),
      variables: new Map(),
      diagnostics: [],
      span: (node) => file.span(node.getStart(source), node.getEnd()),
    }
  }

  private lower(source: ts.SourceFile): void {
    this.files.set(source, null)
    this.lowering.add(source)
    const context = this.context(source)
    const fail = (node: ts.Node, message: string) =>
      context.diagnostics.push({ code: 'unsupported-store', message, span: context.span(node) })
    const pinia = this.definesStore(source)
    const definitions = this.definitions(source)
    const [only] = definitions
    const id =
      definitions.length === 1 ? (only!.parent as ts.CallExpression).arguments[0] : undefined
    if (pinia) {
      if (definitions.length !== 1 || !id || !ts.isStringLiteralLike(id))
        fail(source.statements[0] ?? source, SETUP_STORE)
      for (const statement of source.statements) {
        const isAside =
          ts.isImportDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement) ||
          (ts.isVariableStatement(statement) &&
            statement.declarationList.declarations.every((each) => this.definitionOf(each)))
        if (!isAside) fail(statement, SETUP_STORE)
      }
    }
    const options = pinia && only && this.isOptions(only) ? only : undefined
    const name = storeName(id && ts.isStringLiteralLike(id) ? id.text : source.fileName)
    const known = this.named.get(name)
    if (known) {
      fail(
        source.statements[0] ?? source,
        `${basename(known.fileName)} is already the store ${name}: rename one ${pinia ? 'id' : 'file'}`,
      )
    }
    this.named.set(name, source)
    const pending: {
      at: ts.Node
      whole: ts.Node
      written: ts.Expression | undefined
      kept: Kept
      refusal: string
    }[] = []
    const body =
      pinia && only && !this.isOptions(only) ? only.body.statements : pinia ? [] : source.statements
    const refusal = pinia ? SETUP_STORE : STORE
    const parts = options && this.parts(options)
    for (const refused of parts?.refused ?? []) fail(refused, OPTIONS_STORE)
    for (const field of parts?.state ?? []) {
      const symbol = this.checker.getSymbolAtLocation(field.name)
      const type =
        symbol &&
        recover(context.diagnostics, () =>
          lowerType(this.checker.getTypeOfSymbolAtLocation(symbol, field), field.name, context),
        )
      if (!type) continue
      const named = (field.name as ts.Identifier | ts.StringLiteral).text
      const kept: Kept = { kind: 'state', name: named, store: name, type }
      this.kept.set(field, kept)
      pending.push({
        at: field.name,
        whole: field,
        written: asserted(field.initializer),
        kept,
        refusal,
      })
    }
    const getterRefusal =
      'A getter takes the state, or nothing, and only returns an expression, as in total: (state) => state.items.length'
    for (const getter of parts?.getters ?? []) {
      const written = functionOf(getter)
      const result = written && getterReturns(written)
      if (!result || ts.isArrowFunction(result) || ts.isFunctionExpression(result)) {
        fail(getter, getterRefusal)
        continue
      }
      const signature = written && this.checker.getSignatureFromDeclaration(written)
      const returned = signature && this.checker.getReturnTypeOfSignature(signature)
      const type =
        returned && recover(context.diagnostics, () => lowerType(returned, getter.name, context))
      if (!type) continue
      const named = (getter.name as ts.Identifier).text
      const kept: Kept = { kind: 'computed', name: named, store: name, type }
      this.kept.set(getter, kept)
      pending.push({
        at: getter.name,
        whole: getter,
        written: result,
        kept,
        refusal: getterRefusal,
      })
    }
    // Only substitute these while building the initial values. A later read of a saved
    // value must not turn a module-level snapshot into a live settings lookup.
    const seeds = new Map<ts.Symbol, ir.Expression>()
    const watchers: ts.CallExpression[] = []
    const tokens: ir.State[] = []
    for (const statement of body) {
      if (pinia && statement === body.at(-1) && ts.isReturnStatement(statement)) continue
      const isAside =
        ts.isImportDeclaration(statement) ||
        ts.isFunctionDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement)
      if (isAside) continue
      if (
        !pinia &&
        ts.isExpressionStatement(statement) &&
        ts.isCallExpression(statement.expression)
      ) {
        const call = statement.expression
        if ([...VUE_MODULES].some((module) => this.imported(call.expression, module) === 'watch')) {
          watchers.push(call)
          continue
        }
      }
      const isConstant =
        ts.isVariableStatement(statement) &&
        (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
      if (!isConstant) {
        if (
          !pinia &&
          ts.isVariableStatement(statement) &&
          statement.declarationList.flags & ts.NodeFlags.Let &&
          statement.declarationList.declarations.length === 1
        ) {
          const d = statement.declarationList.declarations[0]!
          if (intentCounter(d, this.checker)) continue
          if (
            ts.isIdentifier(d.name) &&
            d.type?.kind === ts.SyntaxKind.ObjectKeyword &&
            d.initializer &&
            ts.isObjectLiteralExpression(d.initializer) &&
            !d.initializer.properties.length
          ) {
            const key = d.name.text
            const span = context.span(d)
            const model = name + key[0]!.toUpperCase() + key.slice(1) + 'Token'
            if (this.models.named(model)) {
              fail(d, 'A store identity conflicts with model ' + model)
              continue
            }
            this.models.root.addInstance({
              model: { name: model, fields: [], span },
              diagnostics: [],
            })
            const type: ir.ObjectType = { kind: 'object', name: model }
            this.tokens.set(d, { kind: 'state', name: key, store: name, type })
            tokens.push({ name: key, type, initial: { kind: 'object', fields: [], type }, span })
            continue
          }
        }
        fail(statement, refusal)
        continue
      }
      for (const declaration of statement.declarationList.declarations) {
        const call = declaration.initializer
        if (
          !pinia &&
          call &&
          ts.isIdentifier(declaration.name) &&
          seedConstant(call, this.checker)
        ) {
          const symbol = this.checker.getSymbolAtLocation(declaration.name)
          const value = recover(context.diagnostics, () =>
            lowerExpression(call, {
              ...context,
              stores: undefined,
              settings: this,
              aliases: seeds,
            }),
          )
          if (symbol && value) seeds.set(symbol, value)
          continue
        }
        if (!pinia && call && !ts.isCallExpression(call)) {
          const body = getterResult(call)
          const token = body && this.token(body)
          if (token && ts.isIdentifier(declaration.name)) {
            this.tokenGetters.set(declaration, { ...token, kind: 'computed' })
            continue
          }
          const constant = this.constant(declaration)
          if (constant) {
            const symbol = this.checker.getSymbolAtLocation(declaration.name)
            if (symbol) seeds.set(symbol, constant)
            continue
          }
        }
        const made = call && ts.isCallExpression(call) ? this.maker(call.expression) : undefined
        if (!made || !call || !ts.isCallExpression(call) || !ts.isIdentifier(declaration.name)) {
          fail(declaration, refusal)
          continue
        }
        const held = this.checker.getTypeAtLocation(declaration.name)
        const value = held.getProperty('value')
        const type = recover(context.diagnostics, () =>
          lowerType(
            value ? this.checker.getTypeOfSymbolAtLocation(value, declaration.name) : held,
            declaration.name,
            context,
          ),
        )
        if (!type) continue
        const kind = made === 'ref' ? 'state' : 'computed'
        const kept: Kept = { kind, name: declaration.name.text, store: name, type }
        this.kept.set(declaration, kept)
        const [first, ...more] = call.arguments
        const written = more.length > 0 ? undefined : kind === 'state' ? first : getterResult(first)
        pending.push({
          at: declaration.name,
          whole: call,
          written,
          kept,
          refusal:
            kind === 'state'
              ? 'A ref needs one initial value'
              : 'A computed value takes a function that only returns an expression',
        })
      }
    }
    const store: ir.Store = { name, state: tokens, computed: [], span: context.span(source) }
    for (const { at, whole, written, kept, refusal } of pending) {
      recover(context.diagnostics, () => {
        const span = context.span(at)
        if (!written) throw refuse(context, whole, 'unsupported-store', refusal)
        if (kept.kind === 'state') {
          const { value: given, storageKey, secure } = storedInitial(written, context)
          const initially = { ...context, stores: undefined, settings: this, aliases: seeds }
          const initial = conform(
            lowerExpression(given, initially, kept.type),
            kept.type,
            given,
            context,
          )
          store.state.push({
            ...(storageKey && { storageKey }),
            ...(secure && { secure }),
            name: kept.name,
            type: kept.type,
            initial,
            span,
          })
          return
        }
        const value = conform(
          lowerExpression(written, context, kept.type),
          kept.type,
          written,
          context,
        )
        store.computed.push({ name: kept.name, type: kept.type, value, span })
      })
    }
    for (const watch of watchers)
      recover(context.diagnostics, () => watchSetting(watch, store, context))
    const shared = this.shared
    const helpers = shared?.reachedFrom(ir.storeComponent(store)).functions
    if (shared && helpers?.length) {
      const initial = ir.storeComponent({ ...store, computed: [] })
      initial.functions = store.computed.length ? shared.reachedFrom(initial).functions : helpers
      store.functions = helpers
      if (helpers.some((fn) => fn.async))
        fail(source, 'Store initializers must use synchronous helpers')
      ir.visit(initial, {
        expression(value) {
          if ((value.kind === 'state' || value.kind === 'computed') && value.store === name)
            fail(source, 'A store initializer cannot read its own store before initialization')
        },
      })
    }
    this.lowering.delete(source)
    this.diagnostics.push(...context.diagnostics)
    if (context.diagnostics.length === 0) this.files.set(source, store)
  }
}

function seedConstant(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const literal = (value: ts.Expression) =>
    ts.isStringLiteralLike(value) ||
    ts.isNumericLiteral(value) ||
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword
  if (literal(node)) return true
  if (ts.isArrayLiteralExpression(node))
    return node.elements.length > 0 && node.elements.every(literal)
  if (!ts.isCallExpression(node)) return false
  const method = settingsMethod(node, checker)
  return (
    !!method &&
    /^get(String|Number|Boolean)$/.test(method) &&
    (!node.arguments[1] || literal(node.arguments[1]))
  )
}

/** The value of `[] as Item[]` or `null as User | null`, which the state of an options store types. */
function asserted(node: ts.Expression): ts.Expression {
  let written = node
  while (
    ts.isAsExpression(written) ||
    ts.isSatisfiesExpression(written) ||
    ts.isParenthesizedExpression(written)
  )
    written = written.expression
  return written
}

/** Whether a member of an object literal is named by a name or a string. */
function hasName(node: ts.ObjectLiteralElementLike): boolean {
  return node.name !== undefined && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
}

/** The function that `this` is the one of, past the arrow functions that take it from outside. */
function thisContainer(node: ts.Node): ts.Node | undefined {
  let at = node.parent
  while (at && (ts.isArrowFunction(at) || !ts.isFunctionLike(at)) && !ts.isSourceFile(at))
    at = at.parent
  return at && ts.isFunctionLike(at) ? at : undefined
}

/** The function that a getter is written as. */
function functionOf(getter: Getter): ts.FunctionLikeDeclaration | undefined {
  if (ts.isMethodDeclaration(getter)) return getter
  const written = getter.initializer
  return ts.isArrowFunction(written) || ts.isFunctionExpression(written) ? written : undefined
}

/** What a getter returns, when it takes the state or nothing, and returning is all it does. */
function getterReturns(written: ts.FunctionLikeDeclaration): ts.Expression | undefined {
  const isAsync = ts.getCombinedModifierFlags(written) & ts.ModifierFlags.Async
  const [state, ...more] = written.parameters
  if (isAsync || written.asteriskToken || more.length > 0 || !written.body) return undefined
  if (state && !ts.isIdentifier(state.name)) return undefined
  if (!ts.isBlock(written.body)) return written.body
  const [sole] = written.body.statements
  const returns = sole && written.body.statements.length === 1 && ts.isReturnStatement(sole)
  return returns ? sole.expression : undefined
}

/** The object that the state of an options store returns, as in `state: () => ({ items: [] })`. */
function stateObject(
  property: ts.ObjectLiteralElementLike,
): ts.ObjectLiteralExpression | undefined {
  const written = ts.isMethodDeclaration(property)
    ? property
    : ts.isPropertyAssignment(property) &&
        (ts.isArrowFunction(property.initializer) || ts.isFunctionExpression(property.initializer))
      ? property.initializer
      : undefined
  if (!written || written.parameters.length > 0 || !written.body) return undefined
  let returned: ts.Node | undefined = written.body
  if (ts.isBlock(written.body)) {
    const [sole] = written.body.statements
    returned =
      sole && written.body.statements.length === 1 && ts.isReturnStatement(sole)
        ? sole.expression
        : undefined
  }
  while (returned && ts.isParenthesizedExpression(returned)) returned = returned.expression
  return returned && ts.isObjectLiteralExpression(returned) ? returned : undefined
}

/** `cart.ts` is the store `CartStore`, and `user-session.ts` is `UserSessionStore`. */
function storeName(fileName: string): string {
  const stem = basename(fileName).replace(/\.m?ts$/, '')
  const words = stem.split(/[^A-Za-z0-9]+/).filter(Boolean)
  const name = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join('')
  return `${/^[0-9]/.test(name) ? 'Store' : ''}${name}Store`
}

/** A ref or a computed value of a store that a node reads, or a refusal when its store is refused. */
export function storeRead(node: ts.Node, context: Context): Kept | undefined {
  const found = context.stores?.read(node)
  if (found !== null) return found
  throw refuse(
    context,
    node,
    'refused-store',
    `${node.getText()} cannot be read: the file that declares it is refused`,
  )
}
