import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { guarded, parsedLocal } from './json.js'
import { routerAction, diagnosticCall } from './route.js'
import { namedFunction, sharedCalled } from '../functions.js'
import { isPromiseChain, nativeCalled } from '../native.js'
import { recover } from '../refusal.js'
import { declareLocal, refuse, type Context, type Emission } from './context.js'
import {
  IN_PLACE,
  awaitedCall,
  caughtError,
  isPending,
  lowerAwaited,
  isFind,
  isJsonAnswer,
  lowerArguments,
  lowerComparator,
  lowerCondition,
  lowerExpression,
  literalArrayLength,
  recordKey,
} from './expression.js'
import { catalogIndex, searchHelper } from './catalog.js'
import { isGlobal } from './builtin.js'
import { lowerDateSetter } from './dates.js'
import { axiosAwaited, isReadResponse, lowerAxios, lowerRequest, webResponse } from './http.js'
import { storeRead } from '../stores.js'
import { frameUpdates } from './frame.js'
import { settingsUpdates } from './settings.js'
import { conform, describeType, lowerType } from './type.js'

const assignments = new Map<ts.SyntaxKind, ir.AssignmentOperator>([
  [ts.SyntaxKind.EqualsToken, '='],
  [ts.SyntaxKind.PlusEqualsToken, '+='],
  [ts.SyntaxKind.MinusEqualsToken, '-='],
  [ts.SyntaxKind.AsteriskEqualsToken, '*='],
  [ts.SyntaxKind.SlashEqualsToken, '/='],
])

const steps = new Map<ts.SyntaxKind, ir.AssignmentOperator>([
  [ts.SyntaxKind.PlusPlusToken, '+='],
  [ts.SyntaxKind.MinusMinusToken, '-='],
])

export function lowerBody(body: ts.ConciseBody, context: Context): ir.Statement[] {
  if (ts.isBlock(body)) {
    const lowered = lowerStatements(body.statements, context)
    const { result } = context
    if (result?.kind !== 'optional' || returns(body)) return lowered
    const missing: ir.Return = {
      kind: 'return',
      value: { kind: 'nothing', type: result },
      span: context.span(body),
    }
    return [...lowered, missing]
  }
  if (!context.result && isPromiseChain(body)) return lowerChain(body, true, context)
  const only = () => (context.result ? giveBack(body, body, context) : lowerEffect(body, context))
  const many = context.result
    ? undefined
    : (frameUpdates(body, context) ??
      settingsUpdates(body, context) ??
      context.bindings.updates?.(body, context))
  return many ?? recover(context.diagnostics, () => [only()]) ?? []
}

/**
 * `response.ok`, or `!response.ok`, of a response of `fetch`: the request fails before what it
 * answers is read when the answer is not ok, so the answer that is read is.
 */
function isResponseOk(node: ts.Expression, context: Context): boolean | undefined {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = isResponseOk(node.operand, context)
    return inner === undefined ? undefined : !inner
  }
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'ok') return undefined
  return webResponse(node.expression, context) ? true : undefined
}

/** Whether every way through the statement ends in a return, so that its end is never reached. */
function returns(node: ts.Statement | undefined): boolean {
  if (!node) return false
  if (ts.isReturnStatement(node)) return true
  if (ts.isBlock(node)) return returns(node.statements.at(-1))
  return ts.isIfStatement(node) && returns(node.thenStatement) && returns(node.elseStatement)
}

/** Whether an expression is written for what it changes, whatever value it also has. */
export function isEffect(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node)) return isEffect(node.expression)
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    return steps.has(node.operator)
  }
  if (ts.isBinaryExpression(node)) return isAssignment(node.operatorToken.kind)
  return ts.isCallExpression(node) && inPlace(node.expression) !== undefined
}

export function lowerStatements(
  statements: readonly ts.Statement[],
  context: Context,
): ir.Statement[] {
  const lowered: ir.Statement[] = []
  for (const statement of statements) {
    lowered.push(...(recover(context.diagnostics, () => lowerStatement(statement, context)) ?? []))
    if (leavesWhereSettled(statement, context)) break
  }
  return lowered
}

/**
 * Whether an `if` that is settled before the app runs always returns or throws, so that what
 * follows it is never reached and is not read.
 */
function leavesWhereSettled(node: ts.Statement, context: Context): boolean {
  if (!ts.isIfStatement(node)) return false
  const known = context.bindings.holds?.(node.expression)
  if (known === undefined) return false
  const taken = known ? node.thenStatement : node.elseStatement
  const last = taken && ts.isBlock(taken) ? taken.statements.at(-1) : taken
  return last !== undefined && (ts.isReturnStatement(last) || ts.isThrowStatement(last))
}

function lowerStatement(node: ts.Statement, context: Context): ir.Statement[] {
  if (ts.isVariableStatement(node)) return lowerVariables(node, context)
  if (ts.isExpressionStatement(node) && isPromiseChain(node.expression)) {
    const block = node.parent
    const isLast = ts.isBlock(block) && block.statements.at(-1) === node
    const closes = isLast && ts.isFunctionLike(block.parent)
    return lowerChain(node.expression, closes, context)
  }
  if (ts.isExpressionStatement(node))
    return (
      storeUpdates(node.expression, context) ??
      frameUpdates(node.expression, context) ??
      settingsUpdates(node.expression, context) ??
      context.bindings.updates?.(node.expression, context) ?? [
        lowerEffect(node.expression, context),
      ]
    )
  if (ts.isForStatement(node)) return [countedLoop(node, context)]
  if (ts.isForOfStatement(node)) return [iteration(node, context)]
  if (ts.isForInStatement(node)) return [keysLoop(node, context)]
  if (ts.isWhileStatement(node) || ts.isDoStatement(node)) return [whileLoop(node, context)]
  if (ts.isLabeledStatement(node)) {
    throw refuse(context, node.label, 'unsupported-statement', 'A label is not supported yet')
  }
  if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
    if (node.label) {
      throw refuse(context, node.label, 'unsupported-statement', 'A label is not supported yet')
    }
    const to = ts.isBreakStatement(node) ? 'break' : 'continue'
    return [{ kind: 'jump', to, span: context.span(node) }]
  }
  if (ts.isIfStatement(node)) {
    const known =
      isResponseOk(node.expression, context) ?? context.bindings.holds?.(node.expression)
    if (known === undefined) return [lowerIf(node, context)]
    const taken = known ? node.thenStatement : node.elseStatement
    if (!taken) return []
    return lowerStatements(ts.isBlock(taken) ? taken.statements : [taken], context)
  }
  if (ts.isTryStatement(node)) return [lowerTry(node, context)]
  if (ts.isThrowStatement(node)) return [lowerThrow(node, context)]
  if (ts.isReturnStatement(node)) {
    if (node.expression) return [giveBack(node.expression, node, context)]
    return [{ kind: 'return', value: undefined, span: context.span(node) }]
  }
  throw unsupported(node, context)
}

/**
 * `load().then((tasks) => …).catch((error) => …).finally(() => …)` closing a function, which
 * waits for what it chains on there, as `await` does, inside a `try` when it catches or finishes.
 */
