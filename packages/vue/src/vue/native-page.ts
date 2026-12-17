import ts from 'typescript'
import { NodeTypes } from '@vue/compiler-dom'
import { shape } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'

export function nativePage(setup: NativeSetup) {
  const page = setup.elements.find((e) => e.tag === 'Page')
  if (
    page &&
    page.props.some(
      (p) =>
        p.type === NodeTypes.ATTRIBUTE &&
        p.name === 'actionBarHidden' &&
        p.value?.content === 'true',
    ) &&
    !page.props.some((p) => p.type === NodeTypes.ATTRIBUTE && p.name === 'backButtonHidden') &&
    [...setup.directives('on', 'back'), ...setup.directives('on', 'tap')].some((e) =>
      /^\w+\.back\(\)$/.test(e.value),
    )
  ) {
    setup.edit(page.loc.start.offset + 5, page.loc.start.offset + 5, ' backButtonHidden="true"')
  }
  for (const [event, kind] of [
    ['navigatedTo', 'enter'],
    ['navigatedFrom', 'leave'],
  ] as const) {
    for (const handler of setup.directives('on', event)) {
      if (handler.element !== page || setup.pageEvents?.[kind]) continue
      const fn = setup.functions.find((f) => f.name?.text === handler.value)
      if (!fn?.body || fn.parameters.length || fn.modifiers?.length) continue
      setup.pageEvents ??= {}
      setup.pageEvents[kind] = handler.value
      setup.edit(handler.start, handler.end)
    }
  }
  if (setup.uses('useNavigationFocus', 'vue-router-ns', 'useNavigationFocus')) {
    for (const c of setup.calls) {
      const match = shape(c, "useNavigationFocus({initial:'$id'})")
      if (match) {
        setup.focus = match.get('$id')
        setup.replace(c.parent)
      }
    }
    for (const d of setup.variables) {
      const match = d.initializer && shape(d.initializer, "useNavigationFocus({return:'$id'})")
      if (!match || !ts.isIdentifier(d.name)) continue
      match.set('$focus', d.name.text)
      for (const f of setup.functions)
        for (const s of f.body?.statements ?? []) {
          if (ts.isExpressionStatement(s) && shape(s.expression, "$focus.remember('$id')", match)) {
            setup.focus = match.get('$id')
            setup.replace(s)
            setup.replace(d.parent.parent)
          }
        }
    }
  }
  // Local route catalogs have no pending network work. Only lower a Deferred
  // default slot under this contract. A rejected loader still fails in lowerScript.
  if (
    setup.uses('useRouteData', 'vue-router-ns', 'useRouteData') &&
    setup.uses('Deferred', 'vue-router-ns', 'Deferred')
  ) {
    const details = setup.variables.find(
      (d) => d.initializer && shape(d.initializer, 'useRouteData($loader)'),
    )
    const binding =
      details &&
      setup.variables.find(
        (d) =>
          d.initializer?.getText() === details.name.getText() && ts.isObjectBindingPattern(d.name),
      )
    if (details && binding && ts.isObjectBindingPattern(binding.name)) {
      const status = binding.name.elements
        .find((e) => (e.propertyName ?? e.name).getText() === 'status')
        ?.name.getText()
      for (const e of setup.elements) {
        if (e.tag === 'Deferred' && !e.props.length) {
          const children = e.children.filter((c) => c.type === NodeTypes.ELEMENT)
          if (
            children.length === 2 &&
            children[1]?.tag === 'template' &&
            children[1].props.some(
              (p) =>
                p.type === NodeTypes.DIRECTIVE &&
                p.name === 'slot' &&
                p.arg?.loc.source === 'fallback',
            )
          )
            setup.edit(e.loc.start.offset, e.loc.end.offset, children[0]!.loc.source)
        }
        if (
          e.tag === 'Button' &&
          e.props.some(
            (p) =>
              p.type === NodeTypes.DIRECTIVE &&
              p.name === 'if' &&
              p.exp?.loc.source === status + " === 'error'",
          ) &&
          setup
            .directives('on', 'tap')
            .some((d) => d.element === e && d.value === details.name.getText() + '.reload()')
        )
          setup.edit(e.loc.start.offset, e.loc.end.offset)
      }
    }
  }
  // Native windows already lay out inside their safe area. A page measuring
  // its own width can follow the window directly, including rotation.
  for (const f of setup.functions) {
    if (!f.name || !f.body) continue
    const match = shape(
      f.body,
      `()=> {
      const $page=$object as Page
      const $insets=$page.ios?.view.safeAreaInsets
      $top.value=$insets?.top??0
      $bottom.value=$insets?.bottom??0
      const $width=$page.getActualSize().width
      if($width>0)$height.value=Math.round($width*$limit)
    }`,
    )
    if (!match) continue
    const height = setup.variables.find((d) => d.name.getText() === match.get('$height'))
    if (
      !height?.initializer ||
      !shape(height.initializer, 'ref(Math.round(Screen.mainScreen.widthDIPs*$limit))', match)
    )
      continue
    const scroll = setup.functions.find(
      (g) =>
        g.body &&
        shape(
          g.body,
          `()=> {
      $position.$handler({object,eventName:'scroll'})
      $style.value=(object as ScrollView).verticalOffset<$height.value-$gap-$top.value?'light':'dark'
    }`,
          match,
        ),
    )
    if (
      !scroll ||
      !setup
        .directives('bind', 'statusBarStyle')
        .some((d) => d.value === match.get('$style') && d.element.tag === 'Page')
    )
      continue
    setup.add("import {computed as mvMeasure} from 'nativescript-vue'")
    setup.replace(
      height.initializer,
      `mvMeasure(()=>Math.round(Screen.mainScreen.widthDIPs*${match.get('$limit')}))`,
    )
    setup.replace(f)
    setup.replace(scroll)
    for (const d of setup.directives('on')) {
      if (
        d.element.tag === 'Page' &&
        d.value === f.name.text &&
        ['layoutChanged', 'loaded'].includes(d.p.arg?.loc.source ?? '')
      )
        setup.edit(d.start, d.end)
      if (
        d.element.tag === 'ScrollView' &&
        d.value === scroll.name?.text &&
        d.p.arg?.loc.source === 'scroll'
      )
        setup.edit(
          d.start,
          d.end,
          `@scroll="${match.get('$position')}.${match.get('$handler')}" :mvStatusBoundary="${match.get('$height')} - ${match.get('$gap')} - ${match.get('$top')}"`,
        )
    }
    for (const d of setup.directives('bind', 'statusBarStyle'))
      if (d.value === match.get('$style')) setup.edit(d.start, d.end)
    for (const e of setup.elements)
      for (const p of e.props)
        if (
          p.type === NodeTypes.ATTRIBUTE &&
          ((p.name === 'iosIgnoreSafeArea' && p.value?.content === 'true') ||
            (p.name === 'iosContentInsetAdjustmentBehavior' && p.value?.content === 'never'))
        )
          setup.edit(p.loc.start.offset, p.loc.end.offset)
  }
}

