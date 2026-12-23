import { http } from './http.js'
import { socket } from './socket.js'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, binding, refuse, type Site } from '../site.js'
import { escaped, handlerName, identifier, local, owned, typeName } from '../swift.js'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { branches, shownBy } from './branch.js'
import { expression, range } from './expression.js'
import { projected } from './place.js'
import { slotArguments, slotHolder, slotMember, slotOpening } from './slot.js'
import { statements } from './statement.js'
import { vector } from './vector.js'
import { alone, background, color, isBoxed, modifiers, padding, side } from './style.js'

function control(value: ir.ControlValue, site: Site): string {
  if (value.kind !== 'binding') return projected(value, site)
  const body = new ir.Writer()
  body.indent(() => statements(value.body, body, binding(site, [value.parameter])))
  return `Binding(get: { ${expression(value.value, site)} }, set: { ${local(value.parameter, site)} in\n${body.toString()}})`
}

const SYMBOLS: Record<ir.SymbolName, string> = {
  add: 'plus',
  close: 'xmark',
  'check-circle': 'checkmark.circle.fill',
  bookmark: 'bookmark.fill',
  edit: 'square.and.pencil',
  circle: 'circle',
  star: 'star.fill',
}

/** How far from the sides of its stack a view stands, as what lays it there is told. */
function pinned(pin: ir.Pin, site: Site): string {
  const inset = ({ share, points, measured }: ir.Inset): string => {
    const lengths = [
      ...(measured ? [`CGFloat(${expression(measured, site)})`] : []),
      ...(points !== undefined && (points !== 0 || !measured) ? [String(points)] : []),
    ]
    return `MvInset(${[
      ...(lengths.length > 0 ? [`points: ${lengths.join(' + ')}`] : []),
      ...(share ? [`share: ${share}`] : []),
    ].join(', ')})`
  }
  const sides = (['top', 'bottom', 'leading', 'trailing'] as const).flatMap((side) =>
    pin[side] ? [`${side}: ${inset(pin[side])}`] : [],
  )
  const horizontal = { center: '.center', end: '.trailing' }
  const vertical = { center: '.center', end: '.bottom' }
  return [
    ...sides,
    ...(pin.horizontal ? [`horizontal: ${horizontal[pin.horizontal]}`] : []),
    ...(pin.vertical ? [`vertical: ${vertical[pin.vertical]}`] : []),
  ].join(', ')
}