function lowerChain(node: ts.CallExpression, closes: boolean, outer: Context): ir.Statement[] {
  const fail = (at: ts.Node, message: string): never => {
    throw refuse(outer, at, 'unsupported-statement', message)
  }
  if (!closes || !outer.async) {
    fail(node, 'then, catch and finally close the function they are in: await what finishes later')
  }
  const links = new Map<string, ts.ArrowFunction | ts.FunctionExpression>()
  let base: ts.Expression = node
  const order = ['finally', 'catch', 'then']
  while (isPromiseChain(base)) {
    const access = base.expression as ts.PropertyAccessExpression
    const name = access.name.text
    const [callback, more] = base.arguments
    if (!callback || more || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
      return fail(base, `${name} is given one function, as in .${name}((value) => …)`)
    }
    if (
      links.has(name) ||
      order.indexOf(name) < Math.max(...[...links.keys()].map((key) => order.indexOf(key)), -1)
    ) {
      return fail(
        access.name,
        'A chain is written then, catch and finally, each once, in that order',
      )
    }
    if (callback.parameters.length > (name === 'finally' ? 0 : 1)) {
      return fail(
        callback,
        `The function given to ${name} takes ${name === 'finally' ? 'nothing' : 'one value'}`,
      )
    }
    links.set(name, callback)
    base = access.expression
  }
  while (ts.isParenthesizedExpression(base)) base = base.expression
  if (!ts.isCallExpression(base))
    return fail(base, 'A chain starts on a call to what finishes later')
  const scope = (): Context => ({
    ...outer,
    result: undefined,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
  })
  const caught = links.get('catch')
  const inside = scope()
  if (caught) inside.catching = true
  const body: ir.Statement[] = []
  const then = links.get('then')
  const [taken] = then?.parameters ?? []
  if (taken) {
    if (!ts.isIdentifier(taken.name) || taken.initializer || taken.dotDotDotToken) {
      return fail(taken, 'The function given to then names the value it is given')
    }
    body.push(
      declareVariable(
        taken.name,
        () => lowerAwaited(base as ts.CallExpression, inside),
        base,
        base,
        inside,
      ),
    )
  } else {
    body.push(awaitedEffect(awaitedCall(base, inside), base, inside))
  }
  if (then) body.push(...lowerBody(then.body, inside))
  if (!caught && !links.has('finally')) return body
  let recover: ir.Attempt['recover']
  if (caught) {
    const handling = scope()
    const [named] = caught.parameters
    if (named && !ts.isIdentifier(named.name)) {
      return fail(named, 'Name the error that catch is given')
    }
    const error =
      named && ts.isIdentifier(named.name)
        ? declareLocal(handling, named.name, { kind: 'string' }).name
        : undefined
    recover = { ...(error !== undefined && { error }), body: lowerBody(caught.body, handling) }
  }
  const finished = links.get('finally')
  const always = finished && lowerBody(finished.body, scope())
  if (finished && always && leaves(always)) {
    fail(finished, 'finally cannot return, throw, await or leave a loop around it, for now')
  }
  return [
    {
      kind: 'try',
      body,
      ...(recover && { recover }),
      ...(always && { always }),
      span: outer.span(node),
    },
  ]
}

/**
 * `try` runs on the targets as it does here, but `finally` runs as the block ends, so it cannot
 * leave the block or wait.
 */
function lowerTry(node: ts.TryStatement, outer: Context): ir.Attempt {
  const scope = (catching: boolean | undefined): Context => ({
    ...outer,
    catching,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
  })
  const clause = node.catchClause
  const body = lowerStatements(node.tryBlock.statements, scope(clause ? true : outer.catching))
  let recover: ir.Attempt['recover']
  if (clause) {
    const inside = scope(outer.catching)
    const declared = clause.variableDeclaration
    if (declared && !ts.isIdentifier(declared.name)) {
      throw refuse(outer, declared, 'unsupported-statement', 'Name the error that catch is given')
    }
    const error =
      declared && ts.isIdentifier(declared.name)
        ? declareLocal(inside, declared.name, { kind: 'string' }).name
        : undefined
    recover = {
      ...(error !== undefined && { error }),
      body: lowerStatements(clause.block.statements, inside),
    }
  }
  const finished = node.finallyBlock
  const always = finished && lowerStatements(finished.statements, scope(outer.catching))
  if (finished && always && leaves(always)) {
    throw refuse(
      outer,
      finished,
      'unsupported-statement',
      'finally cannot return, throw, await or leave a loop around it, for now',
    )
  }
  return {
    kind: 'try',
    body,
    ...(recover && { recover }),
    ...(always && { always }),
    span: outer.span(node),
  }
}

/** Whether statements return, throw, wait, or break or continue a loop that is around them. */
function leaves(body: ir.Statement[], isLooping = false): boolean {
  return body.some((node) => {
    switch (node.kind) {
      case 'return':
      case 'throw':
      case 'send':
        return true
      case 'jump':
        return !isLooping
      case 'call':
        return Boolean(node.awaited || node.throws)
      case 'if':
        return leaves(node.then, isLooping) || leaves(node.else, isLooping)
      case 'try':
        return [node.body, node.recover?.body ?? [], node.always ?? []].some((part) =>
          leaves(part, isLooping),
        )
      case 'while':
      case 'iterate':
      case 'loop':
        return leaves(node.body, true) || waits([node])
      default:
        return waits([node])
    }
  })
}

/** Whether statements wait for something, anywhere in them. */
function waits(body: ir.Statement[]): boolean {
  let found = false
  ir.visitStatements(body, {
    expression(node) {
      if (node.kind === 'fetch' || (node.kind === 'invoke' && node.awaited)) found = true
    },
    statement(node) {
      if (node.kind === 'send' || (node.kind === 'call' && node.awaited)) found = true
    },
  })
  return found
}

/** `throw new Error(message)`, or the error that a `catch` was given, thrown again. */
function lowerThrow(node: ts.ThrowStatement, context: Context): ir.Throw {
  if (!context.async && !context.catching && !context.throws) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'throw is written inside a try that catches, or in an async function, for now',
    )
  }
  let thrown = node.expression
  while (ts.isParenthesizedExpression(thrown)) thrown = thrown.expression
  const span = context.span(node)
  const error = caughtError(thrown, context)
  if (error) return { kind: 'throw', message: error, span }
  const written = ts.isNewExpression(thrown) ? (thrown.arguments ?? []) : []
  if (
    !ts.isNewExpression(thrown) ||
    !ts.isIdentifier(thrown.expression) ||
    thrown.expression.text !== 'Error' ||
    written.length > 1
  ) {
    throw refuse(
      context,
      thrown,
      'unsupported-statement',
      'Throw new Error(message), or the error that catch was given',
    )
  }
  const [given] = written
  const message = given
    ? conform(lowerExpression(given, context), { kind: 'string' }, given, context)
    : ir.text('')
  return { kind: 'throw', message, span }
}

function whileLoop(node: ts.WhileStatement | ts.DoStatement, outer: Context): ir.WhileLoop {
  const context: Context = {
    ...outer,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
    checkedIndex: undefined,
  }
  const written = node.statement
  const body = lowerStatements(ts.isBlock(written) ? written.statements : [written], context)
  return {
    kind: 'while',
    condition: lowerCondition(node.expression, outer),
    body,
    ...(ts.isDoStatement(node) && { after: true as const }),
    span: context.span(node),
  }
}

function countedLoop(node: ts.ForStatement, outer: Context): ir.CountedLoop {
  const context: Context = {
    ...outer,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
    checkedIndex: undefined,
  }
  const { initializer, condition, incrementor } = node
  const decl =
    initializer &&
    ts.isVariableDeclarationList(initializer) &&
    initializer.flags & ts.NodeFlags.Let &&
    initializer.declarations.length === 1
      ? initializer.declarations[0]
      : undefined
  if (!decl || !ts.isIdentifier(decl.name) || !condition || !incrementor) {
    throw refuse(
      context,
      node,
      'unsupported-loop',
      'Use a counted for loop with one let counter, condition and step',
    )
  }
  const variable = lowerVariable(decl, context)
  const step = lowerEffect(incrementor, context)
  if (
    !ir.isNumeric(variable.type) ||
    step.kind !== 'assign' ||
    step.target.kind !== 'local' ||
    step.target.name !== variable.name
  )
    throw refuse(
      context,
      incrementor,
      'unsupported-loop',
      'The step must update the numeric loop counter',
    )
  if (variable.value.kind === 'literal' && variable.value.value === 0) {
    context.checkedIndex = checkedLoopIndex(
      decl.name,
      condition,
      incrementor,
      node.statement,
      context,
    )
  }
  const body = lowerStatements(
    ts.isBlock(node.statement) ? node.statement.statements : [node.statement],
    context,
  )
  return {
    kind: 'loop',
    variable,
    condition: lowerCondition(condition, context),
    step,
    body,
    span: context.span(node),
  }
}

/**
 * A `for…of` over an array, or over its `entries()` for the position too. Which elements it goes
 * through is the frontend's to keep: `sharedArrays` refuses a body that could change them.
 */
