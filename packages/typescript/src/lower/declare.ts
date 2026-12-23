import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { recover } from '../refusal.js'
import { refuse, type Typing } from './context.js'
import { lowerType, supportedType } from './type.js'

export type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration

export function isTypeDeclaration(statement: ts.Statement): statement is TypeDeclaration {
  return ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
}

/** A model, declared before the types of its fields are read, since they may be models too. */
export interface PendingModel {
  model: ir.Model
  type: ts.Type
  declaration: ts.Node
}

/** `owner` is what the properties of the type are written in, which is how the model is found. */
export function declareModel(
  name: string,
  owner: ts.Node,
  type: ts.Type,
  declaration: ts.Node,
  context: Typing,
): PendingModel {
  if (context.models.owns(name)) {
    throw refuse(context, declaration, 'unsupported-type', `Two kinds of object are named ${name}`)
  }
  const model: ir.Model = { name, fields: [], span: context.span(declaration) }
  context.models.declare(owner, type, model)
  return { model, type, declaration }
}

/** An interface, or a type written as an object, is a model. Any other type is only a name. */
export function declareType(
  statement: TypeDeclaration,
  context: Typing,
  name = statement.name.text,
): PendingModel | undefined {
  const unsupported = (message: string) =>
    refuse(context, statement.name, 'unsupported-type', message)
  if (statement.typeParameters) {
    if (context.models.root !== context.models) {
      throw unsupported('A generic type is declared in a .ts file that components import, for now')
    }
    const owner = ts.isTypeAliasDeclaration(statement) ? statement.type : statement
    if (ts.isTypeAliasDeclaration(statement) && !ts.isTypeLiteralNode(statement.type)) {
      throw unsupported('A generic type is an interface or an object type, for now')
    }
    context.models.declareGeneric(owner, {
      name,
      declaration: statement,
      typing: context,
    })
    return undefined
  }
  const type = context.checker.getTypeAtLocation(statement.name)
  if (ts.isTypeAliasDeclaration(statement)) {
    if (!ts.isTypeLiteralNode(statement.type)) return undefined
    return declareModel(name, statement.type, type, statement, context)
  }
  for (const base of statement.heritageClauses?.flatMap(({ types }) => types) ?? []) {
    const symbol = context.checker.getSymbolAtLocation(base.expression)
    const target =
      symbol && symbol.flags & ts.SymbolFlags.Alias
        ? context.checker.getAliasedSymbol(symbol)
        : symbol
    const [written] = target?.declarations ?? []
    const isModel =
      written &&
      (ts.isInterfaceDeclaration(written) ||
        (ts.isTypeAliasDeclaration(written) && ts.isTypeLiteralNode(written.type)))
    if (base.typeArguments || !isModel) {
      throw refuse(
        context,
        base,
        'unsupported-type',
        'An interface extends interfaces or object types of the app, written by name',
      )
    }
  }
  return declareModel(name, statement, type, statement, context)
}

/**
 * The model that a generic one makes for the types it is given, as `PageOfTask` for
 * `Page<Task>`, read once for each set of types.
 */
export function instantiate(type: ts.Type, context: Typing): ir.Model | undefined {
  const root = context.models.root
  const { checker } = context
  const owners = new Set(
    checker.getPropertiesOfType(type).map((property) => property.declarations?.[0]?.parent),
  )
  for (const owner of owners) {
    const generic = owner && root.generic(owner)
    if (!generic) continue
    const isReference =
      type.flags & ts.TypeFlags.Object &&
      (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference
    const given =
      type.aliasTypeArguments ??
      (isReference ? checker.getTypeArguments(type as ts.TypeReference) : undefined) ??
      inferred(generic.declaration, type, checker)
    if (!given?.length) return undefined
    const words = given.map((argument) => typeWord(supportedType(argument, context)))
    if (words.some((word) => word === undefined)) return undefined
    const name = `${generic.name}Of${words.join('And')}`
    const known = root.instance(name)
    if (known) return known
    const model: ir.Model = { name, fields: [], span: generic.typing.span(generic.declaration) }
    const diagnostics: ir.Diagnostic[] = []
    root.addInstance({ model, diagnostics })
    model.fields = readFields(
      { model, type, declaration: generic.declaration },
      generic.typing,
      diagnostics,
    )
    return model
  }
  return undefined
}

/**
 * The types a generic model was given, read from a type that a framework rewrote without them:
 * each from a field the declaration writes as `T`, `T[]` or `T | undefined`.
 */
function inferred(
  declaration: ts.Node,
  type: ts.Type,
  checker: ts.TypeChecker,
): ts.Type[] | undefined {
  const written = ts.isTypeAliasDeclaration(declaration)
    ? declaration
    : ts.isInterfaceDeclaration(declaration)
      ? declaration
      : undefined
  if (!written?.typeParameters) return undefined
  const members = ts.isInterfaceDeclaration(written)
    ? written.members
    : ts.isTypeLiteralNode(written.type)
      ? written.type.members
      : []
  const found = written.typeParameters.map((parameter) => {
    for (const member of members) {
      if (!ts.isPropertySignature(member) || !member.type || !ts.isIdentifier(member.name)) continue
      const place = placeOf(member.type, parameter.name.text)
      const property = place && checker.getPropertyOfType(type, member.name.text)
      if (!property) continue
      const held = checker.getNonNullableType(checker.getTypeOfSymbol(property))
      if (place === 'itself') return held
      if (checker.isArrayType(held)) return checker.getTypeArguments(held as ts.TypeReference)[0]
    }
    return undefined
  })
  return found.every((each) => each !== undefined) ? (found as ts.Type[]) : undefined
}

/** Where a field written with a type parameter holds what it was given. */
function placeOf(node: ts.TypeNode, name: string): 'itself' | 'element' | undefined {
  if (ts.isParenthesizedTypeNode(node)) return placeOf(node.type, name)
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    return node.typeName.text === name && !node.typeArguments ? 'itself' : undefined
  }
  if (ts.isArrayTypeNode(node)) {
    return placeOf(node.elementType, name) === 'itself' ? 'element' : undefined
  }
  if (ts.isUnionTypeNode(node)) {
    const kept = node.types.filter(
      (member) =>
        member.kind !== ts.SyntaxKind.UndefinedKeyword &&
        !(ts.isLiteralTypeNode(member) && member.literal.kind === ts.SyntaxKind.NullKeyword),
    )
    const [only] = kept
    return only && kept.length === 1 ? placeOf(only, name) : undefined
  }
  return undefined
}

