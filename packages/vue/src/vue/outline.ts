import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { AuthoredFile, Range } from '@getcortexlabs/mavis-compiler-typescript'
import ts from 'typescript'
import { isVueModule } from './imports.js'
import { macros, type Macro } from './macros.js'

/** What a script says before any of it is typed: enough to write its module and find its files. */
export interface Outline {
  /**
   * What the script declares at its top, which is what its template sees. A name imported from
   * anywhere but Vue is left out: until values can be imported, it is the name of a type.
   */
  names: string[]
  /** The module the script takes Vue from. A script without one has no ref to unwrap. */
  vue: string | undefined
  components: ImportedComponent[]
  /** What is imported by name from a file of the project: natives, once they are checked. */
  natives: string[]
  props: Declared | undefined
  events: Declared | undefined
  /** The props that have a default, which are never missing. */
  defaults: string[]
  models: DeclaredModel[]
}

/** `import Name from './Name.vue'`. */
export interface ImportedComponent {
  name: string
  from: string
  span: ir.Span
}

/** What `defineProps` or `defineEmits` is given as a type: where it is written and its names. */
export interface Declared {
  type: Range
  names: string[]
}

/**
 * `const total = defineModel<number>('count')`: the prop it is, the name the script keeps it
 * under, and where its type is written.
 */
export interface DeclaredModel {
  name: string
  local: string
  type: Range
}

type Members = readonly ts.TypeElement[]

const PROPS = 'Props are declared with their types, as in defineProps<{ title: string }>(), for now'
const EVENTS =
  'Events are declared with their values, as in defineEmits<{ change: [value: number] }>(), for now'
const KEPT: Record<Macro['macro'], [code: string, example: string, written: string]> = {
  defineProps: ['unsupported-props', 'props', 'defineProps<…>()'],
  withDefaults: ['unsupported-props', 'props', 'withDefaults(defineProps<…>(), { … })'],
  defineEmits: ['unsupported-events', 'emit', 'defineEmits<…>()'],
  defineModel: ['unsupported-model', 'model', 'defineModel<…>()'],
}
const DEFAULTS =
  'The defaults of withDefaults are written as an object, as in withDefaults(defineProps<{ size?: number }>(), { size: 12 }), for now'
const DESTRUCTURED =
  'A prop is destructured under its own name, as in const { size = 12 } = defineProps<{ size?: number }>(), for now'
const MODEL =
  "A model is declared with its type and at most its name and { required: true }, as in defineModel<number>('count', { required: true }), for now"