export function view(node: ir.View, out: Writer, parent: Site, barVisibility?: string): void {
  const site = at(parent, node.span)
  const views = (nodes: ir.View[], inside = site) => {
    for (const child of nodes) view(child, out, inside)
  }
  const modified = (lines: string[], isOpen: boolean) => {
    if (isOpen) out.indent(() => lines.forEach((line) => out.line(line)))
    else lines.forEach((line) => out.line(line))
  }
  if (isBoxed(node) && node.style.pin) {
    const { pin, ...style } = node.style
    out.block(`MvPinned(${pinned(pin, site)}) {`, () =>
      view({ ...node, style } as ir.View, out, { ...parent, within: undefined }, barVisibility),
    )
    return
  }
  if (isBoxed(node) && node.style.glassSpacing !== undefined) {
    const { glassSpacing, ...style } = node.style
    site.needs.add('glassGroup')
    out.block(`GlassGroup(spacing: ${glassSpacing}) {`, () => view({ ...node, style }, out, parent))
    return
  }
  switch (node.kind) {
    case 'form':
    case 'section': {
      const { inner, outer } = modifiers(node, site)
      const open = node.kind === 'form' ? 'SwiftUI.Form {' : 'SwiftUI.Section {'
      out.block(open, () => views(node.children, { ...site, within: undefined }))
      if (node.kind === 'section') out.block('header: {', () => out.line(text(node.title, site)))
      else if (site.platform === 'desktop') out.line('.formStyle(.grouped)')
      modified([...inner, ...outer], false)
      break
    }
    case 'progress': {
      const { inner, outer } = modifiers(node, site)
      out.block('SwiftUI.ProgressView {', () => out.line(text(node.label, site)))
      modified([...inner, ...outer], false)
      break
    }
    case 'tabs': {
      const show = (tab: ir.Tabs['items'][number]) => {
        const kind =
          tab.content.kind === 'instance'
            ? site.components.get(tab.content.component)?.view.kind
            : tab.content.kind
        if (kind === 'screen') out.block('NavigationStack {', () => view(tab.content, out, site))
        else view(tab.content, out, site)
      }
      if (node.indexed || node.routed) {
        const initial = node.indexed?.initial ?? 0
        const bar = (node.indexed ?? node.routed!).bar
        const ids = node.routed ? ', [' + node.items.map((t) => quoted(t.id)).join(', ') + ']' : ''
        const extra: string[] = []
        if (node.routed) {
          extra.push(
            'icons: [' +
              node.items.map((t) => (t.systemIcon ? quoted(t.systemIcon) : 'nil')).join(', ') +
              ']',
          )
          extra.push(
            'badges: [' +
              node.items
                .map((t) => (t.badge ? `mvTabBadge(${expression(t.badge, site)})` : 'nil'))
                .join(', ') +
              ']',
          )
          const patterns = node.routed.visibility
            .map(({ pattern, hidden }) => `(${quoted(pattern)}, ${hidden})`)
            .join(', ')
          if (patterns)
            extra.push(
              'hidden: [' +
                node.items
                  .map((t) => {
                    const path = t.content.kind === 'navigation' && t.content.destination?.path
                    return path
                      ? `[${patterns}].first { routeMatches(route: ${expression(ir.controlRead(path), site)}.last ?? ${quoted(t.initial ?? '/')}, pattern: $0.0) }?.1 ?? false`
                      : 'false'
                  })
                  .join(', ') +
                ']',
            )
        }
        const args = [
          `titles: [${node.items.map((t) => expression(t.title, site)).join(', ')}]`,
          ...(node.selection
            ? [`selection: mvTabIndex(${control(node.selection, site)}${ids})`]
            : [`initial: ${initial}`]),
          ...extra,
          ...(bar.selectedTabTextColor ? [`selected: ${color(bar.selectedTabTextColor)}`] : []),
          ...(bar.tabTextColor ? [`normal: ${color(bar.tabTextColor)}`] : []),
          ...(bar.tabBackgroundColor ? [`background: ${color(bar.tabBackgroundColor)}`] : []),
          ...(bar.tabTextFontSize !== undefined ? [`size: ${bar.tabTextFontSize}`] : []),
        ]
        out.block(`MvIndexedTabs(${args.join(', ')}) { __mvTab in`, () => {
          out.block('switch __mvTab {', () => {
            for (const [i, tab] of node.items.entries()) {
              out.line(`case ${i}:`)
              out.indent(() => show(tab))
            }
            out.line('default: EmptyView()')
          })
        })
        if (node.intentAlert) {
          out.block(
            `.alert(${quoted(node.intentAlert.title)}, isPresented: Binding(get: { RouterStore.shared.mvMessage != nil }, set: { if !$0 { RouterStore.shared.mvDismiss() } })) {`,
            () => {
              out.line(`Button(${quoted(node.intentAlert!.ok)}) { RouterStore.shared.mvDismiss() }`)
            },
          )
          out.line('message: { Text(verbatim: RouterStore.shared.mvMessage ?? "") }')
        }
        break
      }
      const selection = node.selection ? `(selection: ${control(node.selection, site)})` : ''
      out.block(`SwiftUI.TabView${selection} {`, () => {
        for (const tab of node.items) {
          show(tab)
          out.block('.tabItem {', () => {
            if (tab.icon) {
              out.block('SwiftUI.Label {', () => out.line(text(tab.title, site)))
              out.block('icon: {', () =>
                out.line(`SwiftUI.Image(systemName: ${quoted(SYMBOLS[tab.icon!])})`),
              )
            } else out.line(text(tab.title, site))
          })
          out.line(`.tag(${quoted(tab.id)})`)
        }
      })
      break
    }
    case 'datePicker': {
      const { inner, outer } = modifiers(node, site)
      out.line(
        `${node.time ? 'MvTimePicker' : 'MvCivilDatePicker'}(value: ${control(node.value, site)}, label: ${expression(node.label, site)})`,
      )
      modified([...inner, ...outer], true)
      break
    }
    case 'slider': {
      const { inner, outer } = modifiers(node, site)
      const number = (value: ir.Expression) => `Double(${expression(value, site)})`
      const step = node.step ? `, step: ${number(node.step)}` : ''
      out.line(
        `SwiftUI.Slider(value: mvDoubles(${control(node.value, site)}), in: ${number(node.min)}...${number(node.max)}${step})`,
      )
      modified([...inner, ...outer], true)
      break
    }
    case 'menu': {
      const { inner, outer } = modifiers(node, site)
      const { names, parameter, body } = node.actions
      const chosen = binding(site, [parameter])
      const name = local(parameter, chosen)
      out.line('SwiftUI.Menu {')
      out.indent(() =>
        out.block(`ForEach(${expression(names, site)}, id: \\.self) { ${name} in`, () => {
          out.line(`Button(${name}) {`)
          out.indent(() => statements(body, out, chosen))
          out.line('}')
        }),
      )
      out.block('} label: {', () => out.line(text(node.label, site)))
      modified([...inner, ...outer], false)
      break
    }
    case 'web':
    case 'video': {
      const { inner, outer } = modifiers(node, site)
      const view = node.kind === 'web' ? 'MvWebView' : 'MvVideo'
      out.line(`${view}(source: ${expression(node.source, site)})`)
      modified([...inner, ...outer], true)
      break
    }
    case 'map': {
      const { inner, outer } = modifiers(node, site)
      const number = (value: ir.Expression) => `Double(${expression(value, site)})`
      const zoom = node.zoom ? number(node.zoom) : '14'
      const title = node.title ? expression(node.title, site) : 'nil'
      out.line(
        `MvMapView(latitude: ${number(node.latitude)}, longitude: ${number(node.longitude)}, zoom: ${zoom}, title: ${title})`,
      )
      modified([...inner, ...outer], true)
      break
    }
    case 'picture': {
      const { inner, outer } = modifiers(node, site)
      const asset =
        node.source.kind === 'asset'
          ? (site.assets?.get(node.source) ?? site.assets?.get(node))
          : undefined
      if (
        (node.source.kind === 'asset' && !asset) ||
        (node.source.kind === 'assets' && node.source.choices.some((c) => !site.assets?.has(c)))
      )
        refuse(site, 'invalid-image', 'The bundled image was not resolved')
      const src =
        node.source.kind === 'uri'
          ? `.uri(${expression(node.source.value, site)})`
          : node.source.kind === 'assets'
            ? `.asset([${node.source.choices.map((c) => `${quoted(c.path)}: ${quoted(site.assets?.get(c)?.path ?? '')}`).join(', ')}][${expression(node.source.value, site)}] ?? "")`
            : `.asset(${quoted(asset?.path ?? '')})`
      out.line(
        `MvPicture(source: ${src}, alt: ${expression(node.alt, site)}, fill: ${node.fit === 'cover'})`,
      )
      modified([...inner, ...outer, '.clipped()'], true)
      if (node.zoomRoute && node.transitionTag)
        out.line(
          `.modifier(MvZoomSource(route: ${expression(node.zoomRoute, site)}, tag: ${expression(node.transitionTag, site)}))`,
        )
      break
    }
    case 'navigation': {
      const route = node.destination
      if (!route) {
        out.block('NavigationStack {', () => view(node.root, out, site))
        break
      }
      const pathType = ir.controlRead(route.path).type
      if (pathType.kind !== 'array') throw new Error('Navigation paths must be arrays')
      const model = pathType.element.kind === 'object'
      const stored = expression(ir.controlRead(route.path), site)
      if (node.routeModals) {
        const routes = node.routeModals.map(
          ({ pattern, modal }) =>
            `(${quoted(pattern)}, ${modal ? `MvRouteModal(large: ${!!modal.large}, grabber: ${modal.grabber ?? 'nil'}${modal.medium ? ', medium: true' : ''})` : 'nil'})`,
        )
        const item = local(route.item, site)
        out.block(
          `MvRouteHost(stack: Binding(get: { ${stored} }, set: { ${stored} = $0 }), routes: [${routes.join(', ')}]) { ${item}, __mvRoutePushed, ${node.routeFrame || node.formFrame ? '__mvDepth' : '_'} in`,
          () => {
            if (node.formFrame)
              for (const field of node.formFrame.fields)
                out.line(
                  `let ${identifier(field)} = RouterStore.shared.${identifier(field)}.read(${quoted(node.formFrame.name)}, __mvDepth)`,
                )
            if (node.routeFrame)
              out.line(
                `let mvPageKey = MvSavedStacks.key(${quoted(node.routeFrame)}, __mvDepth, ${item})`,
              )
            view(
              route.screen,
              out,
              binding(site, [route.item]),
              '__mvRoutePushed ? .visible : .hidden',
            )
          },
        )
        break
      }
      const path = node.includesRoot
        ? `Binding(get: { Array(${stored}.dropFirst()) }, set: { ${stored} = Array(${stored}.prefix(1)) + $0 })`
        : control(route.path, site)
      const type = typeName(pathType.element)
      const entryType = model ? `_MavisRoute<${type}>` : type
      const item = local(route.item, site)
      if (model) site.needs.add('routePath')
      out.block(`NavigationStack(path: ${model ? `${entryType}.path(${path})` : path}) {`, () => {
        // A stable, non-lazy host keeps the registration alive when the root content changes.
        out.block('ZStack {', () => {
          if (!node.includesRoot) return view(node.root, out, site)
          out.block(`if let ${item} = ${stored}.first {`, () => {
            out.block('Group {', () => view(route.screen, out, binding(site, [route.item])))
            out.line(`.id(${item})`)
          })
        })
        out.block(
          `.navigationDestination(for: ${entryType}.self) {${model ? '' : ` ${item} in`}`,
          () => {
            if (model) out.line(`let ${item} = $0.value`)
            view(route.screen, out, binding(site, [route.item]), '.visible')
          },
        )
      })
      break
    }
    case 'screen':
      screen(node, out, site, barVisibility)
      break
    case 'stack': {
      const stack = node.axis === 'vertical' ? 'VStack' : 'HStack'
      const laid = (modifier: string, shown: ir.View[] | undefined) => {
        if (!shown) return undefined
        const drawn = new ir.Writer()
        drawn.block(`.${modifier} {`, () => {
          for (const each of shown) view(each, drawn, { ...site, within: undefined })
        })
        return drawn.toString().trimEnd()
      }
      const { inner, outer } = modifiers(node, site, {
        under: laid('background', node.under),
        over: laid('overlay', node.over),
        clips: node.clips,
      })
      const across = side(node)
      const open = node.weights
        ? `MvWeightedStack(axis: .${node.axis}, weights: [${node.weights.join(', ')}]) {`
        : ir.isSpread(node)
          ? `MvSpreadStack(axis: .${node.axis}, spacing: ${node.spacing}, spread: .${node.distribution}${across ? `, alignment: .${across}` : ''}) {`
          : `${stack}(${across ? `alignment: .${across}, ` : ''}spacing: ${node.spacing}) {`
      if (node.children.length === 0) out.line(`${open}}`)
      else out.block(open, () => views(node.children, { ...site, within: node.axis }))
      modified([...inner, ...outer], false)
      break
    }
    case 'layers': {
      const { inner, outer } = modifiers(node, site)
      const only = alone(node)
      if (node.children.length === 0) out.line('ZStack {}')
      else
        out.block('ZStack {', () =>
          views(only ? [only] : node.children, { ...site, within: 'layers' }),
        )
      modified([...inner, ...outer], false)
      break
    }
    case 'list': {
      const { inner, outer } = modifiers(node, site)
      if (node.initialAnchor || node.followEnd || node.scrollTo) {
        const rows = node.rows,
          key = identityOf(rows, site)!
        const indexed = rows.index !== undefined
        if (indexed) site.needs.add('indexed')
        const data = indexed
          ? `MvIndexed(${expression(rows.items, site)})`
          : expression(rows.items, site)
        const path = indexed ? (key === 'self' ? 'element' : 'element.' + key) : key
        let target = node.scrollTo ? expression(node.scrollTo, site) : 'nil'
        if (node.scrollTo && rows.key!.type.kind !== node.scrollTo.type.kind)
          target =
            rows.key!.type.kind === 'integer' ? `Int(exactly: ${target})` : `Double(${target})`
        const args = [indexed ? local(rows.index!, site) : undefined, local(rows.item, site)]
          .filter(Boolean)
          .join(', ')
        const align = { start: 'top', center: 'center', end: 'bottom' }[node.scrollAlign ?? 'start']
        out.block(
          `MvAnchoredList(items: ${data}, id: \\.${path}, initialEnd: ${node.initialAnchor === 'end'}, followEnd: ${!!node.followEnd}, target: ${target}, alignment: .${align}, trigger: ${node.scrollTrigger ? `Double(${expression(node.scrollTrigger, site)})` : '0'}) { ${args} in`,
          () => {
            const inside = binding({ ...site, within: 'vertical' }, [rows.item, rows.index])
            reaching(node, out, inside, () => row(rows.items, rows.children, out, inside))
          },
        )
        modified([...inner, ...outer], false)
        break
      }
      const { plain } = node
      if (plain) {
        out.block('ScrollView {', () => {
          const inside = { ...site, within: 'vertical' as const }
          const each = binding(inside, [node.rows.item, node.rows.index])
          out.block(`LazyVStack(spacing: ${plain.spacing}) {`, () =>
            out.block(repetition(node.rows, inside), () =>
              reaching(node, out, each, () => views(node.rows.children, each)),
            ),
          )
          for (const line of padding(plain.padding)) out.line(line)
        })
        modified([...inner, ...outer], false)
        break
      }
      out.block('SwiftUI.List {', () => {
        const rows = node.rows
        const inside = { ...site, within: 'vertical' as const }
        if (node.endReached) {
          const each = binding(inside, [rows.item, rows.index])
          out.block(repetition(rows, inside), () =>
            reaching(node, out, each, () => row(rows.items, rows.children, out, each)),
          )
        } else view(rows, out, inside)
        if (node.reorder)
          out.line(
            `.onMove { ${expression(node.reorder, site)}.move(fromOffsets: $0, toOffset: $1) }`,
          )
      })
      // Automatic buttons inside one SwiftUI row share the row-wide tap target.
      modified(['.buttonStyle(.borderless)', ...inner, ...outer], false)
      break
    }
    case 'picker': {
      const { inner, outer } = modifiers(node, site)
      out.block(`SwiftUI.Picker(selection: ${control(node.selection, site)}) {`, () =>
        out.block(`ForEach(${expression(node.options, site)}, id: \\.self) {`, () =>
          out.line('Text(verbatim: $0).tag($0)'),
        ),
      )
      out.block('label: {', () => out.line(text(node.label, site)))
      modified([...inner, ...outer], false)
      break
    }
    case 'scroll': {
      const { inner, outer } = modifiers(node, site)
      const axis = node.axis === 'vertical' ? '' : '.horizontal'
      out.block(`ScrollView${axis ? `(${axis})` : ''} {`, () => {
        view(node.content, out, { ...site, within: undefined })
        if (node.pageScroll)
          out.line(
            `.background(MvPageScroll(entry: mvRouteEntry, key: ${quoted(node.pageScroll)}${node.statusBoundary ? ', statusBoundary: Double(' + expression(node.statusBoundary, site) + ')' : ''}))`,
          )
      })
      if (node.statusBoundary && site.platform === 'mobile') out.line('.modifier(MvScrollStatus())')
      if (node.indicators !== undefined)
        out.line(`.scrollIndicators(.${node.indicators ? 'visible' : 'hidden'})`)
      modified([...inner, ...outer], false)
      break
    }
    case 'image': {
      const { inner, outer } = modifiers(node, site)
      out.line(`Image(systemName: ${quoted(SYMBOLS[node.source.name])})`)
      modified([...inner, ...outer], true)
      break
    }
    case 'text': {
      const { inner, outer } = modifiers(node, site)
      out.line(text(node.content, site))
      modified([...inner, ...outer], true)
      break
    }
    case 'vector': {
      const { inner, outer } = modifiers(node, site)
      vector(node, out, site)
      modified([...inner, ...outer], false)
      break
    }
    case 'cover': {
      const told = [
        `open: ${expression(node.open, site)}`,
        ...(node.clear ? ['clear: true'] : []),
        ...(node.arrives === 'none' ? [] : [`arrives: .${node.arrives}`]),
      ]
      out.block(`MvCover(${told.join(', ')}) {`, () => {
        out.block('VStack(spacing: 0) {', () =>
          views(node.children, { ...site, within: 'vertical' }),
        )
        out.line('.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)')
      })
      break
    }
    case 'deck':
      out.block(`MvDeck(shown: ${expression(node.shown, site)}) {`, () => {
        for (const item of node.items) {
          view(item.content, out, { ...site, within: undefined })
          out.line(`.mvDeckItem(${quoted(item.id)})`)
        }
      })
      break
    case 'pressable': {
      const { inner, outer } = modifiers(node, site)
      out.line('SwiftUI.Button {')
      out.indent(() => statements(node.action, out, site))
      out.block('} label: {', () => {
        out.block('VStack(spacing: 0) {', () =>
          views(node.children, { ...site, within: 'vertical' }),
        )
        modified([...inner, ...reachable(site), '.contentShape(Rectangle())'], false)
      })
      modified(
        [
          `.buttonStyle(MvPressStyle(${node.disabled && node.undimmed ? 'dims: false' : ''}))`,
          ...(node.disabled ? [`.disabled(${expression(node.disabled, site)})`] : []),
          ...outer,
        ],
        false,
      )
      if (node.preparation) {
        const p = node.preparation
        out.line(
          `.modifier(MvRoutePreparation(route: ${expression(p.route, site)}, threshold: ${p.threshold}, delay: ${p.delay}) {`,
        )
        out.indent(() => statements(p.start, out, site))
        out.line('})')
      }
      if (node.menu) {
        const menu = node.menu
        out.line('.contextMenu {')
        out.indent(() => {
          out.block(`Button(${quoted(menu.open)}) {`, () => statements(node.action, out, site))
          out.block(`Button(${expression(menu.title, site)}) {`, () =>
            statements(menu.action, out, site),
          )
        })
        out.block('} preview: {', () => {
          instance(menu.preview, out, site, false)
          out.line(`.frame(width: ${menu.width}, height: ${menu.height})`)
        })
      }
      break
    }
    case 'button': {
      const { inner, outer } = modifiers(node, site)
      const label = () => {
        out.line(text(node.label, site))
        modified([...inner, ...reachable(site, true)], true)
      }
      if (node.history) {
        const h = node.history
        const q = (s: string) => '"' + escaped(s) + '"'
        const rules = h.rules.map((r) => `(${r.match === 'suffix'}, ${q(r.value)}, ${q(r.label)})`)
        const labels = h.catalog?.entries.map(([k, v]) => `(${q(k)}, ${q(v)})`) ?? []
        out.block(
          `MvHistoryButton(hold: ${h.hold}, title: ${q(h.title)}, cancel: ${q(h.cancel)}, rules: [${rules.join(', ')}], param: ${q(h.catalog?.param ?? '')}, entries: [${labels.join(', ')}], fallback: ${q(h.fallback)}) {`,
          label,
        )
      } else {
        out.line('Button {')
        out.indent(() => statements(node.action, out, site))
        out.block('} label: {', label)
      }
      modified(
        [
          ...onDesktop(site, '.buttonStyle(.link)'),
          ...(node.disabled ? [`.disabled(${expression(node.disabled, site)})`] : []),
          ...outer,
        ],
        false,
      )
      break
    }
    case 'input': {
      const bindingText = control(node.text, site)
      const input = node.maxLength
        ? `mvLimitedText(${bindingText}, ${node.maxLength})`
        : bindingText
      const { inner, outer } = modifiers(node, site)
      const focus = () => {
        if (!node.focused && !node.focus && !node.blur) return
        out.line(
          `.modifier(MvFieldFocus(requested: ${node.focused ? expression(node.focused, site) : 'nil'}, onFocus: {`,
        )
        out.indent(() => statements(node.focus ?? [], out, site))
        out.line('}, onBlur: {')
        out.indent(() => statements(node.blur ?? [], out, site))
        out.line('}))')
      }
      if (node.multiline) {
        if (node.minLines || node.maxLines) {
          out.line(
            `SwiftUI.TextField("", text: ${input}, prompt: ${prompt(node, site)}, axis: .vertical)`,
          )
          out.line(`.lineLimit(${node.minLines ?? 1}...${node.maxLines ?? 'Int.max'})`)
          focus()
        } else
          out.block(
            `MvTextArea(value: ${expression(ir.controlRead(node.text), site)}, hint: ${expression(node.hint, site)}${node.hintColor ? `, hintColor: ${color(node.hintColor)}` : ''}) {`,
            () => {
              out.line(
                `${node.submitLabel === 'done' ? 'MvDoneEditor' : 'TextEditor'}(text: ${input})`,
              )
              if (node.style.background) out.line('.scrollContentBackground(.hidden)')
              focus()
            },
          )
        modified([...inner, ...outer], true)
        break
      }
      if (node.secure || node.keyboard || node.submit || node.submitLabel || node.error) {
        out.block('VStack(alignment: .leading) {', () => {
          const field = node.secure ? 'SecureField' : 'TextField'
          out.line(
            `SwiftUI.${field}(text: ${input}${prompted(node, site)}) { ${text(node.hint, site)} }`,
          )
          focus()
          if (node.keyboard && site.platform === 'mobile') {
            const type = {
              text: 'default',
              email: 'emailAddress',
              number: 'numberPad',
              decimal: 'decimalPad',
            }[node.keyboard]
            out.line(`.keyboardType(.${type})`)
            if (node.keyboard === 'email')
              out.line('.textInputAutocapitalization(.never).autocorrectionDisabled()')
          }
          if (node.submitLabel) out.line(`.submitLabel(.${node.submitLabel})`)
          if (node.submit) out.block('.onSubmit {', () => statements(node.submit!, out, site))
          if (node.error) {
            const error = expression(node.error, site)
            out.block(`if !(${error}).isEmpty {`, () =>
              out.line(`Text(verbatim: ${error}).font(.caption).foregroundStyle(.red)`),
            )
          }
        })
        modified([...inner, ...outer], false)
        break
      }
      out.block(`TextField(text: ${input}${prompted(node, site)}) {`, () =>
        out.line(text(node.hint, site)),
      )
      focus()
      modified([...onDesktop(site, '.textFieldStyle(.plain)'), ...inner, ...outer], false)
      break
    }
    case 'toggle': {
      const { inner, outer } = modifiers(node, site)
      out.line(`Toggle(isOn: ${control(node.on, site)}) {}`)
      modified(
        ['.labelsHidden()', ...onDesktop(site, '.toggleStyle(.switch)'), ...inner, ...outer],
        true,
      )
      break
    }
    case 'instance':
      instance(
        node,
        out,
        site,
        barVisibility === '__mvRoutePushed ? .visible : .hidden'
          ? '__mvRoutePushed'
          : !!barVisibility,
      )
      if (node.identity) out.line(`.id(${expression(node.identity, site)})`)
      break
    case 'slot': {
      const name = slotMember(node.name)
      const kept = owned(name, site)
      const declared = site.components
        .get(site.component ?? '')
        ?.slots?.find((slot) => slot.name === node.name)
      const values = slotArguments(node, declared, (value) => expression(value, site))
      if (node.fallback.length === 0) {
        out.line(kept + values)
        break
      }
      out.line(`if let ${name}${kept === name ? '' : ` = ${kept}`} {`)
      out.indent(() => out.line(name + values))
      out.line('} else {')
      out.indent(() => views(node.fallback))
      out.line('}')
      break
    }
    case 'when':
      if (node.transition) {
        animated(node, out, site, barVisibility)
        break
      }
      branches(
        node,
        out,
        site,
        (nested) => (nested.kind === 'when' ? nested : undefined),
        (nodes) => {
          for (const child of nodes) view(child, out, site, barVisibility)
        },
      )
      break
    case 'each':
      out.block(repetition(node, site), () =>
        row(node.items, node.children, out, binding(site, [node.item, node.index])),
      )
      break
    case 'listItem':
      listItem(node, out, site, () => view(node.content, out, site))
      break
  }
}

