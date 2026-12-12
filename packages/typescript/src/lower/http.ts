import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { declareLocal, refuse, type Context } from './context.js'
import { lowerExpression } from './expression.js'
import { lowerBody } from './statement.js'
import { conform, lowerType } from './type.js'

export const HTTP_MODULE = '@rafaelaugusto/mavis-compiler/http'

/** Whether a call calls a function of the HTTP module, imported by name or through a namespace. */
function callsHttp(call: ts.CallExpression, name: string, c: Context): boolean {
  const member = ts.isPropertyAccessExpression(call.expression) ? call.expression : undefined
  const imported = c.checker.getSymbolAtLocation(member?.expression ?? call.expression)
    ?.declarations?.[0]
  const source =
    imported &&
    ts.isImportSpecifier(imported) &&
    !member &&
    (imported.propertyName ?? imported.name).text === name
      ? imported.parent.parent.parent.moduleSpecifier
      : imported && ts.isNamespaceImport(imported) && member?.name.text === name
        ? imported.parent.parent.moduleSpecifier
        : undefined
  return Boolean(source && ts.isStringLiteral(source) && source.text === HTTP_MODULE)
}

/** A request of `fetchJson`, with the type its answer is read as, when it is read at all. */
export type Fetching = Omit<ir.Fetch, 'kind' | 'type'> & { type: ir.Type | undefined }

/** `fetchJson<T>(url, { method, query, body })`, which is awaited. */
export function lowerFetch(call: ts.CallExpression, c: Context): Fetching | undefined {
  if (!callsHttp(call, 'fetchJson', c)) return undefined
  const fail = (node: ts.Node, message: string): never => {
    throw refuse(c, node, 'invalid-request', message)
  }
  const [url, options, ...more] = call.arguments
  if (!url || more.length > 0 || (options && !ts.isObjectLiteralExpression(options)))
    return fail(call, 'Write fetchJson(url) or fetchJson(url, { ... }) with named options')
  const values = new Map<string, ts.Expression>()
  for (const p of options && ts.isObjectLiteralExpression(options) ? options.properties : []) {
    if (
      (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) ||
      !ts.isIdentifier(p.name)
    )
      return fail(p, 'Write each option by name')
    if (!['method', 'query', 'body', 'headers', 'files', 'offline'].includes(p.name.text))
      return fail(p, 'fetchJson takes method, query, body, headers, files and offline')
    values.set(p.name.text, ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer)
  }
  const resolved = c.checker.getResolvedSignature(call)
  const returned = resolved && c.checker.getAwaitedType(resolved.getReturnType())
  const answer =
    !returned || returned.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)
      ? undefined
      : lowerType(returned, call, c)
  return requested(call, url, values, answer, c)
}

/** A request from its url and its options, by name, with the type its answer is read as. */
function requested(
  call: ts.CallExpression,
  url: ts.Expression,
  values: ReadonlyMap<string, ts.Expression>,
  answer: ir.Type | undefined,
  c: Context,
): Fetching {
  const fail = (node: ts.Node, message: string): never => {
    throw refuse(c, node, 'invalid-request', message)
  }
  const method = values.get('method')
  const verb = !method ? 'GET' : ts.isStringLiteral(method) ? method.text : ''
  if (verb !== 'GET' && verb !== 'PATCH' && verb !== 'POST' && verb !== 'DELETE')
    return fail(method ?? call, 'Write GET, POST, PATCH or DELETE as a literal method')
  const sends = verb === 'POST' || verb === 'PATCH'
  if (
    (values.has('body') && !sends) ||
    (sends && !values.has('body') && !values.has('files')) ||
    (verb !== 'GET' && values.has('query'))
  )
    return fail(call, 'Only GET takes query, and POST and PATCH need body')
  if (values.has('files') && !sends)
    return fail(values.get('files')!, 'Only POST and PATCH send files')
  const offline = values.get('offline')
  if (
    offline &&
    offline.kind !== ts.SyntaxKind.TrueKeyword &&
    offline.kind !== ts.SyntaxKind.FalseKeyword
  )
    return fail(offline, 'Write offline: true, so that the source shows which requests are kept')
  const kept = offline?.kind === ts.SyntaxKind.TrueKeyword
  if (kept && verb !== 'GET')
    return fail(offline!, 'Only a GET answers from what it kept when the network fails')
  const query = values.get('query'),
    body = values.get('body'),
    headers = values.get('headers'),
    files = values.get('files')
  return {
    method: verb,
    url: conform(lowerExpression(url, c), { kind: 'string' }, url, c),
    ...(query && { query: conform(lowerExpression(query, c), { kind: 'string' }, query, c) }),
    ...(body && { body: lowerExpression(body, c) }),
    ...(headers && { headers: lowerHeaders(headers, c) }),
    ...(files && { files: lowerFiles(files, c) }),
    ...(kept && { offline: true as const }),
    type: answer,
  }
}

