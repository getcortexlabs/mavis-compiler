import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import { SCREEN } from './room.js'
import { isSymbol } from './image.js'
import { isScreenView } from './frame.js'

export function tabs(element: ElementReader): ir.Tabs {
  if (!element.isRoot) element.refuse('unsupported-page', 'Tabs must be the root of a component')
  const selection = element.optionalModel()?.place
  const routed = element.writtenTag === 'RouterTabs'
  const railValue = routed ? element.attribute('rail') : undefined
  const rail = railValue ? (railValue.kind === 'literal' ? Number(railValue.value) : NaN) : 600
  if (routed) {
    if (!Number.isFinite(rail) || rail < 0)
      element.refuse('unsupported-value', 'rail is a nonnegative width in dp')
    element.constant('labelVisibility', ['labeled'] as const)
  }
  const indexed = element.writtenTag === 'TabView'
  const initial = indexed && element.attribute('selectedIndex')
  const index =
    initial && initial.kind === 'literal' && /^\d+$/.test(String(initial.value))
      ? Number(initial.value)
      : 0
  if (indexed && selection && !ir.isNumeric(ir.controlRead(selection).type))
    element.refuse('unsupported-model', 'Bind TabView to a numeric selectedIndex')
  if (initial && selection)
    element.refuse(
      'unsupported-model',
      'Give TabView either selectedIndex or v-model:selectedIndex',
    )
  if (!indexed && selection && ir.controlRead(selection).type.kind !== 'string')
    element.refuse('unsupported-model', 'Bind Tabs to a string tab ID')
  const items: ir.Tabs['items'] = []
  const ids = new Set<string>()
  for (const child of element.nodes()) {
    if (child.kind !== 'element' || child.tag !== 'Tab') {
      element.report({
        code: 'unsupported-page',
        message: 'Tabs takes Tab children',
        span: child.span,
      })
      continue
    }
    const tab = element.part(child)
    const id = indexed ? String(items.length) : tab.written('id')
    const title = tab.string('title')
    const icon = indexed || routed ? undefined : tab.written('icon')
    const systemIcon = routed ? tab.written('icon') : undefined
    const androidIcon = routed ? tab.written('androidIcon') : undefined
    const badge = routed ? tab.attribute('badge') : undefined
    if (androidIcon && !/^sys:\/\/[a-zA-Z0-9_]+$/.test(androidIcon))
      tab.refuse('unsupported-value', 'Use an Android system drawable such as sys://ic_menu_search')
    if (badge) {
      const type = badge.type.kind === 'optional' ? badge.type.of : badge.type
      if (!ir.isNumeric(type) && type.kind !== 'string')
        tab.refuse('unsupported-value', 'A badge is text or a number')
    }
    if (!id?.trim() || ids.has(id))
      tab.refuse('unsupported-page', 'Each Tab needs a unique nonempty literal id')
    if (id) ids.add(id)
    if (icon !== undefined && !isSymbol(icon))
      tab.refuse('unsupported-value', 'Use a Mavis Compiler symbol for the tab icon')
    const [entry, ...rest] = tab.nodes()
    if (
      entry &&
      !rest.length &&
      (isScreenView(entry) || (entry.kind === 'element' && entry.tag === 'Navigation'))
    ) {
      const content = tab.stead(entry, SCREEN, 'tab')
      if (
        id &&
        title &&
        (content?.kind === 'navigation' ||
          content?.kind === 'screen' ||
          content?.kind === 'instance')
      )
        items.push({
          id,
          title,
          ...(systemIcon && { systemIcon }),
          ...(androidIcon && { androidIcon }),
          ...(badge && { badge }),
          ...(icon && isSymbol(icon) && { icon }),
          content,
        })
    } else tab.refuse('unsupported-page', 'A Tab holds one Navigation, Screen or screen component')
    tab.finish()
  }
  if (!items.length) element.refuse('unsupported-page', 'Tabs needs at least one Tab')
  if (
    initial &&
    (initial.kind !== 'literal' || !/^\d+$/.test(String(initial.value)) || index >= items.length)
  )
    element.refuse(
      'unsupported-value',
      'selectedIndex must be the zero-based index of a tab. Use v-model:selectedIndex for a changing selection',
    )
  return {
    kind: 'tabs',
    ...(routed && { routed: { bar: element.tabBar(), rail, visibility: [] } }),
    ...(indexed && { indexed: { initial: index, bar: element.tabBar() } }),
    ...(selection && { selection }),
    items,
    span: element.span,
  }
}