/** The row of a list, with what swiping it and holding it does. */
function listItem(node: ir.ListItem, out: Writer, site: Site, content: () => void): void {
  out.block('Group {', content)
  if (node.delete) {
    out.block('.swipeActions(edge: .trailing, allowsFullSwipe: true) {', () => {
      out.line('Button(role: .destructive) {')
      out.indent(() => statements(node.delete!, out, site))
      out.line('} label: {')
      out.indent(() => out.line('Label("Delete", systemImage: "trash")'))
      out.line('}')
    })
  }
  if (node.actions) {
    const { names, parameter, body } = node.actions
    const chosen = binding(site, [parameter])
    const name = local(parameter, chosen)
    out.block('.contextMenu {', () =>
      out.block(`ForEach(${expression(names, site)}, id: \\.self) { ${name} in`, () => {
        out.line(`Button(${name}) {`)
        out.indent(() => statements(body, out, chosen))
        out.line('}')
      }),
    )
  }
}

/**
 * The views of a row, and when the list loads more as its end comes into view, what does it
 * when the row shown is the last.
 */
function reaching(list: ir.NativeList, out: Writer, site: Site, views: () => void): void {
  if (!list.endReached) return views()
  const rows = list.rows
  const key = identityOf(rows, site)
  const items = expression(rows.items, site)
  const last =
    key === undefined && rows.index !== undefined
      ? `${local(rows.index, site)} == ${items}.count - 1`
      : `${items}.last?.${key ?? 'self'} == ${local(rows.item, site)}.${key ?? 'self'}`
  out.block('Group {', views)
  out.block('.onAppear {', () => {
    out.line(`if ${last} {`)
    out.indent(() => statements(list.endReached!, out, site))
    out.line('}')
  })
}