/** `fetch(url, init)`, the web's own, which the module of the language declares. */
export function isWebFetch(node: ts.Expression, c: Context): node is ts.CallExpression {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false
  if (node.expression.text !== 'fetch') return false
  const declarations = c.checker.getSymbolAtLocation(node.expression)?.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every((declaration) =>
      c.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    )
  )
}

/**
 * The call to `fetch` whose response a node is: `(await fetch(url))`, or a variable that keeps
 * it, as `const response = await fetch(url)`.
 */
export function webResponse(node: ts.Expression, c: Context): ts.CallExpression | undefined {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (ts.isAwaitExpression(node)) {
    let inner: ts.Expression = node.expression
    while (ts.isParenthesizedExpression(inner)) inner = inner.expression
    return isWebFetch(inner, c) ? inner : undefined
  }
  if (!ts.isIdentifier(node)) return undefined
  const declaration = c.checker.getSymbolAtLocation(node)?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer)
    return undefined
  return webResponse(declaration.initializer, c)
}

/** Whether a variable keeps a response that is read with `.json()`, which is when it is sent. */
export function isReadResponse(declaration: ts.VariableDeclaration, c: Context): boolean {
  if (!ts.isIdentifier(declaration.name) || !declaration.initializer) return false
  if (!webResponse(declaration.initializer, c)) return false
  const symbol = c.checker.getSymbolAtLocation(declaration.name)
  let isRead = false
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'json' &&
      ts.isIdentifier(node.expression) &&
      c.checker.getSymbolAtLocation(node.expression) === symbol
    )
      isRead = true
    ts.forEachChild(node, visit)
  }
  let scope: ts.Node = declaration
  while (!ts.isBlock(scope) && !ts.isSourceFile(scope) && scope.parent) scope = scope.parent
  visit(scope)
  return isRead
}

/**
 * A request written with `fetch`, as `fetchJson` writes it: `method`, `headers`, and a `body`
 * of `JSON.stringify(value)`.
 */
export function webFetching(
  call: ts.CallExpression,
  answer: ir.Type | undefined,
  c: Context,
): Fetching {
  const fail = (node: ts.Node, message: string): never => {
    throw refuse(c, node, 'invalid-request', message)
  }
  const [url, init, ...more] = call.arguments
  if (!url || more.length > 0 || (init && !ts.isObjectLiteralExpression(init)))
    return fail(
      call,
      'Write fetch(url) or fetch(url, { method, headers, body }) with named options',
    )
  const values = new Map<string, ts.Expression>()
  for (const p of init && ts.isObjectLiteralExpression(init) ? init.properties : []) {
    if (
      (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) ||
      !ts.isIdentifier(p.name)
    )
      return fail(p, 'Write each option by name')
    if (!['method', 'headers', 'body'].includes(p.name.text))
      return fail(p, 'fetch takes method, headers and body: fetchJson takes the rest')
    const value = ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer
    if (p.name.text === 'body') {
      const [sent, extra] = ts.isCallExpression(value) ? value.arguments : []
      const isJson =
        ts.isCallExpression(value) &&
        ts.isPropertyAccessExpression(value.expression) &&
        ts.isIdentifier(value.expression.expression) &&
        value.expression.expression.text === 'JSON' &&
        value.expression.name.text === 'stringify'
      if (!isJson || !sent || extra)
        return fail(value, 'fetch sends JSON: give the body as JSON.stringify(value)')
      values.set('body', sent)
      continue
    }
    values.set(p.name.text, value)
  }
  return requested(call, url, values, answer, c)
}

