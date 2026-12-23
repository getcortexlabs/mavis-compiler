import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { namedFunction } from './functions.js'
import { endsInChain } from './native.js'
import { refuse, type Context } from './lower/context.js'
import { isPlatform, lowerBody } from './lower/statement.js'

const TRUE: ir.Literal = { kind: 'literal', value: true, type: { kind: 'boolean' } }

/**
 * What `onMounted` runs, once the component is on the screen: a function of the component, which
 * a watcher of nothing that runs at once calls. An async one starts and goes on by itself.
 */
export function lowerMounted(
  call: ts.CallExpression,
  index: number,
  c: Context,
): { declaration?: ir.FunctionDeclaration; watcher: ir.Watcher } {
  const [run, extra] = call.arguments
  if (!run || extra) throw refuse(c, call, 'unsupported-lifecycle', SHAPE)
  const span = c.span(run)
  const watcher = (name: string, shared?: true): ir.Watcher => ({
    sameValue: true,
    immediate: true,
    sources: [{ source: TRUE, value: undefined, previous: undefined }],
    body: [{ kind: 'call', function: name, ...(shared && { shared }), arguments: [], span }],
    span,
  })
  if (ts.isArrowFunction(run) || ts.isFunctionExpression(run)) {
    if (run.parameters.length > 0 || run.asteriskToken)
      throw refuse(c, run, 'unsupported-lifecycle', SHAPE)
    const async =
      (ts.getCombinedModifierFlags(run) & ts.ModifierFlags.Async) !== 0 || endsInChain(run)
    const name = `${ir.MOUNTED}${index}`
    return {
      declaration: {
        name,
        ...(async && { async }),
        parameters: [],
        result: undefined,
        body: lowerBody(run.body, { ...c, result: undefined, async }),
        span,
      },
      watcher: watcher(name),
    }
  }
  const called = namedFunction(run, c)
  if (!called || called.parameters.length > 0) throw refuse(c, run, 'unsupported-lifecycle', SHAPE)
  return { watcher: watcher(called.name, called.shared) }
}

const SHAPE =
  'onMounted takes a function without parameters, written in place or of the component by its name'

/**
 * Whether a function only stops timers, as `onUnmounted` and the cleanup of an effect do: a timer
 * that a component starts stops when the component leaves the screen, so there is nothing more
 * to do.
 */
export function onlyStopsTimers(
  node: ts.Node | undefined,
  c: Context,
  /** Whether a call stops something else that stops by itself when the component leaves. */
  also?: (call: ts.CallExpression) => boolean,
): boolean {
  if (!node || !(ts.isArrowFunction(node) || ts.isFunctionExpression(node))) return false
  if (node.parameters.length > 0) return false
  const stops = (statement: ts.Node): boolean => {
    if (ts.isExpressionStatement(statement)) return stops(statement.expression)
    if (ts.isIfStatement(statement))
      return (
        stops(statement.thenStatement) &&
        (!statement.elseStatement || stops(statement.elseStatement))
      )
    if (ts.isBlock(statement)) return statement.statements.every(stops)
    return (
      ts.isCallExpression(statement) &&
      (isPlatform(statement.expression, ['clearTimeout', 'clearInterval'], c) ||
        also?.(statement) === true)
    )
  }
  return stops(node.body)
}

/**
 * The statements without the variables that keep the number of a timer nobody reads, as in an
 * effect whose cleanup stopped it: the timer is started and its number dropped.
 */
export function withoutUnreadTimers(body: ir.Statement[]): ir.Statement[] {
  const kept = (s: ir.Statement): string | undefined =>
    s.kind === 'startTimer' && s.id?.kind === 'local' ? s.id.name : undefined
  const read = new Set<string>()
  const rest = body.map((s): ir.Statement => {
    if (s.kind !== 'startTimer' || !kept(s)) return s
    const { id: _, ...started } = s
    return started
  })
  ir.visitStatements(rest, {
    expression(e) {
      if (e.kind === 'local') read.add(e.name)
    },
  })
  const unread = new Set(body.flatMap((s) => kept(s) ?? []).filter((name) => !read.has(name)))
  return body.flatMap((s): ir.Statement[] => {
    if (s.kind === 'let' && unread.has(s.name)) return []
    if (s.kind === 'startTimer' && unread.has(kept(s) ?? '')) {
      const { id: _, ...started } = s
      return [started]
    }
    return [s]
  })
}
