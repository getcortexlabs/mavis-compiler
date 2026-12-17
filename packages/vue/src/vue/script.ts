import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import {
  conform,
  declareLocal,
  declareModel,
  declareType,
  getterResult,
  inlineFunction,
  soleResult,
  isEffect,
  isTypeDeclaration,
  lowerBody,
  lowerExpression,
  lowerType,
  readFields,
  recover,
  refuse,
  supportedType,
  storedInitial,
  AXIOS_MODULE,
  HTTP_MODULE,
  importsAxios,
  LINKS_MODULE,
  BACKGROUND_MODULE,
  isOnBackground,
  lowerBackground,
  lowerMounted,
  onlyStopsTimers,
  I18N_MODULE,
  STORAGE_MODULE,
  isOnLink,
  lowerLink,
  type Context,
  type PendingModel,
  type Signature,
  isAsyncFunction,
  awaitedResult,
} from '@rafaelaugusto/mavis-compiler-typescript'
import ts from 'typescript'
import type { ComponentBindings } from './bindings.js'
import { importedFromVue, isVueModule } from './imports.js'
import { NATIVESCRIPT_CORE } from './nativescript.js'
import { backHistory } from './back-history.js'
import { pageDraft, pageScroll, shape } from './route-adapters.js'
import { macros } from './macros.js'
import { lowerWatchEffect, lowerWatcher } from './watch.js'

export interface Script {
  props: ir.Prop[]
  events: ir.Event[]
  models: ir.Model[]
  state: ir.State[]
  computed: ir.Computed[]
  functions: ir.FunctionDeclaration[]
  watchers: ir.Watcher[]
  effects: ir.Effect[]
}

type FunctionNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction

/** A ref or a computed value, declared before the expression it was called with is read. */
/** The names and the values of the parameters of one call of a composable. */
interface Scope {
  names: Map<ts.Symbol, string>
  aliases: Map<ts.Symbol, ir.Expression>
}

interface PendingValue {
  name: ts.Identifier
  /** The component's name for it, when a composable declared it under another. */
  as?: string
  scope?: Scope
  type: ir.Type
  call: ts.CallExpression
  declaration: ts.Node
}

interface PendingFunction {
  scope?: Scope
  signature: Signature
  node: FunctionNode
  body: ts.ConciseBody
  declaration: ts.Node
}

const ONCE = 'A component calls onLink once'
const TOP_LEVEL =
  'Only imports, types, props, events, models, refs, reactive objects, computed values, watchers and functions are supported at the top of a script'
const DEFAULT = 'A default is a literal or an array of literals, for now'
const IMPORTS =
  'Only vue, components in .vue files, types, and functions, refs and computed values of .ts files can be imported for now'
const COMPOSABLE =
  'A composable declares refs, computed values, functions and watchers, and returns what the component uses, as in return { count, increment }'
const DESTRUCTURE =
  'Destructure what a composable gives by name, as in const { count, increment } = useCounter()'
const SLOTS =
  'useSlots and defineSlots are not supported yet: a component has the slots that its template shows'

function readsSlots(node: ts.Node | undefined): boolean {
  return (
    node !== undefined &&
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    ['useSlots', 'defineSlots'].includes(node.expression.text)
  )
}

