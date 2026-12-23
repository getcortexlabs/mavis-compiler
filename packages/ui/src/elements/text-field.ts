import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function textField(element: ElementReader): ir.TextInput | undefined {
  const text = element.model('string')
  const hint = ir.interpolate([element.attribute('placeholder') ?? ir.text('')])
  const hintColor = element.placeholderColor()
  const single = element.tag === 'Input'
  const focused = element.attribute('focused')
  if (focused && focused.type.kind !== 'boolean')
    element.refuse('unsupported-value', 'focused needs a boolean')
  const focus = element.event('focus'),
    blur = element.event('blur')
  const lines = (name: string) => {
    const v = single && name !== 'maxLength' ? undefined : element.attribute(name)
    if (!v) return undefined
    const n = v.kind === 'literal' && /^(?:[1-9]\d*)$/.test(String(v.value)) ? Number(v.value) : 0
    if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) {
      element.refuse('unsupported-value', name + ' needs a positive integer literal')
      return undefined
    }
    return n
  }
  const limits = element.flexes || ['TextField', 'TextView'].includes(element.writtenTag)
  const maxLength = limits ? lines('maxLength') : undefined
  const minLines = lines('minLines'),
    maxLines = lines('maxLines')
  if (minLines && maxLines && minLines > maxLines)
    element.refuse('unsupported-value', 'minLines cannot exceed maxLines')
  const secure = single && element.boolean('secure')
  const keyboard = single && element.constant('keyboard', ['text', 'email', 'number', 'decimal'])
  const submitLabel = single
    ? element.constant('submitLabel', ['done', 'go', 'next', 'search', 'send'])
    : element.writtenTag === 'TextView' && element.constant('submitLabel', ['done'])
  const submit = single && element.event('submit')
  const error = single ? element.attribute('error') : undefined
  if (error && error.type.kind !== 'string')
    element.refuse('unsupported-value', 'A field error must be a string')
  const style = element.box()
  return (
    text && {
      kind: 'input',
      ...(element.flexes && { bare: true as const }),
      ...(element.tag === 'TextArea' && { multiline: true }),
      ...(focused && { focused }),
      ...(focus && { focus }),
      ...(blur && { blur }),
      ...(maxLength && { maxLength }),
      ...(minLines && { minLines }),
      ...(maxLines && { maxLines }),
      ...(secure && { secure }),
      ...(keyboard && { keyboard }),
      ...(submitLabel && { submitLabel }),
      ...(submit && { submit }),
      ...(error && { error }),
      text,
      hint,
      ...(hintColor && { hintColor }),
      style,
      span: element.span,
    }
  )
}