function iteration(node: ts.ForOfStatement, outer: Context): ir.Iteration {
  const context: Context = {
    ...outer,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
  }
  if (node.awaitModifier) {
    throw refuse(context, node.awaitModifier, 'unsupported-loop', 'for await is not supported')
  }
  const list = node.initializer
  const declaration =
    ts.isVariableDeclarationList(list) &&
    list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const) &&
    list.declarations.length === 1
      ? list.declarations[0]
      : undefined
  const pattern = declaration?.name
  const pair = pattern && ts.isArrayBindingPattern(pattern) ? pattern.elements : undefined
  const record = pair && recordEntriesOf(node.expression, context)
  if (record) return entriesLoop(node, pair, record, context)
  const entries = pair && entriesOf(node.expression)
  const [position, element] = pair?.length === 2 ? pair.map(plainName) : []
  const item = pattern && ts.isIdentifier(pattern) ? pattern : entries && element
  const index = entries && position
  if (!item || (pair && !index)) {
    throw refuse(
      context,
      list,
      'unsupported-loop',
      'for…of declares one name for the element, as in for (const item of items), or the position and the element of entries(), as in for (const [index, item] of items.entries())',
    )
  }
  const of = lowerExpression(entries ?? node.expression, context)
  if (of.type.kind !== 'array') {
    throw refuse(
      context,
      node.expression,
      'unsupported-loop',
      of.type.kind === 'string'
        ? 'for…of over a string goes through its code points, which is not supported yet'
        : `for…of goes over an array for now, and this is ${describeType(of.type)}`,
    )
  }
  const bound = declareLocal(context, item, of.type.element)
  const counted = index && declareLocal(context, index, { kind: 'integer' })
  const body = lowerStatements(
    ts.isBlock(node.statement) ? node.statement.statements : [node.statement],
    context,
  )
  return {
    kind: 'iterate',
    of,
    item: bound.name,
    index: counted?.name,
    body,
    span: context.span(node),
  }
}

/** The record of `Object.entries(record)`. */
function recordEntriesOf(node: ts.Expression, context: Context): ts.Expression | undefined {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return undefined
  const callee = node.expression
  const isEntries =
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'entries' &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === 'Object' &&
    isGlobal(callee.expression, context)
  return isEntries ? node.arguments[0] : undefined
}

/**
 * `for (const [key, value] of Object.entries(record))` goes over the keys, in their order, and
 * reads the value of each. The record is read again for each value, so the loop cannot change it.
 */
function entriesLoop(
  node: ts.ForOfStatement,
  pair: ts.NodeArray<ts.ArrayBindingElement>,
  written: ts.Expression,
  outer: Context,
): ir.Iteration {
  const context: Context = {
    ...outer,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
  }
  const [keyName, valueName] = pair.length === 2 ? pair.map(plainName) : []
  if (!keyName || !valueName) {
    throw refuse(
      context,
      node.initializer,
      'unsupported-loop',
      'Object.entries gives each key with its value, as in for (const [key, value] of Object.entries(record))',
    )
  }
  const of = lowerExpression(written, context)
  if (of.type.kind !== 'map') {
    throw refuse(
      context,
      written,
      'unsupported-loop',
      `Object.entries takes a record, and this is ${describeType(of.type)}`,
    )
  }
  if (!isRead(of)) {
    throw refuse(
      context,
      written,
      'unsupported-loop',
      'Object.entries reads a state, a variable or a field of one, for now: give this record a name first',
    )
  }
  const key = declareLocal(context, keyName, { kind: 'string' })
  const value = declareLocal(context, valueName, of.type.value)
  const found: ir.Lookup = {
    kind: 'lookup',
    of,
    key,
    type: { kind: 'optional', of: of.type.value },
  }
  const read: ir.Let = {
    kind: 'let',
    name: value.name,
    type: value.type,
    value: { kind: 'unwrap', value: found, type: of.type.value },
    mutable: false,
    span: context.span(valueName),
  }
  const body = lowerStatements(
    ts.isBlock(node.statement) ? node.statement.statements : [node.statement],
    context,
  )
  refuseChanging(of, body, written, 'Object.entries', context)
  return {
    kind: 'iterate',
    of: {
      kind: 'recordPart',
      part: 'keys',
      of,
      type: { kind: 'array', element: { kind: 'string' } },
    },
    item: key.name,
    index: undefined,
    body: [read, ...body],
    span: context.span(node),
  }
}

function refuseChanging(
  of: ir.Expression,
  body: ir.Statement[],
  node: ts.Node,
  loop: string,
  context: Context,
): void {
  const written = JSON.stringify(of)
  let changes = false
  ir.visitStatements(body, {
    write(place) {
      if (JSON.stringify(place) === written) changes = true
    },
  })
  if (changes) {
    throw refuse(
      context,
      node,
      'unsupported-loop',
      `A loop over ${loop} cannot change the record it goes over: collect the changes, then make them after the loop`,
    )
  }
}

/** `for (const key in record)` goes over the keys of a record, in their order. */
function keysLoop(node: ts.ForInStatement, outer: Context): ir.Iteration {
  const context: Context = {
    ...outer,
    locals: new Map(outer.locals),
    variables: new Map(outer.variables),
  }
  const list = node.initializer
  const declaration =
    ts.isVariableDeclarationList(list) &&
    list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const) &&
    list.declarations.length === 1
      ? list.declarations[0]
      : undefined
  const name = declaration && ts.isIdentifier(declaration.name) ? declaration.name : undefined
  if (!name) {
    throw refuse(
      context,
      list,
      'unsupported-loop',
      'for…in declares one name for the key, as in for (const key in record)',
    )
  }
  const of = lowerExpression(node.expression, context)
  if (of.type.kind !== 'map') {
    throw refuse(
      context,
      node.expression,
      'unsupported-loop',
      of.type.kind === 'array'
        ? 'for…in goes over the keys of a record: go over an array with for…of'
        : `for…in goes over the keys of a record, and this is ${describeType(of.type)}`,
    )
  }
  const key = declareLocal(context, name, { kind: 'string' })
  const body = lowerStatements(
    ts.isBlock(node.statement) ? node.statement.statements : [node.statement],
    context,
  )
  return {
    kind: 'iterate',
    of: {
      kind: 'recordPart',
      part: 'keys',
      of,
      type: { kind: 'array', element: { kind: 'string' } },
    },
    item: key.name,
    index: undefined,
    body,
    span: context.span(node),
  }
}

/** The array of a call to its `entries()`. */
function entriesOf(node: ts.Expression): ts.Expression | undefined {
  if (!ts.isCallExpression(node) || node.arguments.length > 0 || node.questionDotToken) {
    return undefined
  }
  const callee = node.expression
  const isEntries =
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'entries' &&
    !callee.questionDotToken
  return isEntries ? callee.expression : undefined
}

function plainName(node: ts.ArrayBindingElement): ts.Identifier | undefined {
  if (!ts.isBindingElement(node) || node.initializer || node.dotDotDotToken) return undefined
  return ts.isIdentifier(node.name) ? node.name : undefined
}

/** The counter ranges from zero to a fixed local array's length, one item at a time. */
function checkedLoopIndex(
  counter: ts.Identifier,
  condition: ts.Expression,
  step: ts.Expression,
  body: ts.Statement,
  context: Context,
): Context['checkedIndex'] {
  if (
    !(ts.isPostfixUnaryExpression(step) || ts.isPrefixUnaryExpression(step)) ||
    step.operator !== ts.SyntaxKind.PlusPlusToken ||
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    !ts.isPropertyAccessExpression(condition.right) ||
    condition.right.name.text !== 'length' ||
    !ts.isIdentifier(condition.right.expression)
  )
    return undefined
  const index = context.checker.getSymbolAtLocation(counter)
  const array = context.checker.getSymbolAtLocation(condition.right.expression)
  if (
    !index ||
    !array ||
    context.checker.getSymbolAtLocation(condition.left) !== index ||
    literalArrayLength(array, context) === undefined
  )
    return undefined
  function changesIndex(n: ts.Node): boolean {
    if (ts.isIdentifier(n) && context.checker.getSymbolAtLocation(n) === index) {
      let operand: ts.Node = n
      while (ts.isParenthesizedExpression(operand.parent)) operand = operand.parent
      const parent = operand.parent
      if (
        ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
          steps.has(parent.operator)) ||
        (ts.isBinaryExpression(parent) &&
          parent.left === operand &&
          isAssignment(parent.operatorToken.kind))
      )
        return true
    }
    return ts.forEachChild(n, (child) => changesIndex(child) || undefined) ?? false
  }
  return changesIndex(body) ? undefined : { index, array }
}

