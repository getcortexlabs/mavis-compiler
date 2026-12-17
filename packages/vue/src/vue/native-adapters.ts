import { routeEditor } from './route-editor.js'
import { cardMenu, preparation, sharedLinks } from './card-menu.js'
import { nativePage, gallery } from './native-page.js'
import { modalValues } from './modal-values.js'
import { recording } from './recording.js'
import ts from 'typescript'
import { shape } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'
import type { pageActions } from './page-actions.js'

export function nativeAdapters(setup: NativeSetup, actions: ReturnType<typeof pageActions>) {
  cardMenu(setup, actions)
  sharedLinks(setup)
  preparation(setup)
  nativePage(setup)
  gallery(setup)
  recording(setup)
  modalValues(setup)
  routeEditor(setup)
  for (const d of setup.variables) {
    const init = d.initializer
    if (!init || !ts.isIdentifier(d.name)) continue
    if (
      ts.isArrayLiteralExpression(init) &&
      init.elements.length &&
      init.elements.every(ts.isStringLiteral) &&
      ts.isVariableDeclarationList(d.parent) &&
      d.parent.flags & ts.NodeFlags.Const &&
      setup.uses('ref', 'nativescript-vue', 'ref') &&
      setup.directives('for').some((e) => e.value.endsWith(' in ' + d.name.getText()))
    ) {
      let read = false
      const visit = (n: ts.Node) => {
        if (n === d) return
        if (ts.isIdentifier(n) && n.text === d.name.getText()) read = true
        else ts.forEachChild(n, visit)
      }
      visit(setup.source)
      if (read) continue
      setup.replace(init, `ref(${init.getText()})`)
    }
    if (
      shape(init, 'ref(Screen.mainScreen.widthDIPs)') &&
      setup.uses('Screen', '@nativescript/core', 'Screen')
    ) {
      const resize = setup.functions.find(
        (f) =>
          f.body &&
          shape(
            f.body,
            `()=>{const $size = ($view as View).getActualSize().width
        if($size>0) $width.value=$size}`,
            new Map([['$width', d.name.getText()]]),
          ),
      )
      const event = setup
        .directives('on', 'layoutChanged')
        .find((e) => e.value === resize?.name?.text)
      if (resize && event) {
        setup.replace(resize)
        setup.edit(event.start, event.end)
        setup.replace(init, 'computed(()=>Screen.mainScreen.widthDIPs)')
      }
    }
  }
  for (const { value, start, end, element } of setup.directives('on', 'checkedChange')) {
    const fn = /^(\w+)\(\$event\.object\.checked\)$/.exec(value)?.[1]
    const checked = setup.directives('bind', 'checked').find((e) => e.element === element)
    if (!fn || element.tag !== 'Switch' || !checked || !/^\w+$/.test(checked.value)) continue
    setup.add(`import {watch as mvWatch} from 'nativescript-vue'
      const mvChecked=ref(${checked.value}.value)
      mvWatch(mvChecked, (value)=>${fn}(value))`)
    setup.edit(checked.start, checked.end, 'v-model="mvChecked"')
    setup.edit(start, end)
  }
  for (const { value, start, end, element } of setup.directives('on', 'returnPress')) {
    if (
      element.tag === 'TextView' &&
      value === '$event.object.dismissSoftInput()' &&
      element.props.some(
        (p) => p.name === 'returnKeyType' && 'value' in p && p.value?.content === 'done',
      )
    )
      setup.edit(start, end)
  }
}
