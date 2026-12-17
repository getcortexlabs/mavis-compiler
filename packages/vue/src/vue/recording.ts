import ts from 'typescript'
import { shape } from './route-adapters.js'
import type { NativeSetup } from './native-setup.js'

// Only replace formatting of the current record. Never erase calls, writes,
// or additional branches inside the event or gap cases.
function formatsRecord(branch: ts.IfStatement, row: string) {
  if (branch.elseStatement || !ts.isReturnStatement(branch.thenStatement)) return false
  const literal = branch.thenStatement.expression
  if (!literal || !ts.isTemplateExpression(literal)) return false
  function projection(node: ts.Expression): boolean {
    if (ts.isPropertyAccessExpression(node)) return projection(node.expression)
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    ) {
      return projection(node.left) && (ts.isStringLiteral(node.right) || projection(node.right))
    }
    return ts.isIdentifier(node) && node.text === row
  }
  return literal.templateSpans.every((span) => projection(span.expression))
}

/** Project the router's bounded buffer into immutable snapshots. Native event
 * payloads have a different schema, so details display exactly the exported JSON. */
export function recording(setup: NativeSetup) {
  for (const decl of setup.variables) {
    const init = decl.initializer
    if (
      !init ||
      !ts.isIdentifier(decl.name) ||
      !setup.uses('shallowRef', 'nativescript-vue', 'shallowRef')
    )
      continue
    const names = shape(init, 'shallowRef($router.diagnostics?.recording())')
    if (!names) continue
    names.set('$capture', decl.name.text)
    const find = (key: string, pattern: string) => {
      const value = setup.variables.find(
        (d) => d.initializer && ts.isIdentifier(d.name) && shape(d.initializer, pattern, names),
      )
      if (value) names.set(key, value.name.getText())
      return value
    }
    const records = find('$records', 'computed(()=>$capture.value?.records??[])')
    const current = find('$current', 'computed(()=>$records.value[$index.value])')
    if (!current || !records) continue
    const detail = setup.variables.find(
      (d) =>
        d.initializer &&
        ts.isCallExpression(d.initializer) &&
        d.initializer.expression.getText() === 'computed' &&
        d.initializer.arguments[0] &&
        ts.isArrowFunction(d.initializer.arguments[0]) &&
        ts.isBlock(d.initializer.arguments[0].body) &&
        d.initializer.arguments[0].body.statements.length === 5,
    )
    if (!detail?.initializer || !ts.isCallExpression(detail.initializer)) continue
    const body = (detail.initializer.arguments[0] as ts.ArrowFunction).body as ts.Block
    const [read, empty, event, gap, json] = body.statements
    if (
      !read ||
      !empty ||
      !event ||
      !gap ||
      !json ||
      !shape(read, '()=>{const $row=$current.value}', names) ||
      !shape(empty, "()=>{if(!$row)return '$empty'}", names) ||
      !ts.isIfStatement(event) ||
      !shape(event.expression, "$row.kind==='event'", names) ||
      !ts.isIfStatement(gap) ||
      !shape(gap.expression, "$row.kind==='gap'", names) ||
      !formatsRecord(event, names.get('$row')!) ||
      !formatsRecord(gap, names.get('$row')!) ||
      !shape(json, '()=>{return JSON.stringify($row.snapshot,null,2)}', names)
    )
      continue
    const refresh = setup.functions.find(
      (f) =>
        f.body &&
        shape(
          f.body,
          `()=> {
      $router.diagnostics?.checkpoint()
      $capture.value=$router.diagnostics?.recording()
      $index.value=Math.max(0,$records.value.length-1)
      $copied.value=false
    }`,
          names,
        ),
    )
    if (!refresh?.name) continue
    const router = names.get('$router'),
      index = names.get('$index'),
      rows = records.name.getText()
    const buffer = router + '.diagnostics?.recording()'
    setup.replace(decl.initializer!, `ref({retainedBytes:0,droppedRecords:0})`)
    setup.replace(records.initializer!, 'ref<string[]>([])')
    setup.add(
      "import {onMounted as mvMounted} from 'nativescript-vue'\nconst mvKinds=ref<string[]>([])",
    )
    setup.replace(current.initializer!, `computed(()=>mvKinds.value[${index}.value]??'')`)
    setup.replace(
      detail.initializer,
      `computed(()=>${rows}.value[${index}.value]??${JSON.stringify(names.get('$empty'))})`,
    )
    const assign = refresh.body!.statements[1]!
    setup.replace(
      assign,
      `${rows}.value=${buffer}?.records.map(r=>JSON.stringify(r))??[]
    mvKinds.value=${buffer}?.records.map(r=>r.kind)??[]
    ${decl.name.text}.value={retainedBytes:${buffer}?.retainedBytes??0,droppedRecords:${buffer}?.droppedRecords??0}`,
    )
    for (const c of setup.calls)
      if (c.expression.getText() === refresh.name.text && !c.arguments.length)
        setup.replace(c, `mvMounted(()=>${refresh.name.text}())`)
    for (const f of setup.functions)
      for (const s of f.body?.statements ?? []) {
        if (
          !ts.isExpressionStatement(s) ||
          !shape(
            s.expression,
            'Utils.copyToClipboard(JSON.stringify($capture.value,null,2))',
            names,
          )
        )
          continue
        const meta = decl.name.text + '.value'
        setup.replace(
          s.expression,
          `Utils.copyToClipboard('{"records":['+${rows}.value.join(',')+'],"retainedBytes":'+String(${meta}.retainedBytes)+',"droppedRecords":'+String(${meta}.droppedRecords)+'}')`,
        )
      }
    for (const { value, p } of setup.directives('bind', 'text')) {
      const field = current.name.getText() + '?.kind'
      if (value.includes(field))
        setup.edit(
          p.exp!.loc.start.offset,
          p.exp!.loc.end.offset,
          value.replace(field, current.name.getText()).replace('??', '||'),
        )
    }
  }
}
