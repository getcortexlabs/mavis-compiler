import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { expr, name, statements, type Context } from './kotlin.js'

/** A `<Socket>` of a screen, as the `MvSocket` composable that keeps it open. */
export function socket(s: ir.Socket, out: ir.Writer, ctx: Context): void {
  out.line('MvSocket(')
  out.indent(() => {
    out.line(`${expr(s.url, ctx)},`)
    if (s.headers) out.line(`headers = ${expr(s.headers, ctx)},`)
    if (s.send && s.trigger)
      out.line(`sending = ${expr(s.send, ctx)}, trigger = (${expr(s.trigger, ctx)}).toDouble(),`)
    for (const [event, count] of [
      ['open', 0],
      ['message', 1],
      ['close', 0],
      ['error', 1],
    ] as const) {
      const handler = s.handlers.find((h) => h.event === event)
      const args = Array.from({ length: count }, (_, i) =>
        handler?.parameters[i] ? name(handler.parameters[i]!) : '_',
      )
      out.line(`${event} = mvEvent@{${args.length ? ' ' + args.join(', ') + ' ->' : ''}`)
      if (handler) out.indent(() => statements(handler.body, out, ctx, 'mvEvent'))
      out.line('},')
    }
  })
  out.line(')')
}
