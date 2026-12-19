import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { binding, type Site } from '../site.js'
import { local } from '../swift.js'
import { expression, primary } from './expression.js'
import { statements } from './statement.js'

/** A `<Socket>` of a screen, as the `MvSocket` modifier that keeps it open. */
export function socket(s: ir.Socket, out: Writer, site: Site): void {
  out.line('.modifier(MvSocket(')
  out.indent(() => {
    out.line(`url: ${expression(s.url, site)},`)
    if (s.headers) out.line(`headers: ${primary(s.headers, site)}.entries,`)
    if (s.send && s.trigger)
      out.line(
        `sending: ${expression(s.send, site)}, trigger: Double(${expression(s.trigger, site)}),`,
      )
    for (const [event, count] of [
      ['open', 0],
      ['message', 1],
      ['close', 0],
      ['error', 1],
    ] as const) {
      const handler = s.handlers.find((h) => h.event === event)
      const args = Array.from({ length: count }, (_, i) =>
        handler?.parameters[i] ? local(handler.parameters[i]!, site) : '_',
      )
      out.line(`${event}: {${args.length ? ' ' + args.join(', ') + ' in' : ''}`)
      if (handler)
        out.indent(() => statements(handler.body, out, binding(site, handler.parameters)))
      out.line(event === 'error' ? '}' : '},')
    }
  })
  out.line('))')
}
