import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'

export function isSymbol(name: string): name is ir.SymbolName {
  return ir.SYMBOL_NAMES.some((symbol) => symbol === name)
}

export function image(element: ElementReader): ir.Image | undefined {
  const name = element.written('name')
  const tint = element.tint()
  const sized = element.declares('width') && element.declares('height')
  const style = element.box()
  if (!name || !isSymbol(name)) {
    element.refuse(
      'unsupported-image',
      `An Icon needs a Mavis Compiler name: ${ir.SYMBOL_NAMES.join(', ')}`,
    )
    return undefined
  }
  if (!sized) element.refuse('unsupported-image', 'An Icon needs a width and a height')
  return { kind: 'image', source: { kind: 'symbol', name }, tint, style, span: element.span }
}

export function picture(element: ElementReader): ir.Picture | undefined {
  const src = element.string('src')
  const transitionTag =
    element.writtenTag === 'Image' ? element.attribute('sharedTransitionTag') : undefined
  if (transitionTag && transitionTag.type.kind !== 'string')
    element.refuse('unsupported-image', 'sharedTransitionTag needs a string')
  const alt = element.string('alt', '')
  const fit = element.constant('fit', ['contain', 'cover']) ?? 'contain'
  const style = element.box()
  if (!src || !alt) return
  const path = src.kind === 'literal' ? String(src.value) : undefined
  if (path !== undefined && !path.trim()) {
    element.refuse('unsupported-image', 'An Image needs a nonempty source')
    return
  }
  const scheme = path?.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase()
  if (scheme && !['https', 'http', 'file', 'content', 'data'].includes(scheme)) {
    element.refuse('unsupported-image', `Unsupported image URI scheme: ${scheme}`)
    return
  }
  const assets = element.attribute('assets')
  if (assets) {
    if (
      assets.kind !== 'array' ||
      !assets.elements.length ||
      !assets.elements.every(
        (v) =>
          v.kind === 'literal' &&
          typeof v.value === 'string' &&
          v.value.trim() &&
          !/^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(v.value),
      )
    ) {
      element.refuse(
        'unsupported-image',
        'Image assets must be a nonempty literal list of relative file paths',
      )
      return
    }
    const paths = new Set(assets.elements.map((v) => String((v as ir.Literal).value)))
    return {
      kind: 'picture',
      ...(transitionTag && {
        transitionTag,
        ...(element.zoomRoute && { zoomRoute: element.zoomRoute }),
      }),
      source: { kind: 'assets', choices: [...paths].map((path) => ({ path })), value: src },
      alt,
      fit,
      style,
      span: element.span,
    }
  }
  const source: ir.Picture['source'] =
    path !== undefined && !scheme ? { kind: 'asset', path } : { kind: 'uri', value: src }
  return {
    kind: 'picture',
    ...(transitionTag && {
      transitionTag,
      ...(element.zoomRoute && { zoomRoute: element.zoomRoute }),
    }),
    source,
    alt,
    fit,
    style,
    span: element.span,
  }
}