function lowerVariables(node: ts.VariableStatement, context: Context): ir.Statement[] {
  const list = node.declarationList
  const declares = list.flags & ts.NodeFlags.BlockScoped
  if (declares !== ts.NodeFlags.Let && declares !== ts.NodeFlags.Const) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'A variable is declared with const or let, for now',
    )
  }
  return list.declarations.flatMap(
    (declaration) =>
      recover(context.diagnostics, () => {
        const authored =
          declares === ts.NodeFlags.Const
            ? context.bindings.declares?.(declaration, context)
            : undefined
        if (authored) return authored
        return declares === ts.NodeFlags.Const && searchHelper(declaration, context)
          ? []
          : declaration.initializer && axiosAwaited(declaration.initializer, context)
            ? [axiosVariable(declaration, context)]
            : ts.isObjectBindingPattern(declaration.name)
              ? destructure(declaration, declaration.name, context)
              : ts.isArrayBindingPattern(declaration.name)
                ? positions(declaration, declaration.name, context)
                : timerCalled(declaration.initializer, context)
                  ? timerVariable(declaration, context)
                  : isReadResponse(declaration, context)
                    ? []
                    : [lowerVariable(declaration, context)]
      }) ?? [],
  )
}

/**
 * `const { a, b: c } = value` reads each field into a variable of its own. The value is read once
 * for each field, so it has to be one that reading does not change: a state, a variable or a
 * field of one of them.
 */
function destructure(
  node: ts.VariableDeclaration,
  pattern: ts.ObjectBindingPattern,
  context: Context,
): ir.Let[] {
  const { initializer } = node
  if (!initializer) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'A variable is one name with a first value, for now',
    )
  }
  const value = lowerExpression(initializer, context)
  if (!isRead(value)) {
    throw refuse(
      context,
      initializer,
      'unsupported-statement',
      'Destructuring reads a state, a variable or a field of one, for now: give this value a name first',
    )
  }
  return fields(pattern, value, context)
}

/**
 * `const [first, second = 0] = items` reads each position. JavaScript gives undefined past the
 * end, so a position is given a value for then, unless the array is a fixed one that has it.
 * `const [a, b] = await Promise.all([…])` waits for the calls together.
 */
function positions(
  node: ts.VariableDeclaration,
  pattern: ts.ArrayBindingPattern,
  context: Context,
): ir.Statement[] {
  const { initializer } = node
  if (!initializer) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'A variable is one name with a first value, for now',
    )
  }
  const together = parallelCalls(initializer, context)
  if (together) return [lowerTogether(together, pattern, initializer, context)]
  const unsupported = (at: ts.Node, message: string) =>
    refuse(context, at, 'unsupported-statement', message)
  const value = lowerExpression(initializer, context)
  if (value.type.kind !== 'array') {
    throw unsupported(
      initializer,
      `Destructuring with [ ] takes the elements of an array, and this is ${describeType(value.type)}`,
    )
  }
  const element = value.type.element
  const statements: ir.Statement[] = []
  let of = value
  if (!isRead(value)) {
    const named = pattern.elements.flatMap((part) =>
      ts.isBindingElement(part) && ts.isIdentifier(part.name) ? [part.name.text] : [],
    )
    const joined = named.map((part, position) =>
      position ? part.charAt(0).toUpperCase() + part.slice(1) : part,
    )
    const name = freshName(joined.join('And') + 'Parts', node, context)
    statements.push({
      kind: 'let',
      name,
      type: value.type,
      value,
      mutable: false,
      span: context.span(initializer),
    })
    of = { kind: 'local', name, type: value.type }
  }
  const length =
    ts.isIdentifier(initializer) &&
    literalArrayLength(context.checker.getSymbolAtLocation(initializer), context)
  pattern.elements.forEach((part, position) => {
    if (ts.isOmittedExpression(part)) return
    if (!ts.isIdentifier(part.name)) {
      throw unsupported(part.name, 'Destructuring inside destructuring is not supported yet')
    }
    if (part.dotDotDotToken) {
      const rest: ir.Slice = {
        kind: 'slice',
        of,
        start: { kind: 'literal', value: position, type: { kind: 'double' } },
        end: undefined,
        type: of.type,
      }
      statements.push(declareVariable(part.name, () => rest, part, part, context))
      return
    }
    const known = typeof length === 'number' && position < length
    if (!part.initializer && !known) {
      throw unsupported(
        part,
        `The array may be shorter, so give ${part.name.text} a value for then, as in [${part.name.text} = …]`,
      )
    }
    if (part.initializer && element.kind === 'optional') {
      throw unsupported(
        part.initializer,
        'A value for a missing element of an array whose elements may be missing is not supported yet',
      )
    }
    const index: ir.Literal = { kind: 'literal', value: position, type: { kind: 'double' } }
    const fallback =
      part.initializer &&
      conform(
        lowerExpression(part.initializer, context, element),
        element,
        part.initializer,
        context,
      )
    const read: ir.Subscript = {
      kind: 'subscript',
      of,
      index,
      ...(fallback && { fallback }),
      type: element,
    }
    statements.push(declareVariable(part.name, () => read, part, part, context))
  })
  return statements
}

/** A name no other declaration in reach has, for a value the code does not name. */
function freshName(wanted: string, at: ts.Node, context: Context): string {
  const taken = (name: string) =>
    context.checker.resolveName(name, at, ts.SymbolFlags.Value, false) !== undefined
  let name = wanted
  for (let count = 2; taken(name); count++) name = `${wanted}${count}`
  return name
}

/** The calls of `await Promise.all([…])`. */
function parallelCalls(
  node: ts.Expression,
  context: Context,
): ts.NodeArray<ts.Expression> | undefined {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (!ts.isAwaitExpression(node)) return undefined
  let call: ts.Expression = node.expression
  while (ts.isParenthesizedExpression(call)) call = call.expression
  if (!ts.isCallExpression(call)) return undefined
  const callee = call.expression
  const isAll =
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'all' &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === 'Promise' &&
    isGlobal(callee.expression, context)
  if (!isAll) return undefined
  const [list, extra] = call.arguments
  if (
    !list ||
    extra ||
    !ts.isArrayLiteralExpression(list) ||
    list.elements.some(ts.isSpreadElement)
  ) {
    throw refuse(
      context,
      call,
      'unsupported-expression',
      'Promise.all takes the calls written in an array, as in Promise.all([loadUser(), loadOrders()])',
    )
  }
  return list.elements
}

/** The calls start at once; each named one gives its result to its variable once all are done. */
function lowerTogether(
  calls: ts.NodeArray<ts.Expression>,
  pattern: ts.ArrayBindingPattern | undefined,
  node: ts.Node,
  context: Context,
): ir.Together {
  const names = pattern?.elements ?? []
  if (names.length > calls.length) {
    throw refuse(
      context,
      names[calls.length]!,
      'unsupported-statement',
      'Promise.all gives one result for each call, and this names more',
    )
  }
  const tasks = calls.map((call, position): ir.Together['tasks'][number] => {
    const part = names[position]
    if (part && !ts.isOmittedExpression(part)) {
      if (part.dotDotDotToken || part.initializer || !ts.isIdentifier(part.name)) {
        throw refuse(
          context,
          part,
          'unsupported-statement',
          'Each result of Promise.all is given a name of its own, as in const [user, orders] = …',
        )
      }
      const written = part.name
      return declareVariable(written, () => lowerTask(call, context), call, part, context)
    }
    let written = call
    while (ts.isParenthesizedExpression(written)) written = written.expression
    if (!ts.isCallExpression(written)) {
      throw refuse(context, call, 'unsupported-statement', 'Promise.all takes calls to wait for')
    }
    const effect = awaitedEffect(awaitedCall(written, context), call, context)
    if (effect.kind === 'send' || !effect.native) return effect
    throw refuse(
      context,
      call,
      'unsupported-statement',
      'Promise.all takes requests and the async functions of the app, for now',
    )
  })
  return { kind: 'together', tasks, span: context.span(node) }
}