/** A bounded page-state cursor over a fixed list of images. Expand the lookup
 * to a finite choice so the bundler can include all the local assets. */
export function gallery(setup: NativeSetup) {
  if (!setup.uses('usePageState', 'vue-router-ns', 'usePageState')) return
  for (const c of setup.calls) {
    const names = shape(
      c,
      `usePageState('$key',{
      save:()=>({$field:$index.value}),
      restore($value){
        if(Number.isInteger($value.$field)&&$value.$field>=0&&$value.$field<$list.value.length){
          $index.value=$value.$field
        }
      }
    })`,
    )
    if (!names) continue
    const list = setup.variables.find((d) => d.name.getText() === names.get('$list'))?.initializer
    if (!list || !ts.isCallExpression(list) || list.expression.getText() !== 'computed') continue
    const getter = list.arguments[0]
    if (!getter || !ts.isArrowFunction(getter) || !ts.isArrayLiteralExpression(getter.body))
      continue
    const array = getter.body.elements
    if (
      !array.length ||
      !array.every((e) => ts.isIdentifier(e) || ts.isPropertyAccessExpression(e))
    )
      continue
    const field = names.get('$field')!,
      ref = names.get('$index')!,
      key = names.get('$key')!
    const images = setup
      .directives('bind', 'src')
      .filter((d) => d.element.tag === 'Image' && d.value === names.get('$list') + '[' + ref + ']')
    if (!images.length) continue
    setup.replace(c.parent)
    setup.index = { key, ref, field, count: array.length }
    const expression = array
      .map((e) => e.getText().replace(/^\w+\./, ''))
      .reduce((a, b, i) => `${ref}===${i}?${b}:${a}`)
    for (const d of images)
      setup.edit(d.p.exp!.loc.start.offset, d.p.exp!.loc.end.offset, expression)
  }
}