export function lowerScript(
  statements: readonly ts.Statement[],
  bindings: ComponentBindings,
  context: Context,
): Script {
  const { checker } = context
  const models: PendingModel[] = []
  const states: PendingValue[] = []
  const computed: PendingValue[] = []
  const drafts = new Map<string, NonNullable<ir.State['pageState']>>()
  const routeValues: ir.Computed[] = []
  const dataBindings = new Map<ts.Symbol, { data: ir.Find; status: ir.Expression }>()
  const functions: PendingFunction[] = []
  const watchers: { call: ts.CallExpression; scope?: Scope }[] = []
  const effects: { call: ts.CallExpression; scope?: Scope }[] = []
  const mounted: { call: ts.CallExpression; scope?: Scope }[] = []
  /** The call of a composable whose declarations are being read. */
  let scope: Scope | undefined
  let link: { call: ts.CallExpression; scope: Scope | undefined } | undefined
  let background: { call: ts.CallExpression; scope: Scope | undefined } | undefined
  const mark = (name: ts.Identifier, as: string) => {
    const symbol = checker.getSymbolAtLocation(name)
    if (scope && symbol) scope.names.set(symbol, as)
  }
  const inScope = <T>(within: Scope | undefined, run: () => T): T => {
    if (!within) return run()
    const aliases = context.aliases
    context.aliases = new Map([...(aliases ?? []), ...within.aliases])
    try {
      return bindings.within(within.names, run)
    } finally {
      context.aliases = aliases
    }
  }
  const props: ir.Prop[] = []
  const events: ir.Event[] = []
  const declaring = statements.flatMap(macros)

  /** Infer a component-local model for a ref literal or an object returned by a computed map. */
  const declareShape = (
    name: ts.Identifier,
    call: ts.CallExpression,
    type: ts.Type,
    mapped = false,
  ) => {
    let [literal] = call.arguments
    if (mapped) {
      let source = getterResult(literal)
      while (
        source &&
        ts.isCallExpression(source) &&
        ts.isPropertyAccessExpression(source.expression) &&
        source.expression.name.text === 'filter'
      )
        source = source.expression.expression
      if (
        !source ||
        !ts.isCallExpression(source) ||
        !ts.isPropertyAccessExpression(source.expression) ||
        source.expression.name.text !== 'map' ||
        source.arguments.length !== 1
      )
        return
      const transform = inlineFunction(source.arguments[0])
      const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number)
      if (!transform || !element) return
      literal = soleResult(transform)
      while (literal && ts.isParenthesizedExpression(literal)) literal = literal.expression
      type = element
    }
    if (!literal || !ts.isObjectLiteralExpression(literal)) return
    const properties = checker.getPropertiesOfType(type)
    if (
      !properties.length ||
      (!literal.properties.some(ts.isSpreadAssignment) &&
        properties.some((property) => property.declarations?.[0]?.parent !== literal))
    )
      return
    const named = name.text.charAt(0).toUpperCase() + name.text.slice(1)
    models.push(declareModel(mapped ? named + 'Item' : named, literal, type, literal, context))
  }

  /**
   * An object goes to another component as one of a kind that both know. One that this component
   * declares for itself is of a kind that the other could not name.
   */
  const handedOver = (type: ir.Type, to: string): string | undefined => {
    const kept = context.models.kept(type)
    return kept === undefined
      ? undefined
      : `${kept} is only known to this component: declare it in a .ts file that both import, so that ${to} can hold one`
  }

  const resultOf = (node: FunctionNode, name: ts.Identifier): ir.Type | undefined => {
    const signature = checker.getSignatureFromDeclaration(node)
    const returned = signature && checker.getReturnTypeOfSignature(signature)
    if (!returned || returned.flags & ts.TypeFlags.Void) return undefined
    if (node.body && !ts.isBlock(node.body) && isEffect(node.body)) return undefined
    return lowerType(returned, name, context)
  }

  const declareFunction = (
    name: ts.Identifier,
    node: FunctionNode,
    declaration: ts.Node,
    as = name.text,
  ) => {
    if (!node.body || node.asteriskToken || node.typeParameters) {
      throw refuse(
        context,
        declaration,
        'unsupported-function',
        'Generators and generic functions are not supported yet',
      )
    }
    if (
      ts.isBlock(node.body) &&
      node.parameters.length === 1 &&
      !node.parameters[0]!.initializer &&
      !node.parameters[0]!.dotDotDotToken &&
      ts.isIdentifier(node.parameters[0]!.name)
    ) {
      const match = shape(node.body, '()=>{$menu.show($event.object as View)}')
      if (
        match &&
        match.get('$event') === node.parameters[0]!.name.text &&
        bindings.historyMenus.has(match.get('$menu')!)
      ) {
        bindings.historyActions.set(as, match.get('$menu')!)
        return
      }
    }
    const isAsync = isAsyncFunction(node)
    const parameters = node.parameters.map((parameter, position): ir.Parameter => {
      const written = parameter.name
      const isLast = position === node.parameters.length - 1
      const isPlain =
        !parameter.initializer && !parameter.questionToken && (!parameter.dotDotDotToken || isLast)
      if (!ts.isIdentifier(written) || !isPlain) {
        throw refuse(
          context,
          parameter,
          'unsupported-function',
          'A parameter is a name with a type, always given, for now',
        )
      }
      return {
        name: written.text,
        type: lowerType(checker.getTypeAtLocation(written), written, context),
      }
    })
    const signature = {
      name: as,
      parameters,
      result: isAsync ? awaitedResult(node, name, context) : resultOf(node, name),
      ...(isAsync && { async: true as const }),
    }
    bindings.declareFunction(name, signature)
    mark(name, as)
    functions.push({ scope, signature, node, body: node.body, declaration })
  }

  /**
   * A default is worked out again for every component that is shown, so it is a constant.
   * `withDefaults` takes a function that gives it, which is how Vue wants an array written there.
   */
  const constant = (written: ts.Expression, type: ir.Type, isMade: boolean): ir.Expression => {
    const value =
      isMade && ts.isArrowFunction(written) && written.parameters.length === 0
        ? written.body
        : written
    if (ts.isBlock(value) || !isConstant(value)) {
      throw refuse(context, written, 'unsupported-default', DEFAULT)
    }
    return conform(lowerExpression(value, context), type, value, context)
  }

  /**
   * What a component is given, one prop for each property of the type `defineProps` names. One
   * that may be missing has a default, written in `withDefaults` or where it is destructured.
   */
  const declareProps = (
    call: ts.CallExpression,
    name: ts.BindingName | undefined,
    defaults: ReadonlyMap<string, ts.Expression>,
    isMade: boolean,
  ) => {
    const [written] = call.typeArguments ?? []
    if (!written) return
    const declared: ir.Prop[] = []
    for (const property of checker.getPropertiesOfType(checker.getTypeFromTypeNode(written))) {
      const declaration = property.declarations?.[0] ?? written
      const unsupported = (message: string) =>
        refuse(context, declaration, 'unsupported-props', message)
      recover(context.diagnostics, () => {
        const fallback = defaults.get(property.name)
        const isOptional = (property.flags & ts.SymbolFlags.Optional) !== 0
        const typeNode =
          isOptional && fallback && ts.isPropertySignature(declaration)
            ? declaration.type
            : undefined
        const typed = typeNode
          ? checker.getTypeFromTypeNode(typeNode)
          : checker.getTypeOfSymbol(property)
        const type = lowerType(typed, declaration, context)
        const kept = handedOver(type, 'a prop')
        if (kept) throw unsupported(kept)
        declared.push({
          name: property.name,
          type,
          ...(fallback
            ? { default: constant(fallback, type, isMade) }
            : type.kind === 'optional' && { default: { kind: 'nothing' as const, type } }),
          span: context.span(declaration),
        })
      })
    }
    props.push(...declared)
    const elements = name && ts.isObjectBindingPattern(name) ? name.elements : []
    const names = elements.flatMap((element) =>
      ts.isIdentifier(element.name) ? [element.name] : [],
    )
    bindings.declareProps(name && ts.isIdentifier(name) ? name : undefined, declared, names)
  }

  /**
   * `const route = useRoute()`: each `route.params.id` that the script or the template reads is a
   * prop of text that the router gives, from the param of the path of the route.
   */
  const declareRoute = (name: ts.Identifier) => {
    const read = new Map<string, ts.Node>()
    const queries = new Set<string>()
    const fields = new Set<'path' | 'fullPath'>()
    const visit = (node: ts.Node): void => {
      const params = ts.isPropertyAccessExpression(node) ? node.expression : undefined
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name.text &&
        (node.name.text === 'path' || node.name.text === 'fullPath')
      )
        fields.add(node.name.text)
      if (
        params &&
        ts.isPropertyAccessExpression(params) &&
        params.name.text === 'query' &&
        ts.isIdentifier(params.expression) &&
        params.expression.text === name.text
      )
        queries.add((node as ts.PropertyAccessExpression).name.text)
      if (
        params &&
        ts.isPropertyAccessExpression(params) &&
        params.name.text === 'params' &&
        ts.isIdentifier(params.expression) &&
        params.expression.text === name.text
      )
        read.set((node as ts.PropertyAccessExpression).name.text, node)
      ts.forEachChild(node, visit)
    }
    visit(name.getSourceFile())
    const declared: ir.Prop[] = []
    for (const field of fields) {
      declared.push({
        name: field === 'path' ? 'mvRoutePath' : 'mvRouteFullPath',
        routeField: field,
        type: { kind: 'string' },
        span: context.span(name),
      })
    }
    for (const key of queries) {
      declared.push({
        name: 'mvRouteQuery_' + key,
        routeQuery: key,
        type: ir.optional({ kind: 'string' }),
        span: context.span(name),
      })
    }
    for (const [param, at] of read) {
      if (props.some((prop) => prop.name === param)) continue
      declared.push({
        name: param,
        type: { kind: 'string' },
        fromRoute: true,
        span: context.span(at),
      })
    }
    props.push(...declared)
    bindings.declareRoute(name, declared)
  }

  /** `defineModel<number>('count')`, a prop that the component assigns, `modelValue` unnamed. */
  const declareModelProp = (call: ts.CallExpression, name: ts.BindingName | undefined) => {
    const [written] = call.typeArguments ?? []
    const [first] = call.arguments
    if (!written || !name || !ts.isIdentifier(name)) return
    recover(context.diagnostics, () => {
      const type = lowerType(checker.getTypeFromTypeNode(written), written, context)
      const kept = handedOver(type, 'a model')
      if (kept) throw refuse(context, written, 'unsupported-model', kept)
      const model: ir.Prop = {
        name: first && ts.isStringLiteral(first) ? first.text : 'modelValue',
        type,
        bound: true,
        span: context.span(call),
      }
      props.push(model)
      bindings.declareModel(name, model)
    })
  }

  /** `change: [value: number]` is an event that hands over one value, a number. */
  const declareEvents = (call: ts.CallExpression, name: ts.Identifier | undefined) => {
    const [written] = call.typeArguments ?? []
    if (!written) return
    for (const property of checker.getPropertiesOfType(checker.getTypeFromTypeNode(written))) {
      const declaration = property.declarations?.[0] ?? written
      const unsupported = (message: string) =>
        refuse(context, declaration, 'unsupported-events', message)
      recover(context.diagnostics, () => {
        const values = checker.getTypeOfSymbol(property)
        if (!checker.isTupleType(values)) {
          throw unsupported(
            `The values of ${property.name} are listed with their names, as in ${property.name}: [value: number], for now`,
          )
        }
        const { target } = values as ts.TupleTypeReference
        const parameters = checker
          .getTypeArguments(values as ts.TypeReference)
          .map((value, position): ir.Parameter => {
            const label = target.labeledElementDeclarations?.[position]
            const isGiven = target.elementFlags[position] === ts.ElementFlags.Required
            if (!label || !isGiven || !ts.isIdentifier(label.name)) {
              throw unsupported(
                `Each value of ${property.name} has a name and is always there, as in ${property.name}: [value: number], for now`,
              )
            }
            const type = lowerType(value, label, context)
            const kept = handedOver(type, 'an event')
            if (kept) throw unsupported(kept)
            return { name: label.name.text, type }
          })
        events.push({ name: property.name, parameters, span: context.span(declaration) })
      })
    }
    bindings.declareEvents(name, events)
  }

  const declareMacro = (call: ts.CallExpression): boolean => {
    const found = declaring.find((candidate) => candidate.call === call)
    if (!found) return false
    const name = found.name && ts.isIdentifier(found.name) ? found.name : undefined
    if (found.macro === 'defineProps') {
      declareProps(call, found.name, destructured(found.name), false)
    }
    if (found.macro === 'withDefaults') {
      const [inner, defaults] = call.arguments
      if (inner && ts.isCallExpression(inner)) declareProps(inner, name, given(defaults), true)
    }
    if (found.macro === 'defineModel') declareModelProp(call, found.name)
    if (found.macro === 'defineEmits') declareEvents(call, name)
    return true
  }

  const declareVariable = (
    declaration: ts.VariableDeclaration,
    as?: (name: ts.Identifier) => string,
  ) => {
    const { name, initializer } = declaration
    if (!as && initializer && ts.isCallExpression(initializer) && declareMacro(initializer)) return
    if (readsSlots(initializer)) throw refuse(context, declaration, 'unsupported-slot', SLOTS)
    if (!as && ts.isIdentifier(name) && initializer && context.stores?.instance(name)) return
    if (!as && ts.isIdentifier(name) && context.stores?.isRouter(name)) return
    if (!as && ts.isIdentifier(name) && context.stores?.routerCall(name) === 'useRoute')
      return declareRoute(name)
    if (!as && initializer && context.stores) {
      const stores = context.stores
      const symbol = checker.getSymbolAtLocation(initializer)
      let values = symbol && dataBindings.get(symbol)
      if (
        ts.isCallExpression(initializer) &&
        stores.imported(initializer.expression, 'vue-router-ns') === 'useRouteData'
      ) {
        const arg = initializer.arguments[0]
        const route =
          arg && ts.isIdentifier(arg) && initializer.arguments.length === 1
            ? stores.routeLoader(arg)
            : undefined
        const page = name.getSourceFile().fileName.replace(/\.ts$/, '')
        const loader = route?.loader
        const catalog = loader && stores.catalog(loader)
        if (
          !route ||
          !loader ||
          !catalog ||
          route.file !== page ||
          stores.routes.some((r) => r.file === page && r.loader !== loader)
        )
          throw refuse(
            context,
            initializer,
            'unsupported-route',
            'useRouteData needs this page’s declared loader and a static catalog with a string key',
          )
        const { of, key, element, item } = catalog
        const span = context.span(name)
        const param = loader.param
        const existing = props.find((p) => p.name === param)
        if (existing && (!existing.fromRoute || existing.type.kind !== 'string'))
          throw refuse(
            context,
            name,
            'unsupported-route',
            'The route loader needs an unambiguous path parameter',
          )
        if (!existing) props.push({ name: param, fromRoute: true, type: { kind: 'string' }, span })
        const right: ir.PropReference = { kind: 'prop', name: param, type: { kind: 'string' } }
        const data: ir.Find = {
          kind: 'find',
          method: 'find',
          index: undefined,
          of,
          item,
          type: ir.optional(element),
          ...(loader.prefix && { routePattern: route.path }),
          body: { kind: 'comparison', operator: '==', left: key, right, type: { kind: 'boolean' } },
        }
        values = { data, status: ir.text('success') }
        if (ts.isIdentifier(name)) {
          const binding = checker.getSymbolAtLocation(name)
          if (binding) dataBindings.set(binding, values)
          return
        }
      }
      if (values) {
        if (!ts.isObjectBindingPattern(name))
          throw refuse(
            context,
            name,
            'unsupported-route',
            'Destructure data or status from useRouteData',
          )
        for (const part of name.elements) {
          const field = part.propertyName ?? part.name
          if (
            !ts.isIdentifier(field) ||
            !ts.isIdentifier(part.name) ||
            part.initializer ||
            part.dotDotDotToken ||
            (field.text !== 'data' && field.text !== 'status')
          )
            throw refuse(
              context,
              part,
              'unsupported-route',
              'A local route loader exposes data and status',
            )
          const value = values[field.text]
          bindings.declareComputed(part.name, value.type, part.name.text)
          routeValues.push({
            name: part.name.text,
            type: value.type,
            value,
            span: context.span(part),
          })
        }
        return
      }
    }
    if (
      !as &&
      ts.isIdentifier(name) &&
      initializer &&
      ts.isCallExpression(initializer) &&
      context.stores
    ) {
      const history = backHistory(initializer, context)
      if (history) {
        bindings.historyMenus.set(name.text, history)
        context.stores.routeHistory = context.span(initializer)
        return
      }
      const read =
        initializer.arguments.length === 1 &&
        importedFromVue(initializer.expression, checker) === 'computed' &&
        getterResult(initializer.arguments[0])
      if (read && shape(read, '($router.history.value?.entries.length ?? 0) > 1')) {
        const access =
          ts.isBinaryExpression(read) &&
          ts.isParenthesizedExpression(read.left) &&
          read.left.expression
        const length = access && ts.isBinaryExpression(access) && access.left
        let base = length
        while (base && ts.isPropertyAccessExpression(base)) base = base.expression
        if (base && context.stores.isRouter(base)) {
          bindings.declareStore(name, {
            kind: 'computed',
            name: 'mvCanGoBack',
            store: ir.ROUTER_STORE,
            type: { kind: 'boolean' },
          })
          context.stores.routeHistory = context.span(initializer)
          return
        }
      }
      const saved = pageScroll(initializer, checker)
      if (saved) {
        if ('unsupported' in saved)
          throw refuse(
            context,
            initializer,
            'unsupported-route',
            `${saved.unsupported} uses usePageState in an unsupported helper. A scroll helper saves one offset and restores it once the view is tall enough`,
          )
        const page = name.getSourceFile().fileName.replace(/\.ts$/, '')
        const span = context.span(initializer)
        if (
          !context.stores.routes.some((r) => r.file === page && !r.modal) ||
          [...drafts.values(), ...bindings.pageScrolls.values()].some((d) => d.key === saved.key)
        )
          throw refuse(
            context,
            initializer,
            'unsupported-route',
            'A saved scroll position needs a unique page state key on a non-modal route',
          )
        if (!props.some((p) => p.routeEntry))
          props.push({ name: 'mvRouteEntry', routeEntry: true, type: { kind: 'string' }, span })
        bindings.pageScrolls.set(name.text, { ...saved, span, bound: false })
        context.stores.pageState = span
        return
      }
    }
    const refs = !as && initializer ? context.stores?.refsOf(initializer) : undefined
    if (refs && ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        const given = (element.propertyName ?? element.name) as ts.Identifier
        const kept =
          ts.isIdentifier(element.name) && !element.dotDotDotToken && !element.initializer
            ? context.stores?.givenRef(refs, given.text)
            : undefined
        if (!kept || !ts.isIdentifier(element.name))
          throw refuse(
            context,
            element,
            'unsupported-store',
            'storeToRefs gives the refs and computed values that the store returns, by name',
          )
        bindings.declareStore(element.name, kept)
      }
      return
    }
    if (
      ts.isObjectBindingPattern(name) &&
      initializer &&
      ts.isCallExpression(initializer) &&
      expand(name, initializer, as ?? ((binding) => binding.text))
    )
      return
    if (initializer && ts.isCallExpression(initializer) && composableOf(initializer.expression))
      throw refuse(context, declaration, 'unsupported-composable', DESTRUCTURE)
    if (!ts.isIdentifier(name) || !initializer) {
      throw refuse(context, declaration, 'unsupported-declaration', as ? COMPOSABLE : TOP_LEVEL)
    }
    const named = as ? as(name) : name.text
    if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) {
      return declareFunction(name, initializer, declaration, named)
    }
    if (!as && ts.isNonNullExpression(initializer) && ts.isCallExpression(initializer.expression)) {
      const find = initializer.expression
      const search = inlineFunction(find.arguments[0])
      const test = search && soleResult(search)
      if (
        ts.isPropertyAccessExpression(find.expression) &&
        find.expression.name.text === 'find' &&
        ts.isIdentifier(find.expression.expression) &&
        test &&
        ts.isBinaryExpression(test) &&
        test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
        ts.isPropertyAccessExpression(test.left) &&
        ts.isIdentifier(test.left.expression) &&
        search?.parameters.length === 1 &&
        checker.getSymbolAtLocation(test.left.expression) ===
          checker.getSymbolAtLocation(search.parameters[0]!.name) &&
        ts.isStringLiteral(test.right) &&
        context.stores
          ?.catalogChoices(find.expression.expression, test.left.name.text)
          ?.includes(test.right.text)
      ) {
        const value = lowerExpression(initializer, context)
        bindings.declareComputed(name, value.type, named)
        routeValues.push({ name: named, type: value.type, value, span: context.span(declaration) })
        return
      }
    }
    const called = ts.isCallExpression(initializer)
      ? importedFromVue(initializer.expression, checker)
      : undefined
    if (
      !ts.isCallExpression(initializer) ||
      (called !== 'ref' && called !== 'computed' && called !== 'reactive')
    ) {
      throw refuse(context, declaration, 'unsupported-declaration', as ? COMPOSABLE : TOP_LEVEL)
    }
    if (called === 'reactive') return declareReactive(name, initializer, declaration, named)
    if (called === 'ref' && initializer.arguments.length !== 1) {
      throw refuse(context, initializer, 'unsupported-state', 'A ref needs one initial value')
    }
    const held = valueType(name, checker)
    if (!supportedType(held, context)) declareShape(name, initializer, held, called === 'computed')
    const type = lowerType(held, name, context)
    const pending = { name, as: named, scope, type, call: initializer, declaration }
    mark(name, named)
    if (called === 'ref') {
      bindings.declareState(name, type, named)
      states.push(pending)
    } else {
      bindings.declareComputed(name, type, named)
      computed.push(pending)
    }
  }

  /** The names the script declares at its top, which what a composable keeps to itself avoids. */
  const taken = new Set<string>()
  const take = (node: ts.BindingName) => {
    if (ts.isIdentifier(node)) taken.add(node.text)
    else
      for (const element of node.elements) if (!ts.isOmittedExpression(element)) take(element.name)
  }
  for (const statement of statements) {
    if (ts.isVariableStatement(statement))
      statement.declarationList.declarations.forEach((declaration) => take(declaration.name))
    if (ts.isFunctionDeclaration(statement) && statement.name) taken.add(statement.name.text)
  }
  const fresh = (wanted: string): string => {
    let name = wanted
    for (let count = 2; taken.has(name); count++) name = `${wanted}${count}`
    taken.add(name)
    return name
  }

  /** A function of a `.ts` file named `use…`, which holds state of its own for each caller. */
  const composableOf = (callee: ts.Expression): ts.FunctionDeclaration | undefined =>
    context.shared?.composable(callee)

  /**
   * `const { count, increment } = useCounter(5)`: what the composable declares becomes the
   * component's own, under the names the component destructures, and what it keeps to itself
   * under its own name after the composable's, so that two calls never share a value.
   */
  const expand = (
    pattern: ts.ObjectBindingPattern,
    call: ts.CallExpression,
    named: (binding: ts.Identifier) => string,
  ): boolean => {
    const composable = composableOf(call.expression)
    if (!composable?.body) return false
    const body = composable.body.statements
    const last = body.at(-1)
    const returned =
      last &&
      ts.isReturnStatement(last) &&
      last.expression &&
      ts.isObjectLiteralExpression(last.expression)
        ? last.expression
        : undefined
    if (!returned)
      throw refuse(context, composable.name ?? composable, 'unsupported-composable', COMPOSABLE)
    const given = new Map<string, string>()
    for (const property of returned.properties) {
      if (ts.isShorthandPropertyAssignment(property))
        given.set(property.name.text, property.name.text)
      else if (
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        ts.isIdentifier(property.initializer)
      )
        given.set(property.name.text, property.initializer.text)
      else throw refuse(context, property, 'unsupported-composable', COMPOSABLE)
    }
    const names = new Map<string, string>()
    for (const element of pattern.elements) {
      const key =
        element.propertyName && ts.isIdentifier(element.propertyName)
          ? element.propertyName.text
          : ts.isIdentifier(element.name)
            ? element.name.text
            : undefined
      const local = key === undefined ? undefined : given.get(key)
      if (element.dotDotDotToken || element.initializer || !ts.isIdentifier(element.name) || !local)
        throw refuse(context, element, 'unsupported-composable', DESTRUCTURE)
      const name = named(element.name)
      names.set(local, name)
      bindings.alias(element.name, name)
      mark(element.name, name)
    }
    const prefix = composable.name!.text.slice(3)
    const own = (local: ts.Identifier): string => {
      const known = names.get(local.text)
      if (known !== undefined) return known
      const name = fresh(
        prefix.charAt(0).toLowerCase() +
          prefix.slice(1) +
          local.text.charAt(0).toUpperCase() +
          local.text.slice(1),
      )
      names.set(local.text, name)
      return name
    }
    const inner: Scope = { names: new Map(), aliases: new Map() }
    composable.parameters.forEach((parameter, position) => {
      const value = call.arguments[position] ?? parameter.initializer
      const symbol = checker.getSymbolAtLocation(parameter.name)
      if (!ts.isIdentifier(parameter.name) || parameter.dotDotDotToken || !value || !symbol)
        throw refuse(
          context,
          parameter,
          'unsupported-composable',
          'A parameter of a composable is a name that each call gives a value',
        )
      const type = lowerType(checker.getTypeAtLocation(parameter.name), parameter.name, context)
      inner.aliases.set(
        symbol,
        inScope(scope, () => conform(lowerExpression(value, context), type, value, context)),
      )
    })
    const outer = scope
    scope = inner
    try {
      for (const statement of body.slice(0, -1))
        recover(context.diagnostics, () => {
          if (ts.isFunctionDeclaration(statement) && statement.name)
            return declareFunction(statement.name, statement, statement, own(statement.name))
          if (ts.isExpressionStatement(statement)) return declareEffect(statement)
          if (
            ts.isVariableStatement(statement) &&
            statement.declarationList.flags & ts.NodeFlags.Const
          )
            return statement.declarationList.declarations.forEach((declaration) =>
              declareVariable(declaration, own),
            )
          if (isTypeDeclaration(statement)) return
          throw refuse(context, statement, 'unsupported-composable', COMPOSABLE)
        })
    } finally {
      scope = outer
    }
    return true
  }

  /**
   * `reactive({ … })` is state that holds one object for good: its fields change, and Vue's deep
   * reactivity is what the observable objects of a target already have.
   */
  const declareReactive = (
    name: ts.Identifier,
    call: ts.CallExpression,
    declaration: ts.Node,
    as = name.text,
  ) => {
    const [value, extra] = call.arguments
    const given = value && checker.getTypeAtLocation(value)
    const isObject =
      given &&
      given.flags & ts.TypeFlags.Object &&
      !checker.isArrayType(given) &&
      !checker.isTupleType(given)
    if (!isObject || extra) {
      throw refuse(
        context,
        call,
        'unsupported-state',
        'reactive holds one object, for now: keep any other value in a ref',
      )
    }
    const held = checker.getTypeAtLocation(name)
    if (!supportedType(held, context)) declareShape(name, call, held)
    const type = lowerType(held, name, context)
    bindings.declareReactive(name, type, as)
    mark(name, as)
    states.push({ name, as, scope, type, call, declaration })
  }

  const declareEffect = (statement: ts.ExpressionStatement) => {
    const call = statement.expression
    if (ts.isCallExpression(call) && declareMacro(call)) return
    if (
      ts.isCallExpression(call) &&
      context.stores?.imported(call.expression, 'vue-router-ns') === 'usePageState'
    ) {
      const draft = pageDraft(call, context.stores)
      const span = context.span(call)
      const page = call.getSourceFile().fileName.replace(/\.ts$/, '')
      const routes = context.stores.routes.filter((r) => r.file === page)
      if (
        !draft ||
        scope ||
        !routes.length ||
        routes.some((r) => r.modal) ||
        drafts.has(draft.ref) ||
        [...drafts.values(), ...bindings.pageScrolls.values()].some((d) => d.key === draft.key) ||
        !states.some((s) => s.name.text === draft.ref && s.type.kind === 'string')
      )
        throw refuse(
          context,
          call,
          'unsupported-route',
          'usePageState needs a unique key and a string ref with a guarded text restore on a non-modal page',
        )
      const { ref, ...options } = draft
      if (!props.some((p) => p.routeEntry))
        props.push({ name: 'mvRouteEntry', routeEntry: true, type: { kind: 'string' }, span })
      drafts.set(ref, options)
      context.stores.pageState = span
      return
    }
    if (isOnLink(call, context)) {
      if (link) throw refuse(context, statement, 'unsupported-link', ONCE)
      link = { call, scope }
      return
    }
    if (isOnBackground(call, context)) {
      if (background)
        throw refuse(
          context,
          statement,
          'unsupported-background',
          'A component calls onBackgroundRefresh once',
        )
      background = { call, scope }
      return
    }
    if (readsSlots(call)) throw refuse(context, statement, 'unsupported-slot', SLOTS)
    const called = ts.isCallExpression(call) ? importedFromVue(call.expression, checker) : undefined
    if (ts.isCallExpression(call) && called === 'onMounted') {
      mounted.push({ call, scope })
      return
    }
    if (ts.isCallExpression(call) && (called === 'onUnmounted' || called === 'onBeforeUnmount')) {
      if (call.arguments.length === 1 && onlyStopsTimers(call.arguments[0], context)) return
      throw refuse(
        context,
        statement,
        'unsupported-lifecycle',
        `${called} stops timers, which stop by themselves when the component leaves the screen: anything else it does is not supported yet`,
      )
    }
    const calls = called === 'watch' ? watchers : called === 'watchEffect' ? effects : undefined
    if (!calls || !ts.isCallExpression(call)) {
      throw refuse(context, statement, 'unsupported-declaration', TOP_LEVEL)
    }
    calls.push({ call, scope })
  }

  const declare = (statement: ts.Statement) => {
    if (isTypeDeclaration(statement)) return
    if (ts.isImportDeclaration(statement)) {
      const named = statement.importClause?.namedBindings
      for (const element of named && ts.isNamedImports(named) ? named.elements : []) {
        if (context.stores?.routeLoader(element.name)) continue
        const kept = element.isTypeOnly ? undefined : context.stores?.of(element.name)
        if (kept === null) {
          context.diagnostics.push({
            code: 'refused-store',
            message: `${element.name.text} cannot be read: the file that declares it is refused`,
            span: context.span(element),
          })
        }
        const declared = kept === null ? context.stores?.of(element.name, true) : kept
        if (declared) bindings.declareStore(element.name, declared)
      }
      const isKnown =
        isVueModule(statement.moduleSpecifier) ||
        isComponent(statement) ||
        importsNatives(statement, context) ||
        (ts.isStringLiteral(statement.moduleSpecifier) &&
          [
            STORAGE_MODULE,
            HTTP_MODULE,
            LINKS_MODULE,
            BACKGROUND_MODULE,
            I18N_MODULE,
            AXIOS_MODULE,
            'pinia',
            'vue-router',
            'vue-router-ns',
            ...NATIVESCRIPT_CORE,
          ].includes(statement.moduleSpecifier.text))
      if (isKnown || importsTypes(statement, checker)) return
      throw refuse(context, statement, 'unsupported-import', IMPORTS)
    }
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      return declareFunction(statement.name, statement, statement)
    }
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
      for (const declaration of statement.declarationList.declarations) {
        recover(context.diagnostics, () => declareVariable(declaration))
      }
      return
    }
    if (ts.isExpressionStatement(statement)) return declareEffect(statement)
    throw refuse(context, statement, 'unsupported-declaration', TOP_LEVEL)
  }

  /** The type that says what the props or the events are is not a kind of object. */
  const described = new Set(
    declaring.flatMap(({ macro, call }) => {
      const [inner] = macro === 'withDefaults' ? call.arguments : [call]
      const isDescribed = macro !== 'defineModel' && inner && ts.isCallExpression(inner)
      const [written] = (isDescribed && inner.typeArguments) || []
      const named = written && ts.isTypeReferenceNode(written) ? written.typeName : undefined
      return (named && checker.getSymbolAtLocation(named)?.declarations) ?? []
    }),
  )
  for (const statement of statements.filter(isTypeDeclaration)) {
    if (described.has(statement)) continue
    const declared = recover(context.diagnostics, () => declareType(statement, context))
    if (declared) models.push(declared)
  }
  for (const statement of statements) recover(context.diagnostics, () => declare(statement))

  for (const pending of models) {
    pending.model.fields = readFields(pending, context, context.diagnostics)
  }

  const routeSeeds = new Set<string>()
  const initially: Context = {
    ...context,
    bindings: {
      function(node) {
        if (!bindings.function(node)) return undefined
        throw refuse(
          context,
          node,
          'unsupported-initializer',
          'An initial value cannot call a function of the component yet',
        )
      },
      read(node) {
        const held = bindings.read(node)
        if (!held) return undefined
        if ((held.kind === 'state' || held.kind === 'computed') && held.store) return held
        if (held.kind === 'state' && routeSeeds.has(held.name)) return held
        if (held.kind === 'prop' && props.find((p) => p.name === held.name)?.fromRoute) return held
        throw refuse(
          context,
          node,
          'unsupported-initializer',
          'An initial value cannot read props, state or computed values yet',
        )
      },
      emission: () => undefined,
    },
  }

  const initial = ({
    call,
    type,
    name,
  }: PendingValue): Pick<ir.State, 'initial' | 'storageKey' | 'secure'> => {
    const [value] = call.arguments
    if (!value) throw refuse(context, call, 'unsupported-state', 'A ref needs one initial value')
    const seed = storedInitial(value, context)
    const initial = conform(
      lowerExpression(seed.value, { ...initially, aliases: context.aliases }, type),
      type,
      seed.value,
      context,
    )
    ir.visitExpression(initial, context.span(name), {
      expression(e) {
        if (e.kind === 'prop') routeSeeds.add(name.text)
      },
    })
    return {
      initial,
      ...(seed.storageKey && { storageKey: seed.storageKey }),
      ...(seed.secure && { secure: seed.secure }),
    }
  }

  const derived = ({ call, type }: PendingValue): ir.Expression => {
    const result = call.arguments.length === 1 ? getterResult(call.arguments[0]) : undefined
    if (result) return conform(lowerExpression(result, context), type, result, context)
    const fn = inlineFunction(call.arguments[0])
    if (fn && !fn.parameters.length && ts.isBlock(fn.body)) {
      const aliases = new Map(context.aliases)
      const local = { ...context, aliases }
      for (const statement of fn.body.statements) {
        if (
          ts.isReturnStatement(statement) &&
          statement.expression &&
          statement === fn.body.statements.at(-1)
        )
          return conform(
            lowerExpression(statement.expression, local, type),
            type,
            statement.expression,
            local,
          )
        if (
          !ts.isVariableStatement(statement) ||
          !(statement.declarationList.flags & ts.NodeFlags.Const)
        )
          break
        for (const d of statement.declarationList.declarations) {
          const symbol = ts.isIdentifier(d.name) && checker.getSymbolAtLocation(d.name)
          if (!symbol || !d.initializer)
            throw refuse(
              context,
              d,
              'unsupported-computed',
              'A computed local needs a name and a value',
            )
          let references = 0
          const countReads = (node: ts.Node) => {
            if (node === d) return
            if (ts.isIdentifier(node) && checker.getSymbolAtLocation(node) === symbol) references++
            else ts.forEachChild(node, countReads)
          }
          countReads(fn.body)
          if (references !== 1)
            throw refuse(
              context,
              d,
              'unsupported-computed',
              'Use each local in a computed expression exactly once',
            )
          aliases.set(symbol, lowerExpression(d.initializer, local))
        }
      }
    }
    throw refuse(
      context,
      call,
      'unsupported-computed',
      'A computed value has to be a function that only returns an expression, for now',
    )
  }

  const declared = ({ signature, node, body, declaration }: PendingFunction) => {
    node.parameters.forEach((parameter, position) => {
      const type = signature.parameters[position]?.type
      if (type && ts.isIdentifier(parameter.name)) declareLocal(context, parameter.name, type)
    })
    return {
      ...signature,
      body: lowerBody(body, { ...context, result: signature.result, async: signature.async }),
      span: context.span(declaration),
    }
  }

  const onMount = mounted.flatMap(
    ({ call, scope }, index) =>
      recover(context.diagnostics, () => [
        inScope(scope, () => lowerMounted(call, index, context)),
      ]) ?? [],
  )
  const refreshed =
    background &&
    recover(context.diagnostics, () =>
      inScope(background!.scope, () => lowerBackground(background!.call, context)),
    )
  return {
    props,
    events,
    models: models.map(({ model }) => model),
    state: states.flatMap(
      (pending) =>
        recover(context.diagnostics, () => [
          {
            name: pending.as ?? pending.name.text,
            type: pending.type,
            ...inScope(pending.scope, () => initial(pending)),
            ...(drafts.has(pending.as ?? pending.name.text) && {
              pageState: drafts.get(pending.as ?? pending.name.text),
            }),
            span: context.span(pending.declaration),
          },
        ]) ?? [],
    ),
    computed: [
      ...routeValues,
      ...computed.flatMap(
        (pending) =>
          recover(context.diagnostics, () => [
            {
              name: pending.as ?? pending.name.text,
              type: pending.type,
              value: inScope(pending.scope, () => derived(pending)),
              span: context.span(pending.declaration),
            },
          ]) ?? [],
      ),
    ],
    functions: [
      ...functions.map((pending) => inScope(pending.scope, () => declared(pending))),
      ...(refreshed ? [refreshed.declaration] : []),
      ...onMount.flatMap(({ declaration }) => (declaration ? [declaration] : [])),
    ],
    ...(refreshed && { background: { minutes: refreshed.minutes } }),
    watchers: [
      ...watchers.flatMap(
        ({ call, scope }) =>
          recover(context.diagnostics, () => [
            inScope(scope, () => lowerWatcher(call, bindings, context)),
          ]) ?? [],
      ),
      ...onMount.map(({ watcher }) => watcher),
    ],
    effects: effects.flatMap(
      ({ call, scope }) =>
        recover(context.diagnostics, () => [
          inScope(scope, () => lowerWatchEffect(call, bindings, context)),
        ]) ?? [],
    ),
    ...(link && {
      links: recover(context.diagnostics, () =>
        inScope(link!.scope, () => lowerLink(link!.call, context)),
      ),
    }),
  }
}

