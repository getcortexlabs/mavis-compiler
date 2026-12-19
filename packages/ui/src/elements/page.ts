import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Element, Node } from '../element.js'
import type { ElementReader } from './reader.js'
import { request } from './request.js'
import { socket } from './socket.js'
import { isSymbol } from './image.js'
import { isScreenView, screenView } from './frame.js'
import { SCREEN } from './room.js'

const CODE = 'unsupported-page'

const ACTIONS: readonly ir.StandardAction[] = [
  'done',
  'cancel',
  'edit',
  'save',
  'add',
  'compose',
  'reply',
  'share',
  'organize',
  'bookmarks',
  'search',
  'refresh',
  'stop',
  'camera',
  'trash',
  'play',
  'pause',
  'rewind',
  'fastForward',
  'undo',
  'redo',
  'close',
]
const EMPTY: ir.Bar = { title: ir.text(''), isLarge: false, items: [] }

/** Show a toolbar with a title or actions unless the screen overrides its visibility. */
export function page(element: ElementReader): ir.Screen | undefined {
  if (!element.isRoot) {
    element.refuse(CODE, 'Place a Screen at the root of a component or directly in Navigation')
  }
  const hidden = element.boolean('toolbarHidden')
  const background = element.background()
  const backButtonHidden = element.boolean('backButtonHidden')
  const tagged = (child: Node): child is Element =>
    child.kind === 'element' && child.tag === 'Toolbar'
  const nodes = element.nodes()
  const isRequest = (child: Node): child is Element =>
    child.kind === 'element' && child.tag === 'Request'
  const requests = nodes.filter(isRequest).flatMap((child) => {
    const part = element.part(child)
    const result = request(part)
    part.finish()
    return result ?? []
  })
  const isSocket = (child: Node): child is Element =>
    child.kind === 'element' && child.tag === 'Socket'
  const sockets = nodes.filter(isSocket).flatMap((child) => {
    const part = element.part(child)
    const result = socket(part)
    part.finish()
    return result ?? []
  })
  if (requests.filter((r) => r.refreshable).length > 1)
    element.refuse('invalid-request', 'A Screen has one pull-to-refresh GET')
  const bars = nodes.filter(tagged)
  const modal = (child: Node): child is Element =>
    child.kind === 'element' && (child.tag === 'Alert' || child.tag === 'Sheet')
  const presentations = nodes.filter(modal).flatMap((child) => {
    const part = element.part(child)
    const result = presentation(part)
    part.finish()
    return result ? [result] : []
  })
  const isSearch = (child: Node): child is Element =>
    child.kind === 'element' && child.tag === 'Search'
  const [field, ...extraFields] = nodes.filter(isSearch)
  for (const extra of extraFields)
    element.report({ code: CODE, message: 'A Screen takes one Search field', span: extra.span })
  let search: ir.Screen['search']
  if (field) {
    const reader = element.part(field)
    const text = reader.model('string')
    const hint = reader.string('placeholder', 'Search')
    if (text && hint) search = { text, hint }
    reader.finish()
  }
  const [content, ...others] = nodes.filter(
    (child): boolean =>
      !tagged(child) && !modal(child) && !isSearch(child) && !isRequest(child) && !isSocket(child),
  )
  for (const extra of [...bars.slice(1), ...others]) {
    element.report({
      code: 'unexpected-children',
      message: 'A Screen holds one Toolbar and one element: put the others in a layout',
      span: extra.span,
    })
  }
  const [declared] = bars
  const bar = declared ? actionBar(element.part(declared)) : EMPTY
  const isEmpty = bar.items.length === 0 && bar.title.kind === 'literal' && bar.title.value === ''
  const isShown = hidden === undefined ? !isEmpty : !hidden
  const held =
    content &&
    (content.kind === 'element' && content.written === 'TabView'
      ? element.stead(content, SCREEN)
      : element.place(content, SCREEN))
  if (element.writtenTag === 'Page' && held) inheritPageText(element, held)
  if (!content) element.refuse(CODE, 'A Screen needs something to show under its bar')
  return (
    held && {
      kind: 'screen',
      ...(backButtonHidden && { backButtonHidden: true as const }),
      ...(requests.length && { requests }),
      ...(sockets.length && { sockets }),
      ...(search && { search }),
      ...(presentations.length ? { presentations } : {}),
      bar: isShown ? bar : undefined,
      background,
      content: held,
      span: element.span,
    }
  )
}

