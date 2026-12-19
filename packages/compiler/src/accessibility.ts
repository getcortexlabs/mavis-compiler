import * as ir from '@getcortexlabs/mavis-compiler-ir'

const CODE = 'accessibility'

/**
 * What VoiceOver and TalkBack would have nothing to read for: a Pressable that holds only icons
 * and pictures and has no label, and a picture with no alt that is not marked decorative. The app
 * builds all the same.
 */
export function accessibilityWarnings(module: ir.Module): ir.Diagnostic[] {
  const warnings: ir.Diagnostic[] = []
  const told = new Set<ir.View>()
  for (const component of module.components) {
    ir.visitViews([component.view], {
      view(node) {
        if (!('style' in node) || told.has(node)) return
        if (node.access?.label || node.access?.hidden) {
          ir.visitViews(ir.heldViews(node), { view: (held) => void told.add(held) })
          return
        }
        if (node.kind === 'pressable' && node.children.length && node.children.every(unread)) {
          ir.visitViews(node.children, { view: (held) => void told.add(held) })
          warnings.push({
            code: CODE,
            message:
              'This Pressable holds only an icon, which VoiceOver and TalkBack read as nothing: say what it does in an accessibilityLabel',
            span: node.span,
          })
        } else if (node.kind === 'picture' && unread(node)) {
          warnings.push({
            code: CODE,
            message:
              'This Image has no alt, so VoiceOver and TalkBack skip it: describe it in alt, or mark it decorative',
            span: node.span,
          })
        }
      },
    })
  }
  return warnings.sort(ir.byPosition)
}

/** Whether a view shows nothing that is read: an icon or a picture with nothing said of it. */
function unread(node: ir.View): boolean {
  if (!('style' in node) || node.access?.label) return false
  if (node.kind === 'image') return true
  return node.kind === 'picture' && node.alt.kind === 'literal' && node.alt.value === ''
}
