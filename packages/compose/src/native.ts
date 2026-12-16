import * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { eventName, name } from './kotlin.js'
import { slotParameter } from './slots.js'

function kotlinType(type: ir.Type): string {
  switch (type.kind) {
    case 'integer':
      return 'Long'
    case 'double':
      return 'Double'
    case 'boolean':
      return 'Boolean'
    case 'string':
      return 'String'
    case 'array':
      return `List<${kotlinType(type.element)}>`
    case 'object':
      return name(type.name)
    case 'optional':
      return `${kotlinType(type.of)}?`
    case 'map':
      return `Map<String, ${kotlinType(type.value)}>`
    case 'json':
      return 'MvJSON'
    case 'date':
      return 'MvDate'
  }
}

/** What a native looks like in Kotlin, as its declaration has it written by hand. */
export function kotlinSignature(native: ir.Native): string {
  if (native.kind === 'function') {
    const parameters = native.parameters.map((p) => `${name(p.name)}: ${kotlinType(p.type)}`)
    const result = native.result ? `: ${kotlinType(native.result)}` : ''
    return `${native.async ? 'suspend ' : ''}fun ${name(native.name)}(${parameters.join(', ')})${result}`
  }
  const members = [
    ...native.props.map(({ name: prop, type, optional, span }) => ({
      span,
      text: `${name(prop)}: ${kotlinType(type)}${optional ? '? = null' : ''}`,
    })),
    ...native.events.map((event) => ({
      span: event.span,
      text: `${name(eventName(event.name))}: ((${event.parameters.map((p) => kotlinType(p.type)).join(', ')}) -> Unit)? = null`,
    })),
    ...(native.slots ?? []).map(({ name: slot, span }) => ({
      span,
      text: `${slotParameter(slot)}: @Composable () -> Unit`,
    })),
  ].sort(ir.byPosition)
  const parameters = [...members.map(({ text }) => text), 'modifier: Modifier = Modifier']
  return `@Composable fun ${name(native.name)}(${parameters.join(', ')})`
}

function declares(contents: string, native: ir.Native): boolean {
  const named = native.name.replace(/[^A-Za-z0-9_]/g, '')
  return new RegExp(`\\bfun\\s+${named}\\s*\\(`).test(contents)
}

/**
 * The Kotlin files written beside the declarations of the natives, in the app's platform package.
 * A file for Android or for the desktop alone is taken over one for both.
 */
export function nativeFiles(
  natives: readonly ir.Native[],
  sources: ReadonlyMap<string, ir.NativeSources> | undefined,
  { platform, base, models }: { platform: ir.Platform; base: string; models: boolean },
  diagnostics: ir.Diagnostic[],
): ir.OutputFile[] {
  const written = new Map<string, string>()
  const files: ir.OutputFile[] = []
  for (const [file, declared] of ir.nativesByFile(natives)) {
    const found = sources?.get(file)
    const source = (platform === 'desktop' ? found?.desktop : found?.android) ?? found?.kotlin
    const [first] = declared
    if (!source) {
      const stem = file.replace(/\.(tsx?|dart)$/, '')
      const own = platform === 'desktop' ? 'desktop' : 'android'
      diagnostics.push({
        code: 'missing-native',
        message: `${stem}.kt or ${stem}.${own}.kt was not found: it writes ${declared.map((native) => native.name).join(', ')} in Kotlin`,
        span: first!.span,
      })
      continue
    }
    for (const native of declared) {
      if (declares(source.contents, native)) continue
      diagnostics.push({
        code: 'missing-native',
        message: `${source.path} has no ${native.name}: write ${kotlinSignature(native)}`,
        span: native.span,
      })
    }
    const stem = source.path
      .slice(source.path.lastIndexOf('/') + 1)
      .replace(/(\.android|\.desktop)?\.kt$/, '')
    const path = `platform/${stem}.kt`
    const other = written.get(path)
    if (other) {
      diagnostics.push({
        code: 'duplicate-native',
        message: `${other} is already written to ${path}: name one of them otherwise`,
        span: first!.span,
      })
      continue
    }
    written.set(path, source.path)
    files.push({ path, contents: inPackage(source.contents, base, models) })
  }
  return files
}

/** The file in the app's platform package, which sees the app's models as the views do. */
function inPackage(contents: string, base: string, models: boolean): string {
  const header = `package ${base}.platform${models ? `\n\nimport ${base}.model.*` : ''}`
  const declared = /^[ \t]*package[ \t]+[\w.`]+[ \t]*;?[ \t]*$/m
  return declared.test(contents) ? contents.replace(declared, header) : `${header}\n\n${contents}`
}
