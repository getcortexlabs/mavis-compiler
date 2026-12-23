import { nativeScriptRoot } from '@getcortexlabs/mavis-compiler-vue'
import { bundledFonts, fontFile } from './fonts.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  visitViews,
  type Module,
  type Picture,
  type FontFamily,
  type OutputFile,
  type Diagnostic,
} from '@getcortexlabs/mavis-compiler-ir'

/** Resolve assets from the declaring file, even when two child components use the same basename. */
export function bundledAssets(module: Module, root: string, entry: string) {
  const assets = new Map<Picture | { path: string } | FontFamily, OutputFile>()
  const files = new Map<string, OutputFile>()
  const diagnostics: Diagnostic[] = []
  const app = entry.endsWith('.vue') ? nativeScriptRoot(entry) : undefined
  const font = bundledFonts(app ?? dirname(entry))
  const packaged = (file: string, written: string): OutputFile | { message: string } => {
    const known = files.get(file)
    if (known) return known
    const asset = fontFile(file, written)
    if (!('message' in asset)) files.set(file, asset)
    return asset
  }
  for (const component of module.components)
    visitViews([component.view], {
      view(node) {
        if ('style' in node && node.style.fontFamily) {
          const family = node.style.fontFamily
          const asset = family.file
            ? packaged(resolve(root, dirname(node.span.file), family.file), family.file)
            : font(family, node.style.fontWeight ?? 400)
          if ('message' in asset)
            diagnostics.push({ code: 'invalid-font', span: node.span, message: asset.message })
          else assets.set(family, asset)
        }
        if (node.kind !== 'picture' || node.source.kind === 'uri') return
        const paths = node.source.kind === 'asset' ? [node.source] : node.source.choices
        for (const choice of paths) {
          const file =
            app && choice.path.startsWith('~/')
              ? resolve(app, choice.path.slice(2))
              : resolve(root, dirname(node.span.file), choice.path)
          try {
            let asset = files.get(file)
            if (!asset) {
              const bytes = readFileSync(file)
              const png = bytes
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
              const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
              if (!png && !jpeg) throw new Error('expected a PNG or JPEG image')
              const hash = createHash('sha256').update(bytes).digest('hex')
              asset = {
                path: `tw_${hash}.${png ? 'png' : 'jpg'}`,
                contents: bytes.toString('base64'),
                encoding: 'base64',
              }
              files.set(file, asset)
            }
            assets.set(choice, asset)
          } catch (error) {
            diagnostics.push({
              code: 'invalid-image',
              span: node.span,
              message: `Cannot package ${choice.path}: ${error instanceof Error ? error.message : String(error)}`,
            })
          }
        }
      },
    })
  return { assets, diagnostics }
}
