import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function request(element: ElementReader): ir.HttpRequest | undefined {
  const method = element.constant('method', ['GET', 'POST', 'PATCH', 'DELETE']) ?? 'GET'
  const url = element.string('url')
  const query = element.attribute('query')
  if (query && (method !== 'GET' || query.type.kind !== 'string'))
    element.refuse('invalid-request', 'Only GET takes a string search query')
  const response = responseBinding(element.optionalModel()?.place)
  const trigger = element.attribute('trigger')
  const body = element.attribute('body')
  const refreshable = element.boolean('refreshable') ?? false
  const handlers = ['start', 'success', 'error', 'fieldError'].flatMap(
    (name) => element.handler(name) ?? [],
  )
  const refuse = (message: string) => element.refuse('invalid-request', message)
  if (method === 'GET' && !response) refuse('A GET needs a typed response binding')
  if (method !== 'GET' && !trigger) refuse('A write needs an explicit numeric trigger')
  if (trigger && !ir.isNumeric(trigger.type)) refuse('A request trigger must be numeric')
  if (refreshable && method !== 'GET') refuse('Only a GET can refresh the screen')
  if (body && (method === 'GET' || method === 'DELETE')) refuse(method + ' does not take a body')
  if (!body && (method === 'POST' || method === 'PATCH')) refuse(method + ' needs a JSON body')
  if (url?.kind === 'literal' && !/^https?:\/\/[^/\s]+/i.test(String(url.value)))
    refuse('A request URL must be absolute HTTP or HTTPS')
  return (
    url && {
      method,
      url,
      query,
      trigger,
      body,
      response,
      refreshable,
      handlers,
      span: element.span,
    }
  )
}

/** A decoded array is newly owned. Preserve a direct setter as a place, as Vue v-model does. */
function responseBinding(value: ir.ControlValue | undefined): ir.ControlValue | undefined {
  if (value?.kind !== 'binding' || value.body.length !== 1) return value
  const change = value.body[0]!
  if (
    change.kind === 'assign' &&
    change.operator === '=' &&
    change.value.kind === 'local' &&
    change.value.name === value.parameter &&
    value.value.kind === 'state' &&
    change.target.kind === 'state' &&
    change.target.name === value.value.name
  )
    return change.target
  return value
}