const TRANSITIONS: Record<ir.Transition, string> = {
  fade: '.opacity',
  slide: '.slide.combined(with: .opacity)',
  scale: '.scale.combined(with: .opacity)',
}

/** A condition whose views come and go with a transition, animated as the condition changes. */
function animated(node: ir.When, out: Writer, site: Site, barVisibility?: string): void {
  const transition = TRANSITIONS[node.transition!]
  out.block('Group {', () =>
    branches(
      node,
      out,
      site,
      (nested) => (nested.kind === 'when' ? nested : undefined),
      (nodes) => {
        out.block('Group {', () => {
          for (const child of nodes) view(child, out, site, barVisibility)
        })
        out.line(`.transition(${transition})`)
      },
    ),
  )
  out.line(`.animation(.default, value: ${shownBy(node, site)})`)
}

/**
 * The views of one element of an array of objects, drawn in a view of their own: SwiftUI then
 * draws again only the row of an object whose field changed, rather than the view of the whole
 * array. A component shown for each element is already a view of its own.
 */
function row(items: ir.Expression, children: ir.View[], out: Writer, site: Site): void {
  const [only, ...others] = children
  if (only?.kind === 'listItem' && others.length === 0)
    return listItem(only, out, site, () => row(items, [only.content], out, site))
  const isOwn = only?.kind === 'instance' && others.length === 0
  const views = () => children.forEach((child) => view(child, out, site))
  if (isOwn || items.type.kind !== 'array' || items.type.element.kind !== 'object') return views()
  site.needs.add('row')
  out.block('MvRow {', views)
}

