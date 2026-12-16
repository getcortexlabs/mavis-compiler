import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { name, quote, type, type Context } from './kotlin.js'

export function codec(t: ir.Type, ctx: Context): string {
  switch (t.kind) {
    case 'boolean':
      return 'MvCodecs.boolean'
    case 'string':
      return 'MvCodecs.string'
    case 'integer':
      return 'MvCodecs.integer'
    case 'double':
      return 'MvCodecs.number'
    case 'array':
      return `MvCodecs.list(${codec(t.element, ctx)})`
    case 'object':
      return `${type(t, ctx)}.__mvCodec`
    case 'optional':
      return `MvCodecs.optional(${codec(t.of, ctx)})`
    case 'map':
      return `MvCodecs.record(${codec(t.value, ctx)})`
    case 'json':
      throw new Error('A raw JSON value cannot be stored')
    case 'date':
      ctx.helpers.add('dates')
      return 'MvCodecs.date'
  }
}

export function modelCodec(m: ir.Model, klass: string, ctx: Context, out: ir.Writer): void {
  out.block('companion object {', () => {
    out.line(`internal val __mvCodec = MvCodec<${klass}>(`)
    out.indent(() => {
      out.line('{ value, strict -> kotlinx.serialization.json.buildJsonObject {')
      out.indent(() =>
        m.fields.forEach((f) =>
          out.line(
            `put(${quote(f.name)}, ${codec(f.type, ctx)}.encode(value.${name(f.name)}, strict))`,
          ),
        ),
      )
      out.line('} },')
      out.line('{ json, strict ->')
      out.indent(() => {
        out.line('val fields = json as kotlinx.serialization.json.JsonObject')
        out.line(`${klass}(`)
        out.indent(() => {
          for (const field of m.fields) {
            const value =
              field.type.kind === 'optional'
                ? `fields[${quote(field.name)}] ?: kotlinx.serialization.json.JsonNull`
                : `fields.getValue(${quote(field.name)})`
            out.line(`${name(field.name)} = ${codec(field.type, ctx)}.decode(${value}, strict),`)
          }
        })
        out.line(')')
      })
      out.line('},')
    })
    out.line(')')
  })
}