/** A TabView may sit directly under Page. Carry the defaults through its screen boundaries. */
function inheritPageText(element: ElementReader, view: ir.View): void {
  if (view.kind === 'when')
    for (const child of [...view.then, ...view.else]) inheritPageText(element, child)
  else if ('style' in view) element.inheritText(view.style)
  else if (view.kind === 'tabs') for (const tab of view.items) inheritPageText(element, tab.content)
  else if (view.kind === 'navigation') inheritPageText(element, view.root)
  else if (view.kind === 'screen') inheritPageText(element, view.content)
}

function presentation(element: ElementReader): ir.Presentation | undefined {
  const open = element.model('boolean')
  const span = element.span
  if (element.tag === 'Alert') {
    const title = element.attribute('title')
    const message = element.attribute('message') ?? ir.text('')
    const confirmText = element.attribute('confirmText') ?? ir.text('OK')
    const cancelText = element.attribute('cancelText') ?? ir.text('Cancel')
    const confirm = element.event('confirm') ?? []
    if (
      !title ||
      [title, message, confirmText, cancelText].some((text) => text.type.kind !== 'string')
    ) {
      element.refuse('unsupported-value', 'An Alert needs a text title and text labels')
      return
    }
    return open && { kind: 'alert', open, title, message, confirmText, cancelText, confirm, span }
  }
  const [child, ...others] = element.nodes()
  if (!child || others.length || !isScreenView(child)) {
    element.refuse(
      'unsupported-page',
      'A Sheet presents one Screen or an app component rooted at Screen',
    )
    return
  }
  const content = screenView(element, child)
  return open && content ? { kind: 'sheet', open, content, span } : undefined
}

function actionBar(element: ElementReader): ir.Bar {
  const title = ir.interpolate([element.attribute('title') ?? ir.text('')])
  const isLarge = element.boolean('largeTitle') ?? false
  const items = barEntries(element, element.nodes())
  element.finish()
  return { title, isLarge, items }
}

/** The items of a bar as they are written, each of which may be under `v-if`. */
function barEntries(bar: ElementReader, nodes: Node[]): ir.BarEntry[] {
  return nodes.flatMap((child): ir.BarEntry[] => {
    if (child.kind === 'when') {
      const then = barEntries(bar, child.then)
      return [{ ...child, then, else: barEntries(bar, child.else) }]
    }
    if (child.kind === 'element' && child.tag === 'Action') {
      const reader = bar.part(child)
      const item = actionItem(reader)
      reader.finish()
      return item ? [item] : []
    }
    const isBack = child.kind === 'element' && child.tag === 'BackButton'
    bar.report({
      code: CODE,
      message: isBack
        ? 'Navigation provides the Back button for a destination Screen'
        : 'A Toolbar accepts Action children and a title attribute',
      span: child.span,
    })
    return []
  })
}

function actionItem(element: ElementReader): ir.BarItem | undefined {
  const text = element.attribute('text')
  const position = element.constant('placement', ['start', 'end']) ?? 'start'
  const standard = element.constant('action', ACTIONS)
  const symbol = element.written('icon')
  const action = element.event('click') ?? []
  if (symbol && !isSymbol(symbol)) element.refuse(CODE, `Unknown Mavis Compiler icon: ${symbol}`)
  if (standard && symbol) element.refuse(CODE, 'An Action takes either action or icon')
  const icon: ir.Icon | undefined = standard
    ? { kind: 'standard', action: standard }
    : symbol && isSymbol(symbol)
      ? { kind: 'symbol', name: symbol }
      : undefined
  if (!icon && !text && !symbol && !element.written('action')) {
    element.refuse(CODE, 'An Action needs text, an icon or a standard action')
  }
  return {
    kind: 'item',
    ...element.disabled(),
    label: text && ir.interpolate([text]),
    icon,
    placement: position === 'start' ? 'leading' : 'trailing',
    action,
    span: element.span,
  }
}
