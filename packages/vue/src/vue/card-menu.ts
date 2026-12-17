import ts from 'typescript'
import { NodeTypes } from '@vue/compiler-dom'
import { shape } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'
import type { pageActions } from './page-actions.js'

/** Resolve a single injected action and a component preview. The preview's
 * argument is still type checked by the component frontend. */
export function cardMenu(setup: NativeSetup, actions: ReturnType<typeof pageActions>) {
  if (!actions || !setup.uses('RouterLink', 'vue-router-ns', 'RouterLink')) return
  const [owner, source, key, extra] = actions.id.split('.')
  if (!owner || !source || !key || extra) return
  const link = setup.directives('bind', 'menu').find((d) => d.element.tag === 'RouterLink')
  if (!link) return
  const decl = setup.variables.find((d) => d.name.getText() === link.value)
  if (!decl?.initializer) return
  const names = new Map([
    ['$api', actions.api],
    ['$owner', owner],
    ['$source', source],
    ['$id', key],
  ])
  const init = decl.initializer
  if (!ts.isCallExpression(init)) return
  const getter = init.arguments[0]
  if (
    !getter ||
    !ts.isArrowFunction(getter) ||
    !ts.isParenthesizedExpression(getter.body) ||
    !ts.isObjectLiteralExpression(getter.body.expression)
  )
    return
  const size = getter.body.expression.properties.find((p) => p.name?.getText() === 'size')
  if (!size || !ts.isPropertyAssignment(size) || !ts.isObjectLiteralExpression(size.initializer))
    return
  const [w, h] = size.initializer.properties.map((p) =>
    ts.isPropertyAssignment(p) && ts.isNumericLiteral(p.initializer)
      ? Number(p.initializer.text)
      : 0,
  )
  if (
    !w ||
    !h ||
    w > 2048 ||
    h > 2048 ||
    init.expression.getText() !== 'computed' ||
    !shape(
      getter,
      `()=>({
    preview:$preview,props:{$prop:$owner.$source},size:{width:${w},height:${h}},
    openTitle:'$open', actions:$api.menu([$owner.$source.$id])
  })`,
      names,
    )
  )
    return
  setup.menu = {
    preview: names.get('$preview')!,
    prop: names.get('$prop')!,
    open: names.get('$open')!,
    source,
    width: w,
    height: h,
    link: link.value,
  }
  setup.replace(decl.parent.parent)
  setup.edit(link.start, link.end, `:menu="mvActionTitle" :previewValue="${source}"`)
}

/** A zoom link needs no menu or preload handler. Keep the zoom flag until
 * template lowering can pair the tagged image with the typed destination. */
export function sharedLinks(setup: NativeSetup) {
  for (const transition of setup.directives('bind', 'transition')) {
    if (
      transition.element.tag !== 'RouterLink' ||
      !setup.uses('SharedTransition', '@nativescript/core', 'SharedTransition')
    )
      continue
    const zoom = transition.element.props.find(
      (p) => p.type === NodeTypes.ATTRIBUTE && p.name === 'zoom' && !p.value,
    )
    const custom = setup.variables.find((d) => d.name.getText() === transition?.value)
    if (
      transition &&
      zoom &&
      custom?.initializer &&
      shape(custom.initializer, 'SharedTransition.custom(new PageTransition())')
    ) {
      setup.replace(custom.parent.parent)
      setup.edit(transition.start, transition.end)
    }
  }
}

/** Native route preparation is synchronous. The gesture owns the cache
 * entries until a drag, cancellation, delayed release, or view disposal. */
export function preparation(setup: NativeSetup) {
  if (
    !setup.uses('useRoutePreload', 'vue-router-ns', 'useRoutePreload') ||
    !setup.uses('useRouteDataPreload', 'vue-router-ns', 'useRouteDataPreload')
  )
    return
  const touch = setup.directives('on', 'touch')[0]
  const prepare = setup.functions.find((f) => f.name?.text === touch?.value)
  if (!touch || !prepare?.body || !prepare.name) return
  const condition = prepare.body.statements[0]
  if (!condition || !ts.isIfStatement(condition) || !ts.isBlock(condition.thenStatement)) return
  const path = condition.thenStatement.statements[3]
  const target =
    path && ts.isVariableStatement(path) && path.declarationList.declarations[0]?.initializer
  if (!target || !ts.isTemplateExpression(target)) return
  const names = new Map<string, string>()
  const match = shape(
    prepare.body,
    `()=> {
    if($event.action==='down'){
      $release()
      if(!$enabled.value)return
      $origin={x:$event.getX(),y:$event.getY()}
      const $to=${target.getText()}
      $leases=[$code($to),$data($to,$loader)]
    }else if($event.action==='cancel'||($event.action==='move'&&Math.hypot($event.getX()-$origin.x,$event.getY()-$origin.y)>$limit))
      $release()
    else if($event.action==='up')$timer=setTimeout($release,$delay)
  }`,
    names,
  )
  if (!match) return
  const release = setup.functions.find((f) => f.name?.text === names.get('$release'))
  const cleanup = setup.calls.find((c) => shape(c, 'onUnmounted($release)', names))
  if (
    !cleanup ||
    !release?.body ||
    !shape(
      release.body,
      `()=>{clearTimeout($timer)
    $leases.forEach(($lease)=>$lease.cancel())
    $leases=[]}`,
      names,
    )
  )
    return
  const vars = ['$code', '$data', '$origin', '$leases', '$timer'].map((k) =>
    setup.variables.find((d) => d.name.getText() === names.get(k)),
  )
  const [code, data, origin, leases, timer] = vars
  if (
    !code?.initializer ||
    !data?.initializer ||
    !origin?.initializer ||
    !leases?.initializer ||
    !timer ||
    timer.initializer ||
    !shape(code.initializer, 'useRoutePreload()') ||
    !shape(data.initializer, 'useRouteDataPreload()') ||
    !shape(origin.initializer, '{x:0,y:0}') ||
    !shape(leases.initializer, '[]')
  )
    return
  for (const d of vars) setup.replace(d!.parent.parent)
  setup.replace(cleanup.parent)
  setup.replace(release)
  setup.add(
    "import {useRouter as mvUseRouter} from 'vue-router-ns'\nconst mvPreparationRouter=mvUseRouter()",
  )
  setup.replace(
    prepare,
    `function ${prepare.name.text}(){
    if(${names.get('$enabled')}.value){
      mvPreparationRouter.preload(${target.getText()})
      mvPreparationRouter.preloadData(${target.getText()},${names.get('$loader')})
    }
  }`,
  )
  setup.preparation = {
    handler: prepare.name.text,
    threshold: Number(names.get('$limit')),
    delay: Number(names.get('$delay')),
  }
}