/** The defaults that destructured props are written with, by the name of each prop. */
function destructured(name: ts.BindingName | undefined): Map<string, ts.Expression> {
  const elements = name && ts.isObjectBindingPattern(name) ? name.elements : []
  return new Map(
    elements.flatMap((element) =>
      ts.isIdentifier(element.name) && element.initializer
        ? [[element.name.text, element.initializer] as const]
        : [],
    ),
  )
}

/** The defaults that `withDefaults` is given, by the name of each prop. */
function given(defaults: ts.Expression | undefined): Map<string, ts.Expression> {
  const properties = defaults && ts.isObjectLiteralExpression(defaults) ? defaults.properties : []
  return new Map(
    properties.flatMap((property) =>
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? [[property.name.text, property.initializer] as const]
        : [],
    ),
  )
}

/** A literal, or an array of literals, which reads nothing. */
function isConstant(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node)) return isConstant(node.expression)
  if (ts.isArrayLiteralExpression(node)) return node.elements.every(isConstant)
  if (ts.isPrefixUnaryExpression(node)) {
    const isSign =
      node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken
    return isSign && ts.isNumericLiteral(node.operand)
  }
  return (
    ts.isNumericLiteral(node) ||
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  )
}

/** `import Row from './Row.vue'`, which the template shows by that name. */
function isComponent({ importClause, moduleSpecifier }: ts.ImportDeclaration): boolean {
  const names = importClause?.name && !importClause.namedBindings && !importClause.isTypeOnly
  return (
    Boolean(names) && ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text.endsWith('.vue')
  )
}