export function readOutline(
  file: AuthoredFile,
  script: Range | undefined,
  diagnostics: ir.Diagnostic[],
): Outline {
  const outline: Outline = {
    names: [],
    vue: undefined,
    components: [],
    natives: [],
    props: undefined,
    events: undefined,
    defaults: [],
    models: [],
  }
  if (!script) return outline
  const source = ts.createSourceFile(
    'script.ts',
    file.text.slice(script.start, script.end),
    ts.ScriptTarget.ES2022,
    true,
  )
  const range = (node: ts.Node): Range => ({
    start: script.start + node.getStart(),
    end: script.start + node.getEnd(),
  })
  const span = (node: ts.Node) => file.span(range(node).start, range(node).end)
  const refuse = (code: string, message: string, node: ts.Node) => {
    diagnostics.push({ code, message, span: span(node) })
  }
  const add = (name: ts.Node | undefined) => {
    if (name && ts.isIdentifier(name)) outline.names.push(name.text)
  }
  /**
   * What the script destructures from a composable, `const { count } = useCounter()`, or from the
   * refs of a Pinia store, `const { total } = storeToRefs(cart)`.
   */
  const loaderCalls = new Set<string>()
  const dataRefs = new Set<string>()
  const given = ({ name, initializer }: ts.VariableDeclaration) => {
    const isComposable =
      initializer &&
      ts.isCallExpression(initializer) &&
      ts.isIdentifier(initializer.expression) &&
      (/^use[A-Z0-9]/.test(initializer.expression.text) ||
        initializer.expression.text === 'storeToRefs')
    const loader =
      initializer &&
      ts.isCallExpression(initializer) &&
      ts.isIdentifier(initializer.expression) &&
      loaderCalls.has(initializer.expression.text)
    if (loader && ts.isIdentifier(name)) dataRefs.add(name.text)
    if (
      (isComposable ||
        loader ||
        (initializer && ts.isIdentifier(initializer) && dataRefs.has(initializer.text))) &&
      ts.isObjectBindingPattern(name)
    )
      for (const element of name.elements) if (!element.dotDotDotToken) add(element.name)
  }

  /** The members of a type written in place, or of one that the script declares by name. */
  const members = (type: ts.TypeNode): Members | undefined => {
    if (ts.isTypeLiteralNode(type)) return type.members
    if (!ts.isTypeReferenceNode(type) || type.typeArguments || !ts.isIdentifier(type.typeName)) {
      return undefined
    }
    const { text } = type.typeName
    for (const statement of source.statements) {
      if (ts.isInterfaceDeclaration(statement) && statement.name.text === text) {
        return statement.heritageClauses ? undefined : statement.members
      }
      if (ts.isTypeAliasDeclaration(statement) && statement.name.text === text) {
        return members(statement.type)
      }
    }
    return undefined
  }

  /** A prop is a name that the template reads. An event may be any text, as in 'item-removed'. */
  const declared = (call: ts.CallExpression, isQuoted: boolean): Declared | undefined => {
    const [type] = call.typeArguments ?? []
    const found = type && call.arguments.length === 0 ? members(type) : undefined
    const names = found?.map((member) => {
      const name = ts.isPropertySignature(member) ? member.name : undefined
      const isNamed = name && (ts.isIdentifier(name) || (isQuoted && ts.isStringLiteral(name)))
      return isNamed ? name.text : undefined
    })
    if (!type || !names || names.includes(undefined)) return undefined
    return { type: range(type), names: names.filter((name) => name !== undefined) }
  }

  const importing = (statement: ts.ImportDeclaration) => {
    const { moduleSpecifier: from, importClause: clause } = statement
    if (isVueModule(from)) outline.vue ??= from.text
    if (
      ts.isStringLiteral(from) &&
      from.text === 'vue-router-ns' &&
      clause?.namedBindings &&
      ts.isNamedImports(clause.namedBindings)
    )
      for (const specifier of clause.namedBindings.elements)
        if ((specifier.propertyName ?? specifier.name).text === 'useRouteData') {
          loaderCalls.add(specifier.name.text)
          outline.vue ??= 'nativescript-vue'
        }
    if (!clause || clause.isTypeOnly) return
    add(clause.name)
    if (clause.name && ts.isStringLiteral(from) && from.text.endsWith('.vue')) {
      outline.components.push({ name: clause.name.text, from: from.text, span: span(statement) })
    }
    const bindings = clause.namedBindings
    const isCompiler =
      ts.isStringLiteral(from) &&
      (from.text === '@getcortexlabs/mavis-compiler' ||
        from.text.startsWith('@getcortexlabs/mavis-compiler/'))
    if (!isVueModule(from) && !isCompiler && bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue
        outline.natives.push(element.name.text)
        add(element.name)
      }
    }
    if (!isVueModule(from)) return
    if (bindings && ts.isNamespaceImport(bindings)) add(bindings.name)
    if (bindings && ts.isNamedImports(bindings)) {
      bindings.elements
        .filter((element) => !element.isTypeOnly)
        .forEach((element) => add(element.name))
    }
  }

  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      statement.declarationList.declarations.forEach((declaration) => {
        add(declaration.name)
        given(declaration)
      })
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
      add(statement.name)
    } else if (ts.isImportDeclaration(statement)) {
      importing(statement)
    }
    for (const { macro, call, name } of macros(statement)) {
      const isDestructured = macro === 'defineProps' && name && ts.isObjectBindingPattern(name)
      if (name && !ts.isIdentifier(name) && !isDestructured) {
        kept(macro, name)
      } else if (macro === 'withDefaults') {
        withDefaults(call)
      } else if (macro === 'defineProps') {
        outline.props = declared(call, false)
        if (!outline.props) refuse('unsupported-props', PROPS, call)
        if (name && ts.isObjectBindingPattern(name)) destructured(name)
      } else if (macro === 'defineModel') {
        model(call, name)
      } else {
        outline.events = declared(call, true)
        if (!outline.events) refuse('unsupported-events', EVENTS, call)
      }
    }
  }
  for (const name of outline.props?.names ?? []) {
    if (!outline.names.includes(name)) continue
    diagnostics.push({
      code: 'duplicate-name',
      message: `${name} is a prop and something that the script declares, and a template could mean either`,
      span: file.span(outline.props!.type.start, outline.props!.type.end),
    })
  }
  for (const { name, local, type } of outline.models) {
    const isProp = outline.props?.names.includes(name)
    const isEvent = outline.events?.names.includes(`update:${name}`)
    const isScript = name !== local && outline.names.includes(name)
    if (!isProp && !isEvent && !isScript) continue
    diagnostics.push({
      code: 'duplicate-name',
      message: isProp
        ? `${name} is a prop and a model`
        : isEvent
          ? `update:${name} is an event and what the ${name} model raises`
          : `${name} is a model and something else that the script declares`,
      span: file.span(type.start, type.end),
    })
  }
  return outline

  function kept(macro: Macro['macro'], node: ts.Node) {
    const [code, example, written] = KEPT[macro]
    refuse(
      code,
      `What ${macro} gives is kept under one name, as in const ${example} = ${written}, for now`,
      node,
    )
  }

  /** `withDefaults(defineProps<…>(), { size: 12 })`. */
  function withDefaults(call: ts.CallExpression) {
    const [props, defaults, extra] = call.arguments
    const isProps =
      props &&
      ts.isCallExpression(props) &&
      ts.isIdentifier(props.expression) &&
      props.expression.text === 'defineProps'
    if (!isProps) return refuse('unsupported-props', PROPS, props ?? call)
    outline.props = declared(props, false)
    if (!outline.props) return refuse('unsupported-props', PROPS, props)
    const names =
      defaults && ts.isObjectLiteralExpression(defaults) && !extra
        ? defaults.properties.map((property) => {
            const named = ts.isPropertyAssignment(property) ? property.name : undefined
            return named && (ts.isIdentifier(named) || ts.isStringLiteral(named))
              ? named.text
              : undefined
          })
        : [undefined]
    if (names.includes(undefined)) return refuse('unsupported-props', DEFAULTS, defaults ?? call)
    outline.defaults = names.filter((name) => name !== undefined)
  }

  /** `const { title, size = 12 } = defineProps<…>()`, where each name is a prop. */
  function destructured(pattern: ts.ObjectBindingPattern) {
    for (const element of pattern.elements) {
      if (element.propertyName || element.dotDotDotToken || !ts.isIdentifier(element.name)) {
        refuse('unsupported-props', DESTRUCTURED, element)
      } else if (element.initializer) {
        outline.defaults.push(element.name.text)
      }
    }
  }

  /** `const count = defineModel<number>('count', { required: true })`. */
  function model(call: ts.CallExpression, name: ts.BindingName | undefined) {
    const [type] = call.typeArguments ?? []
    const [first, second, extra] = call.arguments
    const named = first && ts.isStringLiteral(first) ? first.text : undefined
    const options = named === undefined ? first : second
    const isRequired =
      options === undefined ||
      (ts.isObjectLiteralExpression(options) &&
        options.properties.length === 1 &&
        options.properties.every(
          (property) =>
            ts.isPropertyAssignment(property) &&
            ts.isIdentifier(property.name) &&
            property.name.text === 'required' &&
            property.initializer.kind === ts.SyntaxKind.TrueKeyword,
        ))
    const isWritten = named === undefined ? !second : !extra
    if (!type || !isRequired || !isWritten) return refuse('unsupported-model', MODEL, call)
    if (!name || !ts.isIdentifier(name)) return kept('defineModel', call)
    const prop = named ?? 'modelValue'
    if (outline.models.some((other) => other.name === prop)) {
      return refuse('duplicate-name', `There is already a model named ${prop}`, call)
    }
    outline.models.push({ name: prop, local: name.text, type: range(type) })
  }
}