function lowerTask(call: ts.Expression, context: Context): ir.Expression {
  let written = call
  while (ts.isParenthesizedExpression(written)) written = written.expression
  if (!ts.isCallExpression(written)) {
    throw refuse(context, call, 'unsupported-statement', 'Promise.all takes calls to wait for')
  }
  return lowerAwaited(written, context)
}

function isRead(node: ir.Expression): boolean {
  if (node.kind === 'member') return isRead(node.of)
  return (
    node.kind === 'state' ||
    node.kind === 'computed' ||
    node.kind === 'prop' ||
    node.kind === 'local'
  )
}

function fields(pattern: ts.ObjectBindingPattern, of: ir.Expression, context: Context): ir.Let[] {
  const model = of.type.kind === 'object' ? context.models.named(of.type.name) : undefined
  if (!model) {
    throw refuse(
      context,
      pattern,
      'unsupported-statement',
      `Destructuring takes the fields of an object, and this is ${describeType(of.type)}: read what it needs one by one`,
    )
  }
  const unsupported = (node: ts.Node, message: string) =>
    refuse(context, node, 'unsupported-statement', message)
  return pattern.elements.flatMap((element) => {
    if (element.dotDotDotToken) {
      throw unsupported(element, 'Destructuring the rest of the fields is not supported yet')
    }
    if (element.initializer) {
      throw unsupported(
        element.initializer,
        'A field of an object is always there, so a value for when it is missing is not supported',
      )
    }
    const key = element.propertyName ?? element.name
    const name = ts.isIdentifier(key) || ts.isStringLiteral(key) ? key.text : undefined
    const field = model.fields.find((candidate) => candidate.name === name)
    if (!field) {
      throw unsupported(key, 'Destructuring names a field of the object, written as it is')
    }
    const member: ir.Member = { kind: 'member', of, name: field.name, type: field.type }
    if (ts.isObjectBindingPattern(element.name)) return fields(element.name, member, context)
    if (!ts.isIdentifier(element.name)) {
      throw unsupported(
        element.name,
        'Destructuring an array is not supported: read its elements as in array[index] ?? fallback',
      )
    }
    return [declareVariable(element.name, () => member, element, element, context)]
  })
}

/**
 * An answer of axios kept in a variable, `const response = await axios.get<Task[]>(url)` or
 * `const { data } = await axios.get<Task[]>(url)`: the variable holds its `data`.
 */
function axiosVariable(node: ts.VariableDeclaration, context: Context): ir.Let {
  const { name, initializer } = node
  const binding = ts.isObjectBindingPattern(name) ? name.elements : undefined
  const [only] = binding ?? []
  const named = ts.isIdentifier(name)
    ? name
    : binding?.length === 1 &&
        only &&
        !only.dotDotDotToken &&
        !only.initializer &&
        ts.isIdentifier(only.name) &&
        (only.propertyName ?? only.name).getText() === 'data'
      ? only.name
      : undefined
  if (!named)
    throw refuse(
      context,
      name,
      'invalid-request',
      'An answer of axios is read as its data, as in const { data } = await axios.get<Task[]>(url)',
    )
  const fetching = lowerAxios(axiosAwaited(initializer!, context)!, context)!
  if (!fetching.type) {
    throw refuse(
      context,
      initializer!,
      'invalid-request',
      'Say what axios answers, as in axios.get<Task[]>(url)',
    )
  }
  const { type, ...request } = fetching
  const value: ir.Fetch = { kind: 'fetch', ...request, type }
  const declared: ir.Let = {
    kind: 'let',
    name: named.text,
    type: value.type,
    value,
    mutable: false,
    span: context.span(node),
  }
  declareLocal(context, named, value.type)
  const symbol = context.checker.getSymbolAtLocation(named)
  if (symbol) context.variables.set(symbol, declared)
  return declared
}

/** The variable is in reach only after its value is read, which cannot name it. */
function lowerVariable(node: ts.VariableDeclaration, context: Context): ir.Let {
  const { name, initializer } = node
  if (!ts.isIdentifier(name) || !initializer) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      ts.isArrayBindingPattern(name) && initializer
        ? 'Destructuring an array is not supported: read its elements as in array[index] ?? fallback'
        : 'A variable is one name with a first value, for now',
    )
  }
  if (node.parent.flags & ts.NodeFlags.Const) {
    const indexed = catalogIndex(initializer, context)
    if (indexed)
      return declareVariable(name, () => indexed, initializer, node, context, indexed.type)
  }
  const parsed = parsedLocal(node, context)
  if (parsed) return parsed
  if (!node.type && isJsonAnswer(initializer, context)) {
    throw refuse(
      context,
      initializer,
      'invalid-request',
      `Say what the answer holds, as in const ${name.text}: Task[] = await response.json()`,
    )
  }
  const query =
    !node.type && node.parent.flags & ts.NodeFlags.Const
      ? context.bindings.routeQuery?.(initializer)
      : undefined
  const value = () => lowerExpression(initializer, context)
  return declareVariable(name, value, initializer, node, context, query?.type)
}

function declareVariable(
  name: ts.Identifier,
  value: () => ir.Expression,
  written: ts.Node,
  node: ts.Node,
  context: Context,
  inferred?: ir.Type,
): ir.Let {
  const type = inferred ?? lowerType(context.checker.getTypeAtLocation(name), name, context)
  const declared: ir.Let = {
    kind: 'let',
    name: name.text,
    type,
    value: conform(value(), type, written, context),
    mutable: false,
    span: context.span(node),
  }
  declareLocal(context, name, type)
  const symbol = context.checker.getSymbolAtLocation(name)
  if (symbol) context.variables.set(symbol, declared)
  return declared
}

function giveBack(value: ts.Expression, node: ts.Node, context: Context): ir.Return {
  if (!context.result) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'Only a function that gives a result can return a value',
    )
  }
  let written = value
  while (ts.isParenthesizedExpression(written)) written = written.expression
  const lowered = isPending(written, context)
    ? lowerAwaited(written, context)
    : lowerExpression(value, context)
  return {
    kind: 'return',
    value: conform(lowered, context.result, value, context),
    span: context.span(node),
  }
}

/** Restrict an optional route query to a finite set of path prefixes.
 * Only a const local may keep this narrowing across an await. */
function routePrefix(test: ts.Expression, context: Context) {
  if (
    !ts.isBinaryExpression(test) ||
    test.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
  )
    return
  const { left, right } = test
  if (
    !ts.isBinaryExpression(left) ||
    left.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
    !ts.isTypeOfExpression(left.left) ||
    !ts.isIdentifier(left.left.expression) ||
    !ts.isStringLiteral(left.right) ||
    left.right.text !== 'string' ||
    !ts.isCallExpression(right) ||
    !ts.isPropertyAccessExpression(right.expression) ||
    right.expression.name.text !== 'test' ||
    right.arguments.length !== 1 ||
    !ts.isRegularExpressionLiteral(right.expression.expression)
  )
    return
  const key = left.left.expression
  const symbol = context.checker.getSymbolAtLocation(key)
  if (!symbol || context.checker.getSymbolAtLocation(right.arguments[0]!) !== symbol) return
  const value = context.locals.get(symbol),
    binding = context.variables.get(symbol)
  if (
    !value ||
    binding?.mutable !== false ||
    value.type.kind !== 'optional' ||
    value.type.of.kind !== 'string'
  )
    return
  const match = /^\/\^\\\/\(([a-zA-Z0-9_-]+(?:\|[a-zA-Z0-9_-]+)*)\)\\\/\/$/.exec(
    right.expression.expression.text,
  )
  if (!match) return
  const of: ir.Coalesce = { kind: 'coalesce', value, fallback: ir.text(''), type: value.type.of }
  const type = { kind: 'boolean' } as const
  const condition = match[1]!
    .split('|')
    .map((name): ir.Expression => ({
      kind: 'match',
      method: 'startsWith',
      of,
      value: ir.text('/' + name + '/'),
      type,
    }))
    .reduce((left, right) => ({ kind: 'logical', operator: '||', left, right, type }))
  const locals = new Map(context.locals)
  locals.delete(symbol)
  return {
    condition,
    scope: { ...context, locals, aliases: new Map(context.aliases).set(symbol, of) },
  }
}

