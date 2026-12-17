import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import ts from 'typescript'
import { shape, imported, relativeFile, constant } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'

/** An injected menu whose entries are pure projections of a catalog and a
 * shared list of ids. Its title and image stay reactive after injection. */
function actions(source: ts.SourceFile, local: string) {
  const ref = imported(source, local)
  if (!ref) return
  const path = relativeFile(source, ref.module)
  if (!path) return
  const module = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  const exported = module.statements
    .filter(ts.isFunctionDeclaration)
    .filter((f) => f.body && f.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
  const names = new Map<string, string>()
  const provider = exported.find(
    (f) =>
      !f.parameters.length &&
      shape(
        f.body!,
        `() => {
    const $actions = usePageActions($items.map(($item)=>({
      id:$item.$id,
      title:()=>$saved.value.includes($item.$id)?'$remove':'$add',
      image:()=>($saved.value.includes($item.$id)?'$off':'$on'),
      run:()=>$toggle($item.$id)
    })))
    provide($key,$actions)
  }`,
        names,
      ),
  )
  if (
    !provider ||
    imported(module, 'usePageActions')?.module !== 'vue-router-ns' ||
    imported(module, 'provide')?.module !== 'nativescript-vue'
  )
    return
  const key = constant(module, names.get('$key')!)
  if (!key || !shape(key, "Symbol('$description')")) return
  const identity = path + '#' + names.get('$key')
  if (ref.name === provider.name?.text) return { identity }
  const consumer = exported.find((f) => f.name?.text === ref.name)
  const param = consumer?.parameters[0]?.name
  if (
    !consumer ||
    !param ||
    consumer.parameters.length !== 1 ||
    !ts.isIdentifier(param) ||
    imported(module, 'inject')?.module !== 'nativescript-vue'
  )
    return
  names.set('$get', param.text)
  if (
    !shape(
      consumer.body!,
      `()=> {
    const $api = inject($key)
    if(!$api)throw new Error('$error')
    const $active=computed(()=>$saved.value.includes($get()))
    const $action=computed(()=>$api.get($get())!)
    return {$api,$action,$active}
  }`,
      names,
    )
  )
    return
  const imports: string[] = []
  for (const token of ['$saved', '$toggle']) {
    const from = imported(module, names.get(token)!)
    if (!from || !from.module.startsWith('.')) return
    const spec = relative(dirname(source.fileName), resolve(dirname(path), from.module))
    imports.push(
      `import { ${from.name} as mv${token.slice(1)} } from ${JSON.stringify(spec.startsWith('.') ? spec : './' + spec)}`,
    )
  }
  return { identity, consumer: { names, imports } }
}

export function pageActions(setup: NativeSetup) {
  function consume(name: string) {
    for (const s of setup.source.statements) {
      if (!ts.isImportDeclaration(s)) continue
      const bindings = s.importClause?.namedBindings
      if (
        bindings &&
        ts.isNamedImports(bindings) &&
        !s.importClause?.name &&
        bindings.elements.length === 1 &&
        bindings.elements[0]?.name.text === name
      )
        setup.replace(s)
    }
  }
  for (const call of setup.calls) {
    if (!ts.isIdentifier(call.expression) || call.arguments.length) continue
    const match = actions(setup.source, call.expression.text)
    if (match && !match.consumer) {
      consume(call.expression.text)
      setup.provides.add(match.identity)
      setup.replace(call.parent)
    }
  }
  for (const { name, initializer: call, parent } of setup.variables) {
    if (
      !ts.isObjectBindingPattern(name) ||
      !call ||
      !ts.isCallExpression(call) ||
      !ts.isIdentifier(call.expression) ||
      call.arguments.length !== 1
    )
      continue
    const get = call.arguments[0]!
    if (
      !ts.isArrowFunction(get) ||
      get.parameters.length ||
      !ts.isPropertyAccessExpression(get.body)
    )
      continue
    const match = actions(setup.source, call.expression.text)
    if (
      !match?.consumer ||
      !ts.isVariableDeclarationList(parent) ||
      parent.declarations.length !== 1
    )
      continue
    const { names, imports } = match.consumer
    const fields = name.elements.map((p) => p.name.getText())
    const api = names.get('$api'),
      active = names.get('$active'),
      action = names.get('$action')
    if (
      !api ||
      !active ||
      !action ||
      name.elements.some((e) => e.propertyName || e.initializer) ||
      ![api, active, action].every((x) => fields.includes(x))
    )
      continue
    const id = get.body.getText()
    const title = `${active}.value ? ${JSON.stringify(names.get('$remove'))} : ${JSON.stringify(names.get('$add'))}`
    setup.replace(
      parent.parent,
      `${imports.join('\n')}
    import {computed as mvDerived} from 'nativescript-vue'
    const ${active}=mvDerived(()=>mvsaved.value.includes(${id}))
    const mvActionTitle=mvDerived(()=>${title})
    function mvDispatch(){mvtoggle(${id})}`,
    )
    consume(call.expression.text)
    setup.needs.add(match.identity)
    for (const { p, value } of setup.directives('bind')) {
      const to =
        value === action + '.title'
          ? 'mvActionTitle'
          : value === action + '.enabled'
            ? 'true'
            : undefined
      if (to) setup.edit(p.exp!.loc.start.offset, p.exp!.loc.end.offset, to)
    }
    for (const { p, value } of setup.directives('on', 'tap')) {
      if (value === api + '.dispatch(' + id.replace(/^\w+\./, '') + ')')
        setup.edit(p.exp!.loc.start.offset, p.exp!.loc.end.offset, 'mvDispatch')
    }
    return { api, id, active, names }
  }
}
