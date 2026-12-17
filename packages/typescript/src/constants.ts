import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { scriptDeclaration } from './symbols.js'
import { supportedType } from './lower/type.js'
import type { Context } from './lower/context.js'

/** Fold literal data and small single-return builders without executing the user's module.
 * A builder may supply defaults with a final object spread or interpolate a literal asset name. */
type Data = string | boolean | number | Data[] | Map<string, Data>

function literalData(root: ts.Expression, checker: ts.TypeChecker): Data | undefined {
  let remaining = 10000
  const evaluate = (
    node: ts.Expression,
    parameters: Map<ts.Declaration, Data>,
    depth: number,
  ): Data | undefined => {
    if (--remaining < 0 || depth > 32) return
    const read = (value: ts.Expression) => evaluate(value, parameters, depth + 1)
    if (ts.isStringLiteralLike(node)) return node.text
    if (ts.isNumericLiteral(node)) return Number(node.text)
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return node.kind === ts.SyntaxKind.TrueKeyword
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isAsExpression(node)
    )
      return read(node.expression)
    if (ts.isIdentifier(node)) {
      const owner = scriptDeclaration(node, checker)
      if (!owner) return
      if (parameters.has(owner)) return parameters.get(owner)
      if (
        ts.isVariableDeclaration(owner) &&
        ts.isVariableDeclarationList(owner.parent) &&
        owner.parent.flags & ts.NodeFlags.Const &&
        owner.initializer &&
        owner.getSourceFile() === root.getSourceFile() &&
        owner.pos < node.pos
      )
        return read(owner.initializer)
      return
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text
      for (const part of node.templateSpans) {
        const value = read(part.expression)
        if (value === undefined || typeof value === 'object') return
        text += String(value) + part.literal.text
      }
      return text
    }
    if (ts.isArrayLiteralExpression(node)) {
      const items: Data[] = []
      for (const entry of node.elements) {
        const value = read(entry)
        if (value === undefined) return
        items.push(value)
      }
      return items
    }
    if (ts.isObjectLiteralExpression(node)) {
      const fields = new Map<string, Data>()
      for (const prop of node.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const object = read(prop.expression)
          if (!(object instanceof Map)) return
          for (const [key, value] of object) fields.set(key, value)
        } else if (
          ts.isPropertyAssignment(prop) &&
          (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
        ) {
          const value = read(prop.initializer)
          if (value === undefined) return
          fields.set(prop.name.text, value)
        } else return
      }
      return fields
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const declaration = scriptDeclaration(node.expression, checker)
      if (!declaration || declaration.getSourceFile() !== root.getSourceFile()) return
      const fn = ts.isFunctionDeclaration(declaration)
        ? declaration
        : ts.isVariableDeclaration(declaration) &&
            ts.isVariableDeclarationList(declaration.parent) &&
            declaration.parent.flags & ts.NodeFlags.Const &&
            declaration.pos < node.pos &&
            declaration.initializer &&
            ts.isArrowFunction(declaration.initializer)
          ? declaration.initializer
          : undefined
      if (
        !fn?.body ||
        fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
        fn.asteriskToken ||
        fn.parameters.length !== node.arguments.length
      )
        return
      const scope = new Map<ts.Declaration, Data>()
      for (const [i, param] of fn.parameters.entries()) {
        if (!ts.isIdentifier(param.name) || param.initializer || param.dotDotDotToken) return
        const value = read(node.arguments[i]!)
        if (value === undefined) return
        scope.set(param, value)
      }
      const body = fn.body
      if (!ts.isBlock(body)) return evaluate(body, scope, depth + 1)
      const [only] = body.statements
      if (body.statements.length === 1 && only && ts.isReturnStatement(only) && only.expression)
        return evaluate(only.expression, scope, depth + 1)
    }
  }
  return evaluate(root, new Map(), 0)
}

function materialize(value: Data, type: ir.Type, context: Context): ir.Expression | undefined {
  if (type.kind === 'optional') return materialize(value, type.of, context)
  if (type.kind === 'string' && typeof value === 'string') return ir.text(value)
  if (type.kind === 'double' && typeof value === 'number') return { kind: 'literal', value, type }
  if (type.kind === 'boolean' && typeof value === 'boolean') return { kind: 'literal', value, type }
  if (type.kind === 'object' && value instanceof Map) {
    const model = context.models.named(type.name)
    if (!model) return
    const fields: ir.ObjectLiteral['fields'] = []
    for (const field of model.fields) {
      const item = value.get(field.name)
      const child =
        item !== undefined
          ? materialize(item, field.type, context)
          : field.type.kind === 'optional'
            ? { kind: 'nothing' as const, type: field.type }
            : undefined
      if (!child) return
      fields.push({ name: field.name, value: child })
    }
    return { kind: 'object', fields, type }
  }
  if (type.kind === 'array' && Array.isArray(value)) {
    const elements: ir.Expression[] = []
    for (const item of value) {
      const child = materialize(item, type.element, context)
      if (!child) return
      elements.push(child)
    }
    return { kind: 'array', elements, type }
  }
  return
}

export function staticData(
  decl: ts.VariableDeclaration,
  context: Context,
  owner: string,
): ir.State | undefined {
  const written = decl.initializer
  if (
    !written ||
    !ts.isIdentifier(decl.name) ||
    !ts.isVariableDeclarationList(decl.parent) ||
    !(decl.parent.flags & ts.NodeFlags.Const) ||
    !ts.isSourceFile(decl.parent.parent.parent)
  )
    return
  const asserted = ts.isAsExpression(written) && written.type.getText() === 'const'
  const value = asserted ? written.expression : written
  if (ts.isCallExpression(value) && context.stores?.nativeScript) {
    const string = literalData(value, context.checker)
    if (typeof string === 'string' && string.startsWith('~/'))
      return {
        name: decl.name.text,
        initial: ir.text(string),
        type: { kind: 'string' },
        span: context.span(decl.name),
      }
  }
  if (!ts.isObjectLiteralExpression(value) && !ts.isArrayLiteralExpression(value)) return
  const name = decl.name.text
  const span = context.span(decl.name)
  const { checker } = context
  let type = supportedType(checker.getTypeAtLocation(decl.name), context)
  if (
    !type &&
    decl.type &&
    ts.isTypeReferenceNode(decl.type) &&
    decl.type.typeName.getText() === 'Readonly' &&
    decl.type.typeArguments?.length === 1
  )
    type = supportedType(checker.getTypeAtLocation(decl.type.typeArguments[0]!), context)
  if (
    !asserted &&
    type?.kind !== 'object' &&
    !(type?.kind === 'array' && type.element.kind === 'object')
  )
    return
  const data = literalData(value, checker)
  if (data === undefined) return
  if (!type && asserted && Array.isArray(data) && data[0] instanceof Map) {
    const fields: ir.Field[] = []
    for (const [key, field] of data[0]) {
      if (typeof field === 'object' || !/^[A-Za-z_]\w*$/.test(key)) return
      fields.push({
        name: key,
        type:
          typeof field === 'string'
            ? { kind: 'string' }
            : typeof field === 'number'
              ? { kind: 'double' }
              : { kind: 'boolean' },
      })
    }
    if (data.some((item) => !(item instanceof Map) || item.size !== fields.length)) return
    const model = owner + name[0]!.toUpperCase() + name.slice(1) + 'Item'
    if (context.models.named(model)) return
    context.models.root.addInstance({ model: { name: model, fields, span }, diagnostics: [] })
    type = { kind: 'array', element: { kind: 'object', name: model } }
  }
  if (!type) return
  const initial = materialize(data, type, context)
  return initial && { name, initial, type, span }
}
