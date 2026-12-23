import type { BarEntry, Expression, View } from '@getcortexlabs/mavis-compiler-ir'

const literal = (value?: Expression) => (value?.kind === 'literal' ? value.value : undefined)
function bar(entry: BarEntry): unknown {
  return entry.kind === 'when'
    ? ['when', entry.then.map(bar), entry.else.map(bar)]
    : ['item', literal(entry.label), entry.icon, entry.placement]
}

/** Compare layouts and authored labels independently of each framework's state and event syntax. */
export function layout(view: View): unknown {
  switch (view.kind) {
    case 'stack':
      return [view.kind, view.axis, view.spacing, view.style, view.children.map(layout)]
    case 'layers':
      return [view.kind, view.style, view.children.map(layout)]
    case 'list':
      return [view.kind, view.style, layout(view.rows)]
    case 'picker':
      return [view.kind, literal(view.label), view.style]
    case 'scroll':
      return [view.kind, view.axis, view.style, layout(view.content)]
    case 'screen':
      return [
        view.kind,
        view.background,
        view.bar?.isLarge,
        literal(view.bar?.title),
        view.bar?.items.map(bar),
        layout(view.content),
      ]
    case 'tabs':
      return [view.kind, view.items.map((t) => [t.id, literal(t.title), layout(t.content)])]
    case 'deck':
      return [view.kind, view.items.map((item) => [item.id, layout(item.content)])]
    case 'cover':
      return [view.kind, view.clear, view.arrives, view.children.map(layout)]
    case 'navigation':
      return [
        view.kind,
        layout(view.root),
        ...(view.destination ? [layout(view.destination.screen)] : []),
      ]
    case 'when':
      return [view.kind, view.then.map(layout), view.else.map(layout)]
    case 'each': {
      const key = view.key
      const identity =
        !key || (key.kind === 'local' && key.name === view.index)
          ? 'position'
          : key.kind === 'member'
            ? key.name
            : key.kind
      return [view.kind, identity, view.children.map(layout)]
    }
    case 'instance':
      return [
        view.kind,
        view.component,
        ...(view.slots ?? []).map(({ slot, children }) => [slot, children.map(layout)]),
      ]
    case 'slot':
      return [view.kind, view.name, view.fallback.map(layout)]
    case 'listItem':
      return [view.kind, layout(view.content)]
    case 'image':
      return [view.kind, view.source, view.style]
    case 'text':
      return [view.kind, literal(view.content), view.alignment, view.wraps, view.style]
    case 'button':
      return [view.kind, literal(view.label), view.style]
    case 'input':
      return [view.kind, literal(view.hint), view.style]
    default:
      return [view.kind, view.style]
  }
}