/** `await response.json()`, read as the type that what it is given to holds. */
export function lowerWebAnswer(
  call: ts.CallExpression,
  awaited: ts.Expression,
  c: Context,
): Fetching | undefined {
  const reads = call.expression
  if (!ts.isPropertyAccessExpression(reads) || reads.name.text !== 'json') return undefined
  const source = webResponse(reads.expression, c)
  if (!source) return undefined
  const contextual = c.checker.getContextualType(awaited)
  if (!contextual || contextual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
    throw refuse(
      c,
      awaited,
      'invalid-request',
      'Say what the answer holds, as in const tasks: Task[] = await response.json()',
    )
  return webFetching(source, lowerType(contextual, awaited, c), c)
}

const HEADERS: ir.MapType = { kind: 'map', value: { kind: 'string' } }

/** The headers of a request, a record of texts, as `{ Authorization: \`Bearer ${token}\` }`. */
function lowerHeaders(node: ts.Expression, c: Context): ir.Expression {
  const value = lowerExpression(node, c, HEADERS)
  if (!ir.sameType(value.type, HEADERS))
    throw refuse(
      c,
      node,
      'invalid-request',
      'headers is a record of texts, as { Authorization: `Bearer ${token}` }',
    )
  return value
}

/** The files of a request, a record of their URLs, as `{ photo }` with photo from pickPhoto. */
function lowerFiles(node: ts.Expression, c: Context): ir.Expression {
  const value = lowerExpression(node, c)
  if (!ir.sameType(value.type, HEADERS))
    throw refuse(
      c,
      node,
      'invalid-request',
      'files is a record of the file: URLs to send by the name of their field, as { photo }',
    )
  return value
}

export function lowerRequest(call: ts.CallExpression, c: Context): ir.HttpCall | undefined {
  if (!callsHttp(call, 'request', c)) return
  const fail = (node: ts.Node, message: string): never => {
    throw refuse(c, node, 'invalid-request', message)
  }
  const [url, options] = call.arguments
  if (!url || !options || !ts.isObjectLiteralExpression(options))
    return fail(call, 'Write request(url, { ... }) with named options')
  const values = new Map<string, ts.Expression>()
  for (const p of options.properties) {
    if (
      (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) ||
      !ts.isIdentifier(p.name)
    )
      return fail(p, 'Write each request option by name')
    values.set(p.name.text, ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer)
  }
  const method = values.get('method')
  const verb = !method ? 'GET' : ts.isStringLiteral(method) ? method.text : ''
  if (verb !== 'GET' && verb !== 'PATCH' && verb !== 'POST' && verb !== 'DELETE')
    return fail(method ?? call, 'Write GET, POST, PATCH or DELETE as a literal method')
  if (
    values.has('body') !== (verb === 'POST' || verb === 'PATCH') ||
    (verb !== 'GET' && values.has('query')) ||
    (verb === 'GET' && !values.has('onData'))
  )
    return fail(call, 'GET needs onData, only GET takes query, and POST and PATCH need body')
  const declared = call.typeArguments?.[0]
  const responseType = (parameter: ir.Type) => {
    if (!declared) return parameter
    const type = lowerType(c.checker.getTypeFromTypeNode(declared), declared, c)
    if (!ir.sameType(type, parameter))
      return fail(declared, 'onData must accept the declared response model')
    return type
  }
  const handlers: ir.Handler[] = []
  let result: ir.Type | undefined
  const events = new Map([
    ['onData', 'data'],
    ['onStart', 'start'],
    ['onSuccess', 'success'],
    ['onError', 'error'],
    ['onFieldError', 'fieldError'],
  ])
  for (const [key, value] of values) {
    if (['method', 'body', 'query', 'headers'].includes(key)) continue
    const event = events.get(key)
    if (!event) return fail(value, 'Unknown request option ' + key)
    const setter = c.bindings.setter?.(value)
    if (setter && (event === 'data' || (event === 'error' && setter.type.kind === 'string'))) {
      const parameter = '__mvArgument0'
      const type = setter.type
      if (event === 'data') result = responseType(type)
      handlers.push({
        event,
        parameters: [parameter],
        body: [
          {
            kind: 'assign',
            operator: '=',
            target: { ...setter },
            value: { kind: 'local', name: parameter, type },
            span: c.span(value),
          },
        ],
      })
      continue
    }
    const signature = c.checker.getSignaturesOfType(
      c.checker.getTypeAtLocation(value),
      ts.SignatureKind.Call,
    )[0]
    const params = signature?.parameters ?? []
    const types = params.map((p) =>
      lowerType(c.checker.getTypeOfSymbolAtLocation(p, value), value, c),
    )
    const arity = event === 'data' || event === 'error' ? 1 : event === 'fieldError' ? 2 : 0
    if (params.length > arity || (event === 'data' && params.length !== 1))
      return fail(
        value,
        'onData takes one typed response; other callbacks may omit unused arguments',
      )
    if (event === 'data') result = responseType(types[0]!)
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) {
      if (
        value.asteriskToken ||
        value.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
      )
        return fail(value, 'Use a synchronous native request callback')
      const inside = {
        ...c,
        result: undefined,
        async: undefined,
        catching: undefined,
        locals: new Map(c.locals),
        variables: new Map(c.variables),
      }
      const parameters = value.parameters.map((p, i) => {
        if (!ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken)
          return fail(p, 'Name each callback parameter')
        return declareLocal(inside, p.name, types[i]!).name
      })
      handlers.push({ event, parameters, body: lowerBody(value.body, inside) })
    } else {
      const fn = c.bindings.function(value)
      if (!fn) return fail(value, 'Use a component function or an inline callback')
      const args = types.map((type, i) => ({
        kind: 'local' as const,
        type,
        name: '__mvArgument' + i,
      }))
      handlers.push({
        event,
        parameters: args.map((p) => p.name),
        body: [{ kind: 'call', function: fn.name, arguments: args, span: c.span(value) }],
      })
    }
  }
  const query = values.get('query'),
    body = values.get('body'),
    headers = values.get('headers')
  return {
    kind: 'http',
    method: verb,
    url: lowerExpression(url, c),
    ...(query && { query: lowerExpression(query, c) }),
    ...(body && { body: lowerExpression(body, c) }),
    ...(headers && { headers: lowerHeaders(headers, c) }),
    ...(result && { result }),
    handlers,
    span: c.span(call),
  }
}
