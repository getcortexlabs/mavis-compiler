import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Node } from '@getcortexlabs/mavis-compiler-ui'

/** The names of the components that nodes show, wherever they are among them. */
export function componentsIn(nodes: Node[]): string[] {
  return nodes.flatMap((node): string[] => {
    switch (node.kind) {
      case 'element':
        return componentsIn(node.children)
      case 'instance':
        return [
          node.shown.component,
          ...componentsIn((node.slots ?? []).flatMap(({ children }) => children)),
        ]
      case 'slot':
        return componentsIn(node.fallback)
      case 'when':
        return componentsIn([...node.then, ...node.else])
      case 'each':
        return componentsIn(node.children)
    }
  })
}

/** What lays its children out one after another or one over another, which a slot can be in. */
const HOLDERS = new Set<string>(['stack', 'layers', 'pressable'])

const PAGES = new Set<string>(['screen', 'navigation', 'tabs'])

/**
 * Refuses a slot that what is given to it could not be laid out the same way on every target: one
 * at the root of its component, whose views would be laid out by whatever shows the component,
 * and one in a view that holds a single view or rows of its own.
 */
export function misplacedSlots(component: ir.Component, diagnostics: ir.Diagnostic[]): void {
  const [first] = component.slots ?? []
  if (first && PAGES.has(component.view.kind)) {
    diagnostics.push({
      code: 'unsupported-slot',
      message: 'A component whose root is a Screen, a Navigation or Tabs cannot have a slot yet',
      span: first.span,
    })
    return
  }
  const walk = (nodes: ir.View[], holder: string) => {
    for (const node of nodes) {
      switch (node.kind) {
        case 'slot':
          if (holder === 'root') {
            diagnostics.push({
              code: 'unsupported-slot',
              message: 'A slot cannot be the root of its component yet: put it in a layout',
              span: node.span,
            })
          } else if (holder !== 'given' && !HOLDERS.has(holder)) {
            diagnostics.push({
              code: 'unsupported-slot',
              message:
                'A slot is placed among the children of a Column, a Row, a Stack, a Box, a Grid without tracks or a Pressable for now',
              span: node.span,
            })
          }
          walk(node.fallback, holder)
          break
        case 'when':
          walk([...node.then, ...node.else], holder)
          break
        case 'each':
          walk(node.children, holder)
          break
        case 'listItem':
          walk([node.content], holder)
          break
        case 'instance':
          for (const content of node.slots ?? []) walk(content.children, 'given')
          break
        default:
          walk(ir.heldViews(node), node.kind)
      }
    }
  }
  walk([component.view], 'root')
}