/**
 * What only a Mac has to be told for a control to be drawn as it is in the hand: there a button
 * has a bezel around whatever it shows, a field has a border, and a toggle is a checkbox.
 */
function onDesktop(site: Site, modifier: string): string[] {
  return site.platform === 'desktop' ? [modifier] : []
}

/**
 * What makes a control in the hand at least 44 points each way to touch, as Apple asks, without
 * changing what is drawn of it.
 */
function reachable(site: Site, shaped = false): string[] {
  if (site.platform === 'desktop') return []
  return ['.frame(minWidth: 44, minHeight: 44)', ...(shaped ? ['.contentShape(Rectangle())'] : [])]
}

/** Whether a view ends on a line that a modifier is indented under, not on what closes it. */
export function endsOpen(node: ir.View): boolean {
  if (node.kind === 'instance') return node.handlers.length === 0 && !node.slots?.length
  if (node.kind === 'screen') return endsOpen(node.content)
  if (isBoxed(node) && node.style.glassSpacing !== undefined) return false
  return node.kind === 'text' || node.kind === 'toggle' || node.kind === 'image'
}

/** What the bar of a screen is, and where its two sides are: on a Mac it is the window's. */
const BARS: Record<ir.Platform, { bar: string; leading: string; trailing: string }> = {
  mobile: { bar: 'navigationBar', leading: 'topBarLeading', trailing: 'topBarTrailing' },
  desktop: { bar: 'windowToolbar', leading: 'navigation', trailing: 'primaryAction' },
}