function lowerIf(node: ts.IfStatement, context: Context): ir.If {
  const branch = (statement: ts.Statement | undefined, scope: Context = context) => {
    if (!statement) return []
    return lowerStatements(ts.isBlock(statement) ? statement.statements : [statement], scope)
  }
  const path = routePrefix(node.expression, context)
  const then = branch(node.thenStatement, path?.scope ?? guarded(context, node.expression))
  const otherwise = branch(node.elseStatement)
  return {
    kind: 'if',
    condition: path?.condition ?? lowerCondition(node.expression, context),
    then,
    else: otherwise,
    span: context.span(node),
  }
}

const LOG_LEVELS: Readonly<Record<string, ir.LogLevel>> = {
  log: 'log',
  info: 'info',
  debug: 'debug',
  warn: 'warn',
  error: 'error',
}

/** `console`, as the standard library or Node's types declare it, and not a name of the app. */
function isConsole(node: ts.Expression, context: Context): node is ts.Identifier {
  if (!ts.isIdentifier(node) || node.text !== 'console') return false
  const declarations = context.checker.getSymbolAtLocation(node)?.declarations ?? []
  return (
    isGlobal(node, context) ||
    (declarations.length > 0 &&
      declarations.every((declaration) => {
        const file = declaration.getSourceFile()
        return file.isDeclarationFile && /[\\/]node_modules[\\/]/.test(file.fileName)
      }))
  )
}

/** `console.log(…)` and its levels, which the platform's log keeps under the file's name. */
function lowerLog(node: ts.Expression, context: Context): ir.Log | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return undefined
  const { expression: owner, name } = node.expression
  if (!isConsole(owner, context)) return undefined
  const level = LOG_LEVELS[name.text]
  if (!level)
    throw refuse(
      context,
      name,
      'unsupported-call',
      `console.${name.text} is not supported: write with console.log, info, debug, warn or error`,
    )
  const spread = node.arguments.find(ts.isSpreadElement)
  if (spread)
    throw refuse(context, spread, 'unsupported-call', 'Give console.log each value on its own')
  const file = context.span(node).file
  return {
    kind: 'log',
    level,
    category: file
      .slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1)
      .replace(/\.[^.]+$/, ''),
    message: ir.logText(
      node.arguments.map((argument) => lowerExpression(argument, context)),
      (name) => context.models.named(name),
    ),
    span: context.span(node),
  }
}

function lowerEffect(node: ts.Expression, context: Context): ir.Statement {
  if (ts.isVoidExpression(node) && ts.isCallExpression(node.expression))
    return lowerEffect(node.expression, context)
  if (ts.isParenthesizedExpression(node)) return lowerEffect(node.expression, context)
  if (
    context.stores?.nativeScript &&
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'copyToClipboard' &&
    context.stores.imported(node.expression.expression, '@nativescript/core') === 'Utils' &&
    node.arguments.length === 1
  ) {
    const value = lowerExpression(node.arguments[0]!, context)
    if (value.type.kind !== 'string')
      throw refuse(context, node, 'unsupported-expression', 'Clipboard text must be a string')
    const span = context.span(node)
    context.natives!.ensure(ir.COPY_TO_CLIPBOARD, span)
    return { kind: 'call', native: true, function: ir.COPY_TO_CLIPBOARD, arguments: [value], span }
  }
  if (diagnosticCall(node, 'checkpoint', context)) {
    const span = context.span(node)
    context.natives!.ensure(ir.ROUTE_CHECKPOINT, span)
    return { kind: 'call', native: true, function: ir.ROUTE_CHECKPOINT, arguments: [], span }
  }
  const log = lowerLog(node, context)
  if (log) return log
  const timed =
    lowerTimer(node, context) ?? lowerStopTimer(node, context) ?? lowerSleep(node, context)
  if (timed) return timed
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    const operator = steps.get(node.operator)
    if (operator && ts.isElementAccessExpression(node.operand))
      refuseRecordStep(node.operand, context)
    if (operator) {
      const one: ir.Literal = { kind: 'literal', value: 1, type: { kind: 'double' } }
      return assign(lowerPlace(node.operand, context), operator, one, node, context)
    }
  }
  if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
    const operator = assignments.get(node.operatorToken.kind)
    const record =
      operator && ts.isElementAccessExpression(node.left)
        ? recordPlace(node.left, context)
        : undefined
    if (record && ts.isElementAccessExpression(node.left)) {
      if (operator !== '=') refuseRecordStep(node.left, context)
      const key = recordKey(node.left.argumentExpression, context)
      const { value: type } = record.type
      const value = conform(lowerExpression(node.right, context, type), type, node.right, context)
      return { kind: 'put', target: record.place, key, value, span: context.span(node) }
    }
    if (operator === '=' && timerCalled(node.right, context)) {
      return lowerTimer(node.right, context, lowerPlace(node.left, context))!
    }
    if (operator) {
      const place = lowerPlace(node.left, context)
      if (context.stores?.token(node.left)) {
        if (
          operator !== '=' ||
          !ts.isObjectLiteralExpression(node.right) ||
          node.right.properties.length ||
          place.type.kind !== 'object'
        )
          throw refuse(
            context,
            node,
            'unsupported-store',
            'An opaque identity can only be replaced with a fresh empty object',
          )
        return assign(
          place,
          operator,
          { kind: 'object', fields: [], type: place.type },
          node,
          context,
        )
      }
      const value = lowerExpression(node.right, context)
      const given = operator === '=' ? conform(value, place.type, node.right, context) : value
      return assign(place, operator, given, node, context)
    }
    throw refuse(
      context,
      node.operatorToken,
      'unsupported-operator',
      `The operator ${node.operatorToken.getText()} is not supported yet`,
    )
  }
  if (ts.isAwaitExpression(node)) {
    const call = node.expression
    if (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'back' &&
      context.stores?.isRouter(call.expression.expression) &&
      context.stores.routes.some((r) => r.native)
    )
      return routerAction(call, context)
    const calls = parallelCalls(node, context)
    if (calls) return lowerTogether(calls, undefined, node, context)
    return awaitedEffect(awaitedCall(node, context), node, context)
  }
  if (ts.isDeleteExpression(node)) {
    const removed = node.expression
    const target = ts.isElementAccessExpression(removed) ? recordPlace(removed, context) : undefined
    if (!target || !ts.isElementAccessExpression(removed)) {
      throw refuse(
        context,
        node,
        'unsupported-statement',
        'delete takes a key out of a record, as in delete record[key]',
      )
    }
    const key = recordKey(removed.argumentExpression, context)
    return { kind: 'delete', target: target.place, key, span: context.span(node) }
  }
  if (ts.isCallExpression(node)) {
    const request = lowerRequest(node, context)
    if (request) return request
    const update = context.bindings.update?.(node, context)
    if (update) return update
    const set = lowerDateSetter(node, (date) => lowerPlace(date, context), context)
    if (set) return set
    const routed =
      ts.isPropertyAccessExpression(node.expression) &&
      context.stores?.isRouter(node.expression.expression) === true
    if (routed && context.stores?.routes.some((r) => r.native)) return routerAction(node, context)
    const changed = routed ? undefined : lowerInPlace(node, context)
    if (changed) return changed
    const raised = context.bindings.emission(node)
    if (raised) return lowerEmission(raised, node, context)
    const native = nativeCalled(node, context)
    if (native) {
      return {
        kind: 'call',
        function: native.name,
        native: true,
        arguments: lowerArguments(node, native, context),
        span: context.span(node),
      }
    }
    const own = context.bindings.function(node.expression)
    const called = own ?? sharedCalled(node, context)
    if (called) {
      if (called.throws && !context.catching && !context.async && !context.throws)
        throw refuse(
          context,
          node,
          'unsupported-function',
          'Call this throwing action inside a try with a catch',
        )
      return {
        kind: 'call',
        function: called.name,
        ...(called.throws && { throws: true as const }),
        ...(!own && { shared: true as const }),
        arguments: lowerArguments(node, called, context),
        span: context.span(node),
      }
    }
    refuseCall(node, context)
  }
  throw unsupported(node, context)
}

