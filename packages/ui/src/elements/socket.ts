import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

const RECORD: ir.MapType = { kind: 'map', value: { kind: 'string' } }

/** A WebSocket the screen keeps open while it shows: `<Socket :url @message />`. */
export function socket(element: ElementReader): ir.Socket | undefined {
  const url = element.string('url')
  const headers = element.attribute('headers')
  const send = element.attribute('send')
  const trigger = element.attribute('trigger')
  const handlers = ['open', 'message', 'close', 'error'].flatMap(
    (name) => element.handler(name) ?? [],
  )
  const refuse = (message: string) => element.refuse('invalid-socket', message)
  if (url?.kind === 'literal' && !/^wss?:\/\/[^/\s]+/i.test(String(url.value)))
    refuse('A Socket connects to a ws:// or wss:// URL')
  if (headers && !ir.sameType(headers.type, RECORD))
    refuse('headers is a record of texts, as { Authorization: `Bearer ${token}` }')
  if (send && send.type.kind !== 'string') refuse('A Socket sends text: give send a string')
  if (send && !trigger) refuse('A Socket sends each time its trigger changes: give it a trigger')
  if (trigger && !send) refuse('A trigger sends what send is: give the Socket send too')
  if (trigger && !ir.isNumeric(trigger.type)) refuse('A Socket trigger must be numeric')
  return (
    url && {
      url,
      ...(headers && { headers }),
      ...(send && { send }),
      ...(trigger && { trigger }),
      handlers,
      span: element.span,
    }
  )
}
