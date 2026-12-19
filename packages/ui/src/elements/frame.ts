import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Node } from '../element.js'
import type { ElementReader } from './reader.js'
import { SCREEN } from './room.js'

const CODE = 'unsupported-page'

export function frame(element: ElementReader): ir.Navigation | undefined {
  const [first, ...others] = element.nodes()
  const model = element.optionalModel()
  if (!element.isRoot) {
    element.refuse(CODE, 'A Navigation must be the root of its component')
    return undefined
  }
  if (!model) {
    for (const other of others)
      element.report({
        code: 'unexpected-children',
        message: 'A Navigation needs a bound path to show another Screen',
        span: other.span,
      })
  }
  if (!first || !isScreenView(first)) {
    element.refuse(CODE, 'A Navigation holds the Screen it starts with')
    return undefined
  }
  const root = screenView(element, first)
  if (!root) return undefined
  const navigation: ir.Navigation = { kind: 'navigation', root, span: element.span }
  if (!model?.place) return navigation
  const path = ir.controlRead(model.place)
  if (
    (path.kind !== 'state' && path.kind !== 'prop') ||
    path.type.kind !== 'array' ||
    (path.type.element.kind !== 'string' &&
      path.type.element.kind !== 'object' &&
      !ir.isNumeric(path.type.element))
  ) {
    element.report({
      code: 'unsupported-model',
      message: 'Bind the navigation path to a list of strings, numbers, or route models',
      span: model.span,
    })
    return navigation
  }
  const [loop] = others
  if (
    others.length !== 1 ||
    loop?.kind !== 'each' ||
    loop.items.kind !== path.kind ||
    loop.items.name !== path.name
  ) {
    element.refuse(
      CODE,
      'After the starting Screen, repeat one destination Screen over the bound navigation path',
    )
    return navigation
  }
  if (loop.index || (loop.key && (loop.key.kind !== 'local' || loop.key.name !== loop.item))) {
    element.report({
      code: CODE,
      message: 'Navigation uses the path entry itself as its key and takes no index',
      span: loop.span,
    })
    return navigation
  }
  const screen = destination(element, loop.children, loop.span)
  if (screen)
    navigation.destination = { path: navigationBinding(model.place), item: loop.item, screen }
  return navigation
}

export function isScreenView(node: Node): boolean {
  return node.kind === 'instance' || (node.kind === 'element' && node.tag === 'Screen')
}

export function screenView(element: ElementReader, node: Node): ir.ScreenView | undefined {
  const view = element.stead(node, SCREEN, true)
  return view?.kind === 'screen' || view?.kind === 'instance' ? view : undefined
}

function destination(
  element: ElementReader,
  nodes: Node[],
  span: ir.Span,
): ir.Destination | undefined {
  const [node] = nodes
  if (nodes.length === 1 && node) {
    if (isScreenView(node)) return screenView(element, node)
    if (node.kind === 'when') {
      const yes = destination(element, node.then, node.span)
      const no = destination(element, node.else, node.span)
      if (yes && no) return { ...node, then: [yes], else: [no] }
      return undefined
    }
  }
  element.report({
    code: CODE,
    message:
      'Each navigation path entry must show one Screen in every branch, including the fallback',
    span: node?.span ?? span,
  })
  return undefined
}

/** A direct setter in a controlled frontend is the same writable state as a Vue model. */
function navigationBinding(control: ir.ControlValue): ir.ControlValue {
  if (control.kind !== 'binding' || control.value.kind !== 'state' || control.body.length !== 1)
    return control
  const [write] = control.body
  if (
    write?.kind === 'assign' &&
    write.operator === '=' &&
    write.target.kind === 'state' &&
    write.target.name === control.value.name &&
    write.value.kind === 'local' &&
    write.value.name === control.parameter
  )
    return control.value
  return control
}