/**
 * `cart.$reset()`, which gives each state of an options store its first value, and
 * `cart.$patch({ … })` or `cart.$patch((state) => { … })`, which change several states at once.
 */
export function storeUpdates(node: ts.Expression, context: Context): ir.Statement[] | undefined {
  const stores = context.stores
  if (!stores || !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return undefined
  const method = node.expression.name.text
  if (method !== '$reset' && method !== '$patch') return undefined
  const definition = stores.instance(node.expression.expression)
  if (!definition) return undefined
  const span = context.span(node)
  const fail = (at: ts.Node, message: string) => refuse(context, at, 'unsupported-store', message)
  if (method === '$reset') {
    if (!stores.isOptions(definition))
      throw fail(
        node,
        '$reset gives the state of an options store back: a setup store declares a function of its own that does it',
      )
    const states = stores.initials(definition)
    if (!states) throw fail(node, `${node.getText()} cannot be called: its store is refused`)
    const store = stores.nameOf(definition)
    return states.map((state) => ({
      kind: 'assign',
      target: { kind: 'state', name: state.name, store, type: state.type },
      operator: '=',
      value: state.initial,
      span,
    }))
  }
  const [given, ...more] = node.arguments
  if (!given || more.length > 0)
    throw fail(node, '$patch takes an object of the states to change, or a function of the state')
  if (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) {
    if (given.parameters.length !== 1 || !ts.isIdentifier(given.parameters[0]!.name))
      throw fail(
        given,
        'The function of $patch takes the state, as in (state) => { state.count++ }',
      )
    return ts.isBlock(given.body)
      ? lowerStatements(given.body.statements, context)
      : [lowerEffect(given.body, context)]
  }
  if (!ts.isObjectLiteralExpression(given))
    throw fail(given, '$patch takes an object written in place, as in cart.$patch({ count: 0 })')
  return given.properties.flatMap((property) => {
    const written = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    const named = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
    const kept = named !== undefined ? stores.givenRef(definition, named) : undefined
    if (!written || kept?.kind !== 'state')
      throw fail(property, '$patch changes the states of the store, each by its name')
    return patched(kept, written, span, context)
  })
}

/**
 * What `$patch` changes in one place: an object written in place changes the fields it names, as
 * Pinia merges it, and any other value replaces what is there.
 */
function patched(
  place: ir.Place,
  written: ts.Expression,
  span: ir.Span,
  context: Context,
): ir.Statement[] {
  const model =
    place.type.kind === 'object' && ts.isObjectLiteralExpression(written)
      ? context.models.named(place.type.name)
      : undefined
  if (!model || !ts.isObjectLiteralExpression(written)) {
    const value = conform(
      lowerExpression(written, context, place.type),
      place.type,
      written,
      context,
    )
    return [{ kind: 'assign', target: place, operator: '=', value, span }]
  }
  return written.properties.flatMap((property) => {
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined
    const named = property.name && ts.isIdentifier(property.name) ? property.name.text : undefined
    const field = model.fields.find(({ name }) => name === named)
    if (!value || !field)
      throw refuse(
        context,
        property,
        'unsupported-store',
        `$patch changes the fields of ${model.name} by name`,
      )
    const member: ir.Member = { kind: 'member', of: place, name: field.name, type: field.type }
    return patched(member, value, span, context)
  })
}

/** What waiting for one call does, as a statement: a request, or a call of a function. */
function awaitedEffect(
  awaited: ReturnType<typeof awaitedCall>,
  node: ts.Node,
  context: Context,
): ir.Call | ir.Send {
  const span = context.span(node)
  switch (awaited.kind) {
    case 'fetch': {
      const { type: _, ...request } = awaited.fetching
      return { kind: 'send', ...request, span }
    }
    case 'function': {
      const { called, call, shared } = awaited
      return {
        kind: 'call',
        function: called.name,
        ...(shared && { shared: true as const }),
        awaited: true,
        arguments: lowerArguments(call, called, context),
        span,
      }
    }
    case 'native': {
      const { call, native, permission } = awaited
      return {
        kind: 'call',
        function: native.name,
        native: true,
        awaited: true,
        arguments:
          permission === undefined ? lowerArguments(call, native, context) : [ir.text(permission)],
        span,
      }
    }
  }
}

/** The record that a key of is about to be changed in, when it is one. */
function recordPlace(
  node: ts.ElementAccessExpression,
  context: Context,
): { place: ir.Place; type: ir.MapType } | undefined {
  const record = lowerExpression(node.expression, context)
  if (record.type.kind !== 'map') return undefined
  const place =
    record.kind === 'state' || record.kind === 'member'
      ? record
      : variable(node.expression, context)
  if (!place) {
    throw refuse(
      context,
      node.expression,
      'unsupported-statement',
      'Only a record that a state, a variable or a field holds can be changed, for now',
    )
  }
  return { place, type: record.type }
}

function refuseRecordStep(node: ts.ElementAccessExpression, context: Context): void {
  if (lowerExpression(node.expression, context).type.kind !== 'map') return
  const written = node.getText()
  throw refuse(
    context,
    node,
    'unsupported-statement',
    `The record may not have the key, which JavaScript turns into NaN: write ${written} = (${written} ?? 0) + …`,
  )
}

/** A call that cannot be made is refused for what is wrong with it, as it is anywhere else. */
function refuseCall(node: ts.CallExpression, context: Context): void {
  lowerExpression(node, context)
}

function lowerEmission({ event, values }: Emission, node: ts.Node, context: Context): ir.Emit {
  return {
    kind: 'emit',
    event: event.name,
    arguments: event.parameters.flatMap(({ type }, position) => {
      const value = values[position]
      return value ? [conform(lowerExpression(value, context), type, value, context)] : []
    }),
    span: context.span(node),
  }
}

function inPlace(callee: ts.Expression): ts.PropertyAccessExpression | undefined {
  const isMethod = ts.isPropertyAccessExpression(callee) && IN_PLACE.has(callee.name.text)
  return isMethod ? callee : undefined
}

function lowerInPlace(node: ts.CallExpression, context: Context): ir.Statement | undefined {
  const callee = inPlace(node.expression)
  if (!callee) return undefined
  const method = callee.name.text
  const array = lowerExpression(callee.expression, context)
  if (array.type.kind !== 'array') return undefined
  const target =
    array.kind === 'state' || array.kind === 'member' ? array : variable(callee.expression, context)
  if (!target) {
    throw refuse(
      context,
      callee.expression,
      'unsupported-statement',
      `${method} only works on an array that a state, a variable or a field holds, for now`,
    )
  }
  if (method === 'sort') {
    const [given, extra] = node.arguments
    if (extra) {
      throw refuse(
        context,
        extra,
        'unsupported-statement',
        'sort takes the function that compares two elements, and nothing else',
      )
    }
    const compare = lowerComparator(method, given, array.type.element, node, context)
    return { kind: 'sort', target, compare, span: context.span(node) }
  }
  if (method === 'pop' || method === 'shift') {
    if (node.arguments.length) {
      throw refuse(context, node, 'unsupported-statement', `${method} takes nothing`)
    }
    const at = method === 'pop' ? -1 : 0
    const start: ir.Literal = { kind: 'literal', value: at, type: { kind: 'double' } }
    const count: ir.Literal = { kind: 'literal', value: 1, type: { kind: 'double' } }
    return { kind: 'remove', target, start, count, span: context.span(node) }
  }
  const values = node.arguments.map((argument) => {
    if (ts.isSpreadElement(argument)) {
      throw refuse(
        context,
        argument,
        'unsupported-statement',
        `${method} takes its values one by one, for now`,
      )
    }
    return { argument, value: lowerExpression(argument, context) }
  })
  const [first, second, ...others] = values
  if (method === 'push') {
    if (!first || second) {
      throw refuse(context, node, 'unsupported-statement', 'push takes exactly one value for now')
    }
    const value = conform(first.value, array.type.element, first.argument, context)
    return { kind: 'append', target, value, span: context.span(node) }
  }
  if (!first || !second || others.length > 0) {
    throw refuse(
      context,
      node,
      'unsupported-statement',
      'splice takes where to start and how many elements to take out, and puts none in, for now',
    )
  }
  return {
    kind: 'remove',
    target,
    start: first.value,
    count: second.value,
    span: context.span(node),
  }
}

/** A variable about to be changed, which is what makes it mutable. */
function variable(node: ts.Expression, context: Context): ir.LocalReference | undefined {
  if (ts.isParenthesizedExpression(node)) return variable(node.expression, context)
  const symbol = ts.isIdentifier(node) ? context.checker.getSymbolAtLocation(node) : undefined
  const declared = symbol && context.variables.get(symbol)
  if (!declared) return undefined
  declared.mutable = true
  return context.locals.get(symbol)
}

function assign(
  place: ir.Place,
  operator: ir.AssignmentOperator,
  value: ir.Expression,
  node: ts.Node,
  context: Context,
): ir.Assignment {
  const appends = operator === '+=' && place.type.kind === 'string'
  return {
    kind: 'assign',
    target: place,
    operator,
    value: appends ? ir.interpolate([value]) : value,
    span: context.span(node),
  }
}

export function lowerPlace(node: ts.Expression, context: Context): ir.Place {
  if (ts.isParenthesizedExpression(node)) return lowerPlace(node.expression, context)
  const read = context.bindings.read(node) ?? storeRead(node, context)
  if (read?.kind === 'state') return read
  const bound = context.bindings.bound?.(node)
  if (bound) return bound
  const assigned = read ? undefined : variable(node, context)
  if (assigned) return assigned
  if (!read && ts.isPropertyAccessExpression(node)) {
    const member = lowerExpression(node, context)
    if (member.kind === 'member') return member
  }
  throw refuse(
    context,
    node,
    'unsupported-assignment',
    'Only component state, a variable and the fields of an object can be assigned',
  )
}

function isAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
}

