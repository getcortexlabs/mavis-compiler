import ts from 'typescript'
import { shape } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'

export function routeEditor(setup: NativeSetup) {
  const page = setup.elements.find((e) => e.tag === 'Page')
  if (!page) return
  const end = page.loc.end.offset - '</Page>'.length
  if (setup.uses('Dialogs', '@nativescript/core', 'Dialogs')) {
    for (const f of setup.functions)
      for (const statement of f.body?.statements ?? []) {
        if (!ts.isTryStatement(statement) || !statement.catchClause) continue
        const body = statement.catchClause.block.statements
        if (
          body.length !== 1 ||
          !ts.isExpressionStatement(body[0]!) ||
          !ts.isAwaitExpression(body[0].expression)
        )
          continue
        const alert = body[0].expression.expression
        if (
          !ts.isCallExpression(alert) ||
          alert.expression.getText() !== 'Dialogs.alert' ||
          alert.arguments.length !== 1
        )
          continue
        const arg = alert.arguments[0]!
        if (
          !ts.isObjectLiteralExpression(arg) ||
          arg.properties.length !== 3 ||
          !arg.properties.every(ts.isPropertyAssignment)
        )
          continue
        const props = new Map(
          arg.properties
            .filter(ts.isPropertyAssignment)
            .map((p) => [p.name.getText(), p.initializer]),
        )
        const title = props.get('title'),
          message = props.get('message'),
          ok = props.get('okButtonText')
        if (!title || !message || !ok || !ts.isStringLiteral(title) || !ts.isStringLiteral(ok))
          continue
        const escape = (s: string) =>
          s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
        setup.add("const mvAlertShown=ref(false)\nconst mvAlertMessage=ref('')")
        setup.replace(body[0], `mvAlertMessage.value=${message.getText()}\nmvAlertShown.value=true`)
        setup.edit(
          end,
          end,
          `<Alert v-model="mvAlertShown" title="${escape(title.text)}" :message="mvAlertMessage" confirmText="${escape(ok.text)}" />`,
        )
      }
  }
  for (const f of setup.functions)
    for (const statement of f.body?.statements ?? []) {
      if (!ts.isTryStatement(statement)) continue
      for (const s of statement.tryBlock.statements) {
        if (
          !ts.isForOfStatement(s) ||
          !ts.isArrayLiteralExpression(s.expression) ||
          !s.expression.elements.every(ts.isStringLiteral) ||
          !ts.isVariableDeclarationList(s.initializer) ||
          !s.initializer.declarations[0]
        )
          continue
        const frame = s.initializer.declarations[0].name.getText()
        const names = new Map([['$frame', frame]])
        if (
          !shape(
            s.statement,
            `()=> {
        const $failure=await $router.backToRoot({$frame,animated:false})
        if($failure&&$failure.type!==NavigationFailureType.duplicated)return
      }`,
            names,
          ) ||
          frame !== 'frame'
        )
          continue
        setup.replace(
          s,
          s.expression.elements
            .map((n) => `${names.get('$router')}.backToRoot({frame:${n.getText()}})`)
            .join('\n'),
        )
      }
    }
  if (!setup.uses('useRoute', 'vue-router-ns', 'useRoute')) return
  for (const d of setup.variables) {
    if (!d.initializer || !ts.isIdentifier(d.name)) continue
    if (shape(d.initializer, "$route.path.endsWith('$suffix')")) {
      setup.replace(d.initializer, `computed(()=>${d.initializer.getText()})`)
      const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && node.text === d.name.getText() && node !== d.name)
          setup.replace(node, node.text + '.value')
        else ts.forEachChild(node, visit)
      }
      visit(setup.source)
    }
  }
  for (const call of setup.calls) {
    const args = call.arguments
    if (
      call.expression.getText() !== 'usePageState' ||
      !setup.uses('usePageState', 'vue-router-ns', 'usePageState') ||
      args.length !== 2 ||
      !ts.isStringLiteral(args[0]!) ||
      !ts.isObjectLiteralExpression(args[1]!)
    )
      continue
    const [save, restore] = args[1].properties
    if (
      args[1].properties.length !== 2 ||
      !save ||
      !ts.isPropertyAssignment(save) ||
      !restore ||
      !ts.isMethodDeclaration(restore) ||
      restore.name.getText() !== 'restore' ||
      !restore.body ||
      restore.parameters.length !== 1
    )
      continue
    const match = shape(save.initializer, '()=>({...$draft.value})')
    if (!match) continue
    const draft = setup.variables.find((d) => d.name.getText() === match.get('$draft'))
    if (
      !draft?.initializer ||
      !ts.isCallExpression(draft.initializer) ||
      !draft.initializer.typeArguments?.[0] ||
      !draft.initializer.arguments[0] ||
      (!shape(draft.initializer.arguments[0], '({...$original})', match) &&
        !shape(draft.initializer.arguments[0], '{...$original}', match))
    )
      continue
    const model = draft.initializer.typeArguments[0].getText()
    const original = setup.variables.find((d) => d.name.getText() === match.get('$original'))
    if (
      !original?.initializer ||
      !shape(original.initializer, '$load(String($route.params.$key))', match)
    )
      continue
    const name = original.name.getText()
    const param = restore.parameters[0]!.name.getText()
    setup.replace(original.initializer, `ref<${model}>(${original.initializer.getText()})`)
    const update = (n: ts.Node) => {
      if (n === original || n === call) return
      if (ts.isIdentifier(n) && n.text === name) setup.replace(n, name + '.value')
      else ts.forEachChild(n, update)
    }
    update(setup.source)
    const body = restore.body
      .getText()
      .replace(new RegExp('\\b' + name + '\\b', 'g'), name + '.value')
    setup.replace(call.parent, `function mvRestoreDraft(${param}:${model})${body}`)
    setup.draft = { key: args[0].text, ref: draft.name.getText(), original: name }
  }
  for (const call of setup.calls) {
    if (!setup.uses('onBeforeRouteLeave', 'vue-router-ns', 'onBeforeRouteLeave')) break
    const names = shape(
      call,
      `onBeforeRouteLeave(async ($to)=>{
      if($to.path==='$except'||!$dirty.value)return
      return await Dialogs.confirm({title:'$title',message:'$message',okButtonText:'$ok',cancelButtonText:'$cancel'})
    })`,
    )
    if (!names || !setup.draft) continue
    setup.guard = {
      dirty: names.get('$dirty')!,
      except: names.get('$except')!,
      title: names.get('$title')!,
      message: names.get('$message')!,
      ok: names.get('$ok')!,
      cancel: names.get('$cancel')!,
    }
    setup.replace(call.parent)
  }
}