/**
 * What a screen shows, with the title and the items that the navigation stack it is in draws. A
 * window on a Mac has one size of title.
 */
function screen(node: ir.Screen, out: Writer, site: Site, barVisibility = '.hidden'): void {
  const content = () => view(node.content, out, { ...site, within: undefined })
  if (node.content.kind === 'when' || node.content.kind === 'each') out.block('Group {', content)
  else content()
  const lines = () => {
    if (node.backButtonHidden && site.platform === 'mobile')
      out.line('.navigationBarBackButtonHidden(true)')
    if (node.background) out.line(`.background(${background(node.background)})`)
    if (!node.bar) {
      if (node.search) return
      out.line(
        `.toolbar(${node.backButtonHidden ? '.hidden' : barVisibility}, for: .${BARS[site.platform].bar})`,
      )
      return
    }
    out.line(`.navigationTitle(${text(node.bar.title, site)})`)
    if (site.platform === 'mobile') {
      out.line(`.toolbarTitleDisplayMode(${node.bar.isLarge ? '.large' : '.inline'})`)
    }
    const { items } = node.bar
    if (items.length === 0) return
    out.block('.toolbar {', () => barEntries(items, out, site))
  }
  const decorate = () => {
    lines()
    for (const request of node.requests ?? []) http(request, out, site)
    for (const each of node.sockets ?? []) socket(each, out, site)
    if (node.search)
      out.line(
        `.searchable(text: ${control(node.search.text, site)}, prompt: ${text(node.search.hint, site)})`,
      )
    for (const modal of node.presentations ?? []) {
      const binding = control(modal.open, site)
      if (modal.kind === 'sheet')
        out.block(`.sheet(isPresented: ${binding}) {`, () =>
          out.block('NavigationStack {', () =>
            view(modal.content, out, { ...site, within: undefined }),
          ),
        )
      else {
        out.block(`.alert(${text(modal.title, site)}, isPresented: ${binding}) {`, () => {
          out.block('Button(role: .cancel) {} label: {', () =>
            out.line(text(modal.cancelText, site)),
          )
          out.block('Button {', () => statements(modal.confirm, out, site))
          out.block('label: {', () => out.line(text(modal.confirmText, site)))
        })
        out.block('message: {', () => out.line(text(modal.message, site)))
      }
    }
  }
  if (endsOpen(node.content)) out.indent(decorate)
  else decorate()
}