function unsupported(node: ts.Node, context: Context) {
  return refuse(
    context,
    node,
    'unsupported-statement',
    `This statement is not supported yet (${ts.SyntaxKind[node.kind]})`,
  )
}

const TIMERS: Readonly<Record<string, boolean>> = { setTimeout: false, setInterval: true }

/** A function of the platform, as the standard library or Node's types declare it. */
export function isPlatform(
  node: ts.Expression,
  names: readonly string[],
  context: Context,
): boolean {
  if (!ts.isIdentifier(node) || !names.includes(node.text)) return false
  const declarations = context.checker.getSymbolAtLocation(node)?.declarations ?? []
  return (
    isGlobal(node, context) ||
    (declarations.length > 0 &&
      declarations.every((declaration) => {
        const file = declaration.getSourceFile()
        return file.isDeclarationFile && /[\\/]node_modules[\\/]/.test(file.fileName)
      }))
  )
}

/** Whether this calls `setTimeout` or `setInterval`. */
function timerCalled(node: ts.Expression | undefined, context: Context): node is ts.CallExpression {
  while (node && ts.isParenthesizedExpression(node)) node = node.expression
  return (
    !!node && ts.isCallExpression(node) && isPlatform(node.expression, Object.keys(TIMERS), context)
  )
}

/** What a timer runs: a function written in place, or one of the component's, by its name. */
function timerBody(work: ts.Expression, context: Context): ir.Statement[] {
  const span = context.span(work)
  if (ts.isArrowFunction(work) || ts.isFunctionExpression(work)) {
    if (work.parameters.length > 0) {
      throw refuse(
        context,
        work.parameters[0]!,
        'unsupported-timer',
        'A timer gives what it runs nothing: write a function without parameters',
      )
    }
    const async = (ts.getCombinedModifierFlags(work) & ts.ModifierFlags.Async) !== 0
    return lowerBody(work.body, { ...context, result: undefined, async })
  }
  const called = namedFunction(work, context)
  if (!called || called.parameters.length > 0 || called.result) {
    throw refuse(
      context,
      work,
      'unsupported-timer',
      'A timer runs a function written in place, or a function of the component that takes nothing and gives nothing back',
    )
  }
  return [
    {
      kind: 'call',
      function: called.name,
      ...(called.shared && { shared: true as const }),
      arguments: [],
      span,
    },
  ]
}

/** `setTimeout(work, ms)` and `setInterval(work, ms)`, with where their number goes. */
function lowerTimer(
  node: ts.Expression,
  context: Context,
  id?: ir.Place,
): ir.StartTimer | undefined {
  if (!timerCalled(node, context)) return undefined
  while (ts.isParenthesizedExpression(node)) node = node.expression
  const call = node as ts.CallExpression
  const name = (call.expression as ts.Identifier).text
  const [work, delay, ...rest] = call.arguments
  if (!work || rest.length > 0) {
    throw refuse(
      context,
      call,
      'unsupported-timer',
      `${name} takes what to run and how many milliseconds to wait, as in ${name}(save, 500)`,
    )
  }
  const waited = delay
    ? conform(lowerExpression(delay, context), { kind: 'double' }, delay, context)
    : ({ kind: 'literal', value: 0, type: { kind: 'double' } } as const)
  return {
    kind: 'startTimer',
    repeats: TIMERS[name]!,
    delay: waited,
    body: timerBody(work, context),
    ...(id && { id }),
    span: context.span(call),
  }
}

/** `const id = setTimeout(…)`: a variable for the number, which the timer is started into. */
function timerVariable(node: ts.VariableDeclaration, context: Context): ir.Statement[] {
  const { name, initializer } = node
  if (!ts.isIdentifier(name) || !initializer) return [lowerVariable(node, context)]
  const zero: ir.Literal = { kind: 'literal', value: 0, type: { kind: 'double' } }
  const declared = declareVariable(name, () => zero, initializer, node, context)
  declared.mutable = true
  const id: ir.LocalReference = { kind: 'local', name: declared.name, type: declared.type }
  return [declared, lowerTimer(initializer, context, id)!]
}

/** `clearTimeout(id)` and `clearInterval(id)`. */
function lowerStopTimer(node: ts.Expression, context: Context): ir.StopTimer | undefined {
  if (!ts.isCallExpression(node)) return undefined
  if (!isPlatform(node.expression, ['clearTimeout', 'clearInterval'], context)) return undefined
  const [id, ...rest] = node.arguments
  if (!id || rest.length > 0) {
    throw refuse(
      context,
      node,
      'unsupported-timer',
      `${node.expression.getText()} takes the number of the timer to stop`,
    )
  }
  return { kind: 'stopTimer', id: lowerExpression(id, context), span: context.span(node) }
}

/** `await new Promise((resolve) => setTimeout(resolve, ms))`, which waits. */
function lowerSleep(node: ts.Expression, context: Context): ir.Sleep | undefined {
  if (!ts.isAwaitExpression(node)) return undefined
  let promise: ts.Expression = node.expression
  while (ts.isParenthesizedExpression(promise)) promise = promise.expression
  if (!ts.isNewExpression(promise) || !isPlatform(promise.expression, ['Promise'], context))
    return undefined
  const [executor] = promise.arguments ?? []
  if (!executor || !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor)))
    return undefined
  const [resolve] = executor.parameters
  if (!resolve || !ts.isIdentifier(resolve.name)) return undefined
  let body: ts.Node = executor.body
  if (ts.isBlock(body) && body.statements.length === 1) {
    const [only] = body.statements
    if (only && ts.isExpressionStatement(only)) body = only.expression
  }
  if (!ts.isCallExpression(body) || !isPlatform(body.expression, ['setTimeout'], context))
    return undefined
  const [work, delay] = body.arguments
  const resolved = resolve.name.text
  const resolves =
    !!work &&
    ((ts.isIdentifier(work) && work.text === resolved) ||
      ((ts.isArrowFunction(work) || ts.isFunctionExpression(work)) &&
        work.parameters.length === 0 &&
        /^\(?\s*\w+\s*\(\s*\)\s*\)?;?$/.test(work.body.getText()) &&
        work.body.getText().includes(resolved)))
  if (!resolves) return undefined
  const waited = delay
    ? conform(lowerExpression(delay, context), { kind: 'double' }, delay, context)
    : ({ kind: 'literal', value: 0, type: { kind: 'double' } } as const)
  return { kind: 'sleep', delay: waited, span: context.span(node) }
}
