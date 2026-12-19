import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { expr, name, quote, statements, type Context } from './kotlin.js'
import { codec } from './storage.js'

export function http(r: ir.HttpRequest | ir.HttpCall, out: ir.Writer, ctx: Context): void {
  const call = 'kind' in r
  out.line(
    call
      ? `${ctx.owner}.${ir.httpSlot(r.span)}.send(`
      : `${r.refreshable ? 'val __mvRefresh = ' : ''}MvRequest(`,
  )
  out.indent(() => {
    out.line(
      `${quote(r.method)}, ${expr(r.url, ctx)}, ${r.query ? expr(r.query, ctx) : 'null'},${call ? '' : ` ${r.trigger ? `(${expr(r.trigger, ctx)}).toDouble()` : '0.0'},`}`,
    )
    if (r.headers) out.line(`headers = ${expr(r.headers, ctx)},`)
    const encoded =
      r.body && `${codec(r.body.type, ctx)}.encode(${expr(r.body, ctx)}, true).toString()`
    if (call && encoded)
      out.line(`body = run { val payload = runCatching { ${encoded} }; { payload.getOrThrow() } },`)
    else out.line(`body = { ${encoded ?? 'null'} },`)
    const control = !call ? r.response : undefined
    const data = call && r.handlers.find((h) => h.event === 'data')
    const result = control ? ir.controlRead(control).type : call ? r.result : undefined
    if (result) {
      const parameter = data
        ? data.parameters[0]
        : control?.kind === 'binding'
          ? control.parameter
          : undefined
      const raw = parameter === '__mvJSON' ? '__mvBody' : '__mvJSON'
      out.line(`receive = mvReceive@{ ${raw} ->`)
      out.indent(() => {
        const decoded = `${codec(result, ctx)}.decode(kotlinx.serialization.json.Json.parseToJsonElement(${raw}), true)`
        if (parameter) {
          out.line(`val ${name(parameter)} = ${decoded}`)
          statements(
            data ? data.body : control?.kind === 'binding' ? control.body : [],
            out,
            ctx,
            'mvReceive',
          )
        } else if (control && control.kind !== 'binding')
          out.line(`${expr(control, ctx)} = ${decoded}`)
      })
      out.line('},')
    } else out.line('receive = { _ -> },')
    for (const [event, count] of [
      ['start', 0],
      ['success', 0],
      ['fieldError', 2],
      ['error', 1],
    ] as const) {
      const handler = r.handlers.find((h) => h.event === event)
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
