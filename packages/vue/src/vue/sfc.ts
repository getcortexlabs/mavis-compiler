import { Refusal, type AuthoredFile, type Range } from '@getcortexlabs/mavis-compiler-typescript'
import type { RootNode } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import type { StyleBlock } from '@getcortexlabs/mavis-compiler-ui'

export interface Sfc {
  script: Range | undefined
  template: RootNode
  styles: StyleBlock[]
}

export function readSfc(file: AuthoredFile): Sfc {
  const refuse = (code: string, message: string, at: Range = { start: 0, end: 0 }) =>
    new Refusal({ code, message, span: file.span(at.start, at.end) })
  const range = (loc: { start: { offset: number }; end: { offset: number } }): Range => ({
    start: loc.start.offset,
    end: loc.end.offset,
  })

  const { descriptor, errors } = parse(file.text, { filename: file.path, sourceMap: false })
  const [error] = errors
  if (error) {
    throw refuse(
      'invalid-sfc',
      error.message,
      'loc' in error && error.loc ? range(error.loc) : undefined,
    )
  }
  const { scriptSetup, script, template, styles } = descriptor
  if (script) {
    throw refuse('unsupported-block', '<script> blocks are not supported yet', range(script.loc))
  }
  for (const style of styles) {
    if ((style.lang ?? 'css') !== 'css' || style.module) {
      throw refuse(
        'unsupported-block',
        'A <style> block has to be plain CSS for now',
        range(style.loc),
      )
    }
    if (!style.scoped) {
      throw refuse(
        'unsupported-block',
        'A <style> block has to be scoped for now: one that is not styles every component of an app',
        range(style.loc),
      )
    }
  }
  if (scriptSetup && scriptSetup.lang !== 'ts') {
    throw refuse(
      'unsupported-script',
      'The script has to be <script setup lang="ts">',
      range(scriptSetup.loc),
    )
  }
  if (!template?.ast) {
    throw refuse('missing-template', 'A component needs a <template> block written in HTML')
  }
  return {
    script: scriptSetup ? range(scriptSetup.loc) : undefined,
    template: template.ast,
    styles: styles.map(({ content, loc }) => ({ text: content, offset: loc.start.offset })),
  }
}
