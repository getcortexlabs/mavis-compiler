import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'
import { shape } from './shape.js'
import type { Context } from './lower/context.js'
import { isStandard } from './lower/type.js'

/** Match the bounded delivery protocol. Unrecognised branches, extra effects and
 * alternate authorizers must go through ordinary lowering and its diagnostics. */
function protocol(fn: ts.FunctionDeclaration) {
  const body = fn.body?.statements
  const [path, source] = fn.parameters
  if (
    !body ||
    body.length !== 3 ||
    !path ||
    !ts.isIdentifier(path.name) ||
    !source ||
    !ts.isIdentifier(source.name) ||
    source.name.text !== 'source' ||
    fn.parameters.length !== 2 ||
    !fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
  )
    return
  const names = new Map([['$path', path.name.text]])
  const match = (s: ts.Node, pattern: string) => shape(s, '()=>{' + pattern + '}', names)
  const attempt = body[2]!
  if (
    !match(body[0]!, 'if ($busy.value) return') ||
    !match(body[1]!, '$busy.value = true') ||
    !ts.isTryStatement(attempt) ||
    !attempt.catchClause ||
    !attempt.finallyBlock ||
    !match(attempt.finallyBlock, '$busy.value = false')
  )
    return
  const error = attempt.catchClause.variableDeclaration?.name
  if (!error || !ts.isIdentifier(error)) return
  names.set('$error', error.text)
  if (
    !match(
      attempt.catchClause.block,
      `await $dialogs.alert({
    title: '$title', message: $error instanceof Error ? $error.message : '$fallback', okButtonText:'$ok'
  })`,
    )
  )
    return

  const steps = attempt.tryBlock.statements
  if (
    steps.length !== 8 ||
    !match(steps[0]!, "const frame = $path.startsWith('$prefix') ? '$primary' : '$other'") ||
    !match(
      steps[1]!,
      "const $request = {version:1,source,destination:{route:$path},target:{frame},delivery:{scope:'$scope',id:`${Date.now()}-${++$counter}`},options:{withParents:true}}",
    ) ||
    !match(
      steps[2]!,
      `const $input = source === 'notification' ? $notify(
        {version:1,destination:$request.destination},
        {target:$request.target,delivery:$request.delivery,options:$request.options}):$request`,
    ) ||
    !match(steps[3]!, "if ('status' in $input) throw new Error('$invalid')") ||
    !match(steps[4]!, 'let $result') ||
    !match(steps[6]!, "if ($result.status === 'ignored') throw new Error('$ignored')") ||
    !match(steps[7]!, "if (!$result.failure && source === 'notification') $received.value=true")
  )
    return

  const branch = steps[5]!
  if (
    !ts.isIfStatement(branch) ||
    !branch.elseStatement ||
    !ts.isBlock(branch.thenStatement) ||
    !shape(branch.expression, '!$session.value', names) ||
    !match(branch.elseStatement, '$result=await $router.openIntent($input)')
  )
    return
  const pending = branch.thenStatement.statements
  if (
    pending.length !== 3 ||
    !match(
      pending[0]!,
      `const $pending=$router.suspendIntent($input,{
     scope:$identity,authorize:()=>$session.value,maxAge:$limit})`,
    ) ||
    !match(pending[1]!, "if ($pending.status !== 'suspended') throw new Error('$unavailable')") ||
    !match(
      pending[2]!,
      `try {
      const $approved=await $router.pushForResult<boolean>('$login',{frame:$selected.value,props:{
        reason:$path.startsWith('$prefix')?'$firstReason':'$otherReason'}})
      if (!$approved || !$session.value) return
      $result=await $pending.resume()
    } finally { $pending.cancel() }`,
    )
  )
    return
  return names
}

/** A private counter used exclusively for a unique delivery ID. Only one
 * request can be in flight. Its native invocation owns that delivery. */
export function intentCounter(d: ts.VariableDeclaration, checker: ts.TypeChecker) {
  if (
    !ts.isIdentifier(d.name) ||
    !d.initializer ||
    !ts.isNumericLiteral(d.initializer) ||
    d.initializer.text !== '0' ||
    ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Export
  )
    return false
  const name = d.name.text,
    symbol = checker.getSymbolAtLocation(d.name)
  if (!symbol) return false
  let uses = 0
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n) && n !== d.name && checker.getSymbolAtLocation(n) === symbol) uses++
    ts.forEachChild(n, visit)
  }
  visit(d.getSourceFile())
  return (
    uses === 1 &&
    d
      .getSourceFile()
      .statements.some((s) => ts.isFunctionDeclaration(s) && protocol(s)?.get('$counter') === name)
  )
}

export function lowerIntent(
  fn: ts.FunctionDeclaration,
  context: Context,
): ir.Statement[] | undefined {
  const stores = context.stores
  const names = protocol(fn)
  if (!stores || !names || !fn.body || stores.routeIntent) return
  const identifiers = new Map<string, ts.Identifier>()
  const collect = (node: ts.Node) => {
    if (
      ts.isIdentifier(node) &&
      !identifiers.has(node.text) &&
      !(ts.isPropertyAssignment(node.parent) && node.parent.name === node) &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
    )
      identifiers.set(node.text, node)
    ts.forEachChild(node, collect)
  }
  collect(fn.body)
  const text = (key: string) => names.get('$' + key)!
  const id = (key: string) => identifiers.get(text(key))!
  if (
    !stores.isRouter(id('router')) ||
    stores.imported(id('notify'), 'vue-router-ns') !== 'notificationIntent' ||
    stores.imported(id('dialogs'), '@nativescript/core') !== 'Dialogs' ||
    !['Date', 'Error'].every((n) =>
      isStandard(context.checker.getSymbolAtLocation(identifiers.get(n)!)),
    )
  )
    return
  const counter = context.checker.getSymbolAtLocation(id('counter'))?.valueDeclaration
  if (
    !counter ||
    !ts.isVariableDeclaration(counter) ||
    !(counter.parent.flags & ts.NodeFlags.Let) ||
    !intentCounter(counter, context.checker)
  )
    return
  const state = (key: string, kind: string) => {
    const ref = stores.of(id(key))
    return ref?.kind === 'state' && ref.type.kind === kind ? ref : undefined
  }
  const busy = state('busy', 'boolean'),
    session = state('session', 'boolean'),
    selected = state('selected', 'string'),
    received = state('received', 'boolean')
  const identity = stores.tokenGetter(id('identity'))
  const maxAge = Number(text('limit'))
  if (
    !busy ||
    !session ||
    !selected ||
    !received ||
    !identity ||
    !text('scope') ||
    !Number.isSafeInteger(maxAge) ||
    maxAge <= 0
  )
    return
  const span = context.span(fn)
  stores.routeIntent = {
    span,
    value: {
      busy,
      session,
      selected,
      received,
      identity,
      maxAge,
      login: text('login'),
      prefix: text('prefix'),
      primary: { frame: text('primary'), reason: text('firstReason') },
      other: { frame: text('other'), reason: text('otherReason') },
      invalid: text('invalid'),
      unavailable: text('unavailable'),
      ignored: text('ignored'),
      alert: { title: text('title'), ok: text('ok'), fallback: text('fallback') },
    },
  }
  return [
    {
      kind: 'call',
      function: 'mvOpenIntent',
      native: true,
      awaited: true,
      arguments: fn.parameters.map((p) => ({
        kind: 'local',
        name: (p.name as ts.Identifier).text,
        type: { kind: 'string' },
      })),
      span,
    },
  ]
}