/** The word a type gives the name of a model made for it: `Task`, `String` or `TaskList`. */
function typeWord(type: ir.Type | undefined): string | undefined {
  switch (type?.kind) {
    case 'string':
      return 'String'
    case 'double':
    case 'integer':
      return 'Number'
    case 'boolean':
      return 'Boolean'
    case 'object':
      return type.name
    case 'array': {
      const element = typeWord(type.element)
      return element && `${element}List`
    }
    case 'optional':
      return typeWord(type.of)
    case 'map': {
      const value = typeWord(type.value)
      return value && `${value}Record`
    }
    default:
      return undefined
  }
}

export function readFields(
  { type, declaration }: PendingModel,
  context: Typing,
  diagnostics: ir.Diagnostic[],
): ir.Field[] {
  const { checker } = context
  return checker.getPropertiesOfType(type).flatMap((property) => {
    const written = property.declarations?.[0] ?? declaration
    const unsupported = (message: string) => refuse(context, written, 'unsupported-type', message)
    const field = (): ir.Field => {
      if (!(property.flags & ts.SymbolFlags.Property)) {
        throw unsupported('An object can only hold values in its fields for now')
      }
      return {
        name: property.name,
        type: lowerType(checker.getTypeOfSymbol(property), written, context),
      }
    }
    return recover(diagnostics, () => [field()]) ?? []
  })
}

/** A model that components share, with what was refused in it, which only matters once it is used. */
export interface SharedModel {
  model: ir.Model
  diagnostics: ir.Diagnostic[]
}

/**
 * A file whose types every component knows, and how it is read. One that holds components too is
 * given a name, which tells its types from those of the same name of another file.
 */
export type SharedSource = [source: ts.SourceFile, typing: Typing, owner?: string]

/**
 * The models of the files that components import their types from. Whatever else such a file
 * holds is left alone here: a component that imports it is refused where it does.
 */
export function declareShared(sources: SharedSource[]): SharedModel[] {
  const times = new Map<string, number>()
  for (const [source] of sources)
    for (const { name } of source.statements.filter(isTypeDeclaration))
      times.set(name.text, (times.get(name.text) ?? 0) + 1)
  const declared = sources.flatMap(([source, context, owner]) =>
    source.statements.filter(isTypeDeclaration).map((statement) => {
      const diagnostics: ir.Diagnostic[] = []
      const written = statement.name.text
      const name = owner !== undefined && times.get(written)! > 1 ? owner + written : written
      const pending = recover(diagnostics, () => declareType(statement, context, name))
      return { statement, pending, context, diagnostics }
    }),
  )
  return declared.flatMap(({ statement, pending, context, diagnostics }) => {
    if (pending) pending.model.fields = readFields(pending, context, diagnostics)
    if (!pending && diagnostics.length === 0) return []
    const unread = { name: statement.name.text, fields: [], span: context.span(statement) }
    return [{ model: pending?.model ?? unread, diagnostics }]
  })
}

/**
 * The shared models that components hold, themselves or in a field of another model. One that
 * a component hides behind a model of its own is not one it holds.
 */
export function reached(shared: SharedModel[], components: ir.Component[]): SharedModel[] {
  const named = (types: ir.Type[]) => types.flatMap((type) => ir.modelOf(type) ?? [])
  const pending = components.flatMap((component) => {
    const own = new Set(component.models.map(({ name }) => name))
    return named(ir.types(component)).filter((name) => !own.has(name))
  })
  const names = new Set<string>()
  for (const name of pending) {
    if (names.has(name)) continue
    names.add(name)
    for (const { model } of shared) {
      if (model.name === name) pending.push(...named(model.fields.map(({ type }) => type)))
    }
  }
  return shared.filter(({ model }) => names.has(model.name))
}