/**
 * `import { MapView } from './native/maps'` or `import { total } from './money'`, which bring
 * natives, functions of a `.ts` file and maybe types.
 */
function importsNatives({ importClause }: ts.ImportDeclaration, context: Context): boolean {
  const bindings = importClause?.namedBindings
  if (!importClause || importClause.name || !bindings || !ts.isNamedImports(bindings)) return false
  const values = bindings.elements.filter((element) => {
    if (element.isTypeOnly) return false
    const symbol = context.checker.getSymbolAtLocation(element.name)
    const imported = symbol && context.checker.getAliasedSymbol(symbol)
    return !imported || (imported.flags & ts.SymbolFlags.Value) !== 0
  })
  return (
    values.length > 0 &&
    values.every(
      (element) =>
        context.stores?.routeLoader(element.name) !== undefined ||
        context.stores?.read(element.name)?.kind === 'computed' ||
        context.natives?.of(element.name) !== undefined ||
        context.stores?.tokenGetter(element.name) !== undefined ||
        context.shared?.of(element.name) !== undefined ||
        context.shared?.composable(element.name) !== undefined ||
        context.stores?.of(element.name) !== undefined ||
        context.stores?.hook(element.name) !== undefined ||
        context.stores?.isRouter(element.name) ||
        importsAxios(element.name, context.checker),
    )
  )
}

/** Whether an import only brings types, be they marked as such or not. */
function importsTypes({ importClause }: ts.ImportDeclaration, checker: ts.TypeChecker): boolean {
  if (!importClause) return false
  if (importClause.isTypeOnly) return true
  const bindings = importClause.namedBindings
  if (importClause.name || !bindings || !ts.isNamedImports(bindings)) return false
  return bindings.elements.every((element) => {
    const symbol = checker.getSymbolAtLocation(element.name)
    const imported = symbol && checker.getAliasedSymbol(symbol)
    return element.isTypeOnly || (imported && !(imported.flags & ts.SymbolFlags.Value))
  })
}

function valueType(ref: ts.Identifier, checker: ts.TypeChecker): ts.Type {
  const type = checker.getTypeAtLocation(ref)
  const value = type.getProperty('value')
  return value ? checker.getTypeOfSymbolAtLocation(value, ref) : type
}