/** What UIKit shows for each of its own bar items: a symbol, or a word in the user's language. */
const STANDARD: Record<ir.StandardAction, { title: string; symbol?: string }> = {
  done: { title: 'Done' },
  cancel: { title: 'Cancel' },
  edit: { title: 'Edit' },
  save: { title: 'Save' },
  add: { title: 'Add', symbol: 'plus' },
  compose: { title: 'Compose', symbol: 'square.and.pencil' },
  reply: { title: 'Reply', symbol: 'arrowshape.turn.up.left' },
  share: { title: 'Share', symbol: 'square.and.arrow.up' },
  organize: { title: 'Organize', symbol: 'folder' },
  bookmarks: { title: 'Bookmarks', symbol: 'book' },
  search: { title: 'Search', symbol: 'magnifyingglass' },
  refresh: { title: 'Refresh', symbol: 'arrow.clockwise' },
  stop: { title: 'Stop', symbol: 'xmark' },
  camera: { title: 'Camera', symbol: 'camera' },
  trash: { title: 'Delete', symbol: 'trash' },
  play: { title: 'Play', symbol: 'play.fill' },
  pause: { title: 'Pause', symbol: 'pause.fill' },
  rewind: { title: 'Rewind', symbol: 'backward.fill' },
  fastForward: { title: 'Fast Forward', symbol: 'forward.fill' },
  undo: { title: 'Undo' },
  redo: { title: 'Redo' },
  close: { title: 'Close', symbol: 'xmark' },
}

function barEntries(entries: ir.BarEntry[], out: Writer, site: Site): void {
  for (const entry of entries) {
    const here = at(site, entry.span)
    if (entry.kind === 'item') barItem(entry, out, here)
    else {
      const nested = (other: ir.BarEntry) => (other.kind === 'when' ? other : undefined)
      branches(entry, out, here, nested, (inside) => barEntries(inside, out, site))
    }
  }
}

function barItem(node: ir.BarItem, out: Writer, site: Site): void {
  out.block(`ToolbarItem(placement: .${BARS[site.platform][node.placement]}) {`, () => {
    out.line('Button {')
    out.indent(() => statements(node.action, out, site))
    out.block('} label: {', () => barLabel(node, out, site))
    if (node.disabled) out.line(`.disabled(${expression(node.disabled, site)})`)
  })
}

/**
 * A bar shows the icon of an item that has one, and reads its title out. The title of a standard
 * item is a key, for the app to say in each of its languages, as UIKit does for its own.
 */
function barLabel({ label, icon }: ir.BarItem, out: Writer, site: Site): void {
  const standard = icon?.kind === 'standard' ? STANDARD[icon.action] : undefined
  const symbol = icon?.kind === 'symbol' ? SYMBOLS[icon.name] : standard?.symbol
  const title = label ? text(label, site) : standard && `Text(${quoted(standard.title)})`
  if (symbol === undefined) {
    out.line(title ?? 'EmptyView()')
    if (icon?.kind === 'standard' && icon.action === 'done') {
      out.indent(() => out.line('.fontWeight(.semibold)'))
    }
    return
  }
  if (!title) {
    out.line(`Image(systemName: ${quoted(symbol)})`)
    return
  }
  out.line('Label {')
  out.indent(() => out.line(title))
  out.block('} icon: {', () => out.line(`Image(systemName: ${quoted(symbol)})`))
}

/** Keep the native back affordance for a pushed screen that hides its own toolbar. */
export function pushedParameter(component: ir.Component): string {
  const used = new Set(
    [...component.props, ...component.state, ...component.computed, ...component.functions].map(
      ({ name }) => name,
    ),
  )
  for (const state of component.state) used.add(`_${state.name}`)
  let parameter = '__mvPushed'
  while (used.has(parameter)) parameter += '_'
  return parameter
}

/**
 * The view of another component, given its props and its handlers in the order that view declares
 * them. With handlers it takes one line for each thing it is given. What it is given for its slots
 * are closures that build views, the default one trailing as the content of SwiftUI's own
 * containers is, and each laid out as what holds the slot lays out its children.
 */
/**
 * A native view is made by the memberwise initializer of its struct, so what it is given follows
 * the order in which its declaration writes its props and callbacks.
 */
function nativeView(node: ir.Instance, native: ir.NativeView, out: Writer, site: Site): void {
  type Given =
    | { span: ir.Span; kind: 'prop'; text: string }
    | { span: ir.Span; kind: 'event'; event: ir.Event; handler: ir.Handler }
    | { span: ir.Span; kind: 'slot'; name: string; children: ir.View[] }
  const given: Given[] = [
    ...native.props.flatMap((prop): Given[] => {
      const argument = node.props.find(({ name }) => name === prop.name)
      if (!argument) return []
      const text = `${identifier(prop.name)}: ${expression(argument.value, site)}`
      return [{ span: prop.span, kind: 'prop', text }]
    }),
    ...native.events.flatMap((event): Given[] => {
      const handler = node.handlers.find((candidate) => candidate.event === event.name)
      return handler ? [{ span: event.span, kind: 'event', event, handler }] : []
    }),
    ...(native.slots ?? []).map(({ name, span }): Given => {
      const filled = node.slots?.find(({ slot }) => slot === name)
      return { span, kind: 'slot', name, children: filled?.children ?? [] }
    }),
  ].sort(ir.byPosition)
  const name = identifier(native.name)
  if (given.every((each) => each.kind === 'prop')) {
    out.line(`${name}(${given.map((each) => each.text).join(', ')})`)
    return
  }
  out.line(`${name}(`)
  out.indent(() =>
    given.forEach((each, position) => {
      const end = position === given.length - 1 ? '' : ','
      if (each.kind === 'prop') {
        out.line(each.text + end)
        return
      }
      if (each.kind === 'slot') {
        out.line(`${slotMember(each.name)}: {`)
        out.indent(() => {
          for (const child of each.children) view(child, out, { ...site, within: undefined })
        })
        out.line(`}${end}`)
        return
      }
      const { event, handler } = each
      const named = event.parameters.map((_, at) => {
        const parameter = handler.parameters[at]
        return parameter === undefined ? '_' : local(parameter, site)
      })
      out.line(`${handlerName(event.name)}: {${named.length > 0 ? ` ${named.join(', ')} in` : ''}`)
      out.indent(() => statements(handler.body, out, binding(site, handler.parameters)))
      out.line(`}${end}`)
    }),
  )
  out.line(')')
}

