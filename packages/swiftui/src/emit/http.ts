import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { binding, type Site } from '../site.js'
import { local, typeName } from '../swift.js'
import { expression, primary } from './expression.js'
import { projected } from './place.js'
import { statements } from './statement.js'

export function http(r: ir.HttpRequest | ir.HttpCall, out: Writer, site: Site): void {
  const call = 'kind' in r
  out.line(call ? `self.${ir.httpSlot(r.span)}.run(MvRequest.Operation(` : '.modifier(MvRequest(')
  out.indent(() => {
    out.line(
      `method: "${r.method}", url: ${expression(r.url, site)}, query: ${r.query ? expression(r.query, site) : 'nil'},`,
    )
    if (r.headers) out.line(`headers: ${primary(r.headers, site)}.entries,`)
    if (!call)
      out.line(
        `trigger: ${r.trigger ? `Double(${expression(r.trigger, site)})` : '0'}, refreshable: ${r.refreshable},`,
      )
    const encoded = r.body && `try Foundation.JSONEncoder().encode(${expression(r.body, site)})`
    if (call && r.body) out.line(`bodyData: MvRequest.bodyData(${expression(r.body, site)}),`)
    else out.line(`bodyData: { ${encoded ?? 'nil'} },`)
    const response = !call ? r.response : undefined
    const data = call && r.handlers.find((h) => h.event === 'data')
    const result = response ? ir.controlRead(response).type : call ? r.result : undefined
    if (result) {
      const parameter = data
        ? data.parameters[0]
        : response?.kind === 'binding'
          ? response.parameter
          : undefined
      const raw = parameter === '__mvData' ? '__mvBody' : '__mvData'
      out.line(`receive: { ${raw} in`)
      out.indent(() => {
        const decoded = `try Foundation.JSONDecoder().decode(${typeName(result)}.self, from: ${raw})`
        if (parameter) {
          out.line(`let ${local(parameter, site)} = ${decoded}`)
          statements(
            data ? data.body : response?.kind === 'binding' ? response.body : [],
            out,
            binding(site, [parameter]),
          )
        } else if (response && response.kind !== 'binding')
          out.line(`(${projected(response, site)}).wrappedValue = ${decoded}`)
      })
      out.line('},')
    } else out.line('receive: { _ in },')
    for (const [event, count] of [
      ['start', 0],
      ['success', 0],
      ['fieldError', 2],
      ['error', 1],
    ] as const) {
      const handler = r.handlers.find((h) => h.event === event)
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