function instance(node: ir.Instance, out: Writer, site: Site, pushed: boolean | string): void {
  const native = site.natives?.get(node.component)
  if (native?.kind === 'view') {
    nativeView(node, native, out, site)
    return
  }
  const shown = site.components.get(node.component)
  if (!shown) {
    refuse(site, 'unknown-component', `${node.component} is not a component of this module`)
    return
  }
  const name = identifier(shown.name)
  const props = shown.props.flatMap(({ name, bound }) => {
    const place = bound && node.bound?.find((argument) => argument.name === name)?.place
    if (place) return [`${identifier(name)}: ${projected(place, site)}`]
    const given = node.props.find((prop) => prop.name === name)
    return given ? [`${identifier(name)}: ${expression(given.value, site)}`] : []
  })
  if (pushed && shown.view.kind === 'screen' && !shown.view.bar)
    props.unshift(`${pushedParameter(shown)}: ${pushed}`)
  const handlers = shown.events.flatMap((event) => {
    const handler = node.handlers.find((candidate) => candidate.event === event.name)
    return handler ? [{ event, handler }] : []
  })
  const order = (slot: string) =>
    slot === ir.DEFAULT_SLOT ? -1 : (shown.slots ?? []).findIndex(({ name }) => name === slot)
  const given = (node.slots ?? []).toSorted((one, other) => order(one.slot) - order(other.slot))
  const declared = (filled: ir.SlotContent) => shown.slots?.find(({ name }) => name === filled.slot)
  const opening = (filled: ir.SlotContent) =>
    slotOpening(declared(filled), filled, (name) => local(name, site))
  const content = (filled: ir.SlotContent) => () => {
    const locals = (filled.values ?? []).map(({ local }) => local)
    const inside = {
      ...binding(site, locals),
      within: slotHolder(shown.name, filled.slot, site),
    }
    for (const child of filled.children) view(child, out, inside)
  }
  const [first] = given
  const trailing = first?.slot === ir.DEFAULT_SLOT ? given : []
  const labeled = trailing.length > 0 ? [] : given
  const closures = (call: string) => {
    trailing.forEach((filled, position) => {
      out.line(
        position === 0
          ? `${call} ${opening(filled)}`
          : `} ${slotMember(filled.slot)}: ${opening(filled)}`,
      )
      out.indent(content(filled))
    })
    out.line(trailing.length > 0 ? '}' : call)
  }
  if (handlers.length + labeled.length === 0) {
    closures(props.length > 0 || trailing.length === 0 ? `${name}(${props.join(', ')})` : name)
    return
  }
  out.line(`${name}(`)
  out.indent(() => {
    for (const prop of props) out.line(`${prop},`)
    const count = handlers.length + labeled.length
    handlers.forEach(({ event, handler }, position) => {
      const named = event.parameters.map((_, at) => {
        const parameter = handler.parameters[at]
        return parameter === undefined ? '_' : local(parameter, site)
      })
      out.line(`${handlerName(event.name)}: {${named.length > 0 ? ` ${named.join(', ')} in` : ''}`)
      out.indent(() => statements(handler.body, out, binding(site, handler.parameters)))
      out.line(position === count - 1 ? '}' : '},')
    })
    labeled.forEach((filled, position) => {
      out.line(`${slotMember(filled.slot)}: ${opening(filled)}`)
      out.indent(content(filled))
      out.line(handlers.length + position === count - 1 ? '}' : '},')
    })
  })
  closures(')')
}

function quoted(written: string): string {
  return `"${escaped(written)}"`
}

/** `verbatim`, because a string literal given to `Text` is a localization key and Markdown. */
/** What a field shows while it is empty, in its own color where it has one. */
function prompt(node: ir.TextInput, site: Site): string {
  const hint = text(node.hint, site)
  return node.hintColor ? `${hint}.foregroundStyle(${color(node.hintColor)})` : hint
}

/** The prompt of a field whose hint has a color of its own, which its label cannot be given. */
function prompted(node: ir.TextInput, site: Site): string {
  return node.hintColor ? `, prompt: ${prompt(node, site)}` : ''
}

function text(content: ir.Expression, site: Site): string {
  return `Text(verbatim: ${expression(content, site)})`
}

/**
 * Positions come with the elements, from the array as it was when the view was made: an index
 * into the array could outlive the element it pointed at. The pairs are made as they are read.
 */
function repetition(node: ir.Each, site: Site): string {
  const item = local(node.item, site)
  const index = node.index === undefined ? undefined : local(node.index, site)
  const key = identityOf(node, site)
  const counted = node.items.kind === 'sequence' ? range(node.items, site) : undefined
  if (!index && (key !== undefined || counted)) {
    const items = counted ?? expression(node.items, site)
    return `ForEach(${items}, id: \\.${key ?? 'self'}) { ${item} in`
  }
  site.needs.add('indexed')
  const pairs = `MvIndexed(${counted ?? expression(node.items, site)})`
  const identity = key === undefined ? 'offset' : key === 'self' ? 'element' : `element.${key}`
  return `ForEach(${pairs}, id: \\.${identity}) { ${index ?? '_'}, ${item} in`
}

/**
 * The key path from an element to what tells it from the others, or nothing when its position
 * does. The numbers of a count are their own positions.
 */
function identityOf({ key, item, index }: ir.Each, site: Site): string | undefined {
  if (!key || (key.kind === 'local' && key.name === index)) return undefined
  const path = pathFrom(item, key)
  if (path && key.type.kind !== 'object' && key.type.kind !== 'array') {
    return path.length === 0 ? 'self' : path.map(identifier).join('.')
  }
  refuse(
    site,
    'unsupported-key',
    key.type.kind === 'object'
      ? 'An object cannot be a key: use one of its fields'
      : 'Only the item, one of its fields or its position can be a key for now',
  )
  return undefined
}

function pathFrom(item: string, node: ir.Expression): string[] | undefined {
  if (node.kind === 'local') return node.name === item ? [] : undefined
  const before = node.kind === 'member' ? pathFrom(item, node.of) : undefined
  return before && node.kind === 'member' ? [...before, node.name] : undefined
}
