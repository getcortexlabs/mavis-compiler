import ts from 'typescript'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { AuthoredFile } from '@getcortexlabs/mavis-compiler-typescript'
import { modalOptions } from './route-options.js'
import { readRoutes } from './router.js'
import { nativeScriptRoot } from './nativescript.js'
import { readSfc } from './sfc.js'
import type { NativeSetup } from './native-setup.js'
import { shape, constant } from './route-adapters.js'

function field(node: ts.Expression | undefined, key: string) {
  if (!node || !ts.isObjectLiteralExpression(node)) return
  const prop = node.properties.find((p) => p.name?.getText() === key)
  if (prop && ts.isPropertyAssignment(prop)) return prop.initializer
}

// Only rewrite property reads in the initializer, never string literals or
// unrelated property names sharing the same prefix.
function initialize(
  body: ts.Node,
  props: string,
  inputs: Map<string, string>,
  computed: Map<string, string>,
) {
  let at = body.getStart(),
    result = ''
  const source = body.getSourceFile().text
  function visit(n: ts.Node) {
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression)) {
      const obj = n.expression.text
      const key = n.name.text
      const replacement =
        obj === props ? inputs.get(key) : key === 'value' ? computed.get(obj) : undefined
      if (replacement !== undefined) {
        result += source.slice(at, n.getStart()) + replacement
        at = n.end
        return
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(body)
  return result + source.slice(at, body.end)
}

function routerCall(node: ts.Expression, method: string) {
  if (
    !ts.isPropertyAccessExpression(node) ||
    node.name.text !== method ||
    !ts.isIdentifier(node.expression)
  )
    return false
  const init = constant(node.getSourceFile(), node.expression.text)
  return !!init && !!shape(init, 'useRouter()')
}

/** Scalar fields of a modal whose local refs or computations read optional props.
 * Use one transient module per sheet. No user data goes into a URL, persisted
 * router history or diagnostic record. Only a committed reply is consumed. */
function contract(source: ts.SourceFile) {
  for (const s of source.statements) {
    if (!ts.isVariableStatement(s) || s.declarationList.declarations.length !== 1) continue
    const d = s.declarationList.declarations[0]!
    if (!ts.isIdentifier(d.name) || !d.initializer || !ts.isCallExpression(d.initializer)) continue
    const defaults = d.initializer.expression.getText() === 'withDefaults'
    const call = defaults ? d.initializer.arguments[0] : d.initializer
    if (!call || !ts.isCallExpression(call) || call.expression.getText() !== 'defineProps') continue
    const type = call.typeArguments?.[0]
    if (!type || !ts.isTypeLiteralNode(type)) continue
    const fields = new Map<string, { type: string; seed: string }>()
    for (const p of type.members) {
      if (!ts.isPropertySignature(p) || !p.questionToken || !ts.isIdentifier(p.name) || !p.type)
        return
      const name = p.name.text
      const kind = p.type.getText()
      if (!['string', 'number', 'boolean'].includes(kind)) return
      const seed = defaults ? field(d.initializer.arguments[1], name) : undefined
      if (
        seed &&
        !(
          ts.isNumericLiteral(seed) ||
          ts.isStringLiteral(seed) ||
          seed.kind === ts.SyntaxKind.TrueKeyword ||
          seed.kind === ts.SyntaxKind.FalseKeyword
        )
      )
        return
      fields.set(name, { type: kind, seed: seed?.getText() ?? 'undefined' })
    }
    const used = new Set<string>()
    const props = d.name.text
    function collect(node: ts.Node) {
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === props
      )
        used.add(node.name.text)
      ts.forEachChild(node, collect)
    }
    for (const statement of source.statements)
      if (ts.isVariableStatement(statement))
        for (const item of statement.declarationList.declarations) {
          const init = item.initializer
          if (
            init &&
            ts.isCallExpression(init) &&
            ['ref', 'computed'].includes(init.expression.getText())
          )
            collect(init)
        }
    if (!fields.size || ![...fields.keys()].every((key) => used.has(key))) return
    return { fields, statement: s, props: d.name.text }
  }
}

export function modalValues(setup: NativeSetup) {
  const source = setup.source
  if (
    !/pushForResult|defineProps/.test(source.text) ||
    !setup.uses('useRouter', 'vue-router-ns', 'useRouter')
  )
    return
  const root = nativeScriptRoot(source.fileName)
  if (!root) return
  const routes = readRoutes(join(root, 'entry.vue'))
  if (!('routes' in routes)) return
  for (const route of routes.routes) {
    if (!route.modal || !existsSync(route.file) || !/^[A-Za-z_]\w*$/.test(route.component)) continue
    const own = route.file === source.fileName
    if (!own && !source.text.includes(route.path)) continue
    const target = own
      ? source
      : (() => {
          let text: string
          try {
            text = readFileSync(route.file, 'utf8')
          } catch {
            return
          }
          const file = new AuthoredFile(route.file, text)
          const range = readSfc(file).script
          return (
            range &&
            ts.createSourceFile(
              route.file,
              file.text.slice(range.start, range.end),
              ts.ScriptTarget.Latest,
              true,
            )
          )
        })()
    const contract_ = target && contract(target)
    if (!contract_) continue
    const { fields, statement, props } = contract_
    const keys = [...fields.keys()]
    const modulePath = join(root, 'Mv' + route.component + 'Values.ts')
    if (existsSync(modulePath)) continue
    const prefix = 'mv' + route.component
    const input = (key: string) => prefix + 'In_' + key
    const replies = prefix + 'Replies'
    const sequence = prefix + 'Sequence'
    const model = 'Mv' + route.component + 'Reply'
    const token = prefix + 'Token'
    const spec = relative(dirname(source.fileName), modulePath.slice(0, -3))
    const connect = () => {
      if (setup.modules.has(modulePath)) return
      setup.modules.set(
        modulePath,
        `import { ref } from 'nativescript-vue'
export const ${sequence}=ref(0)
export interface ${model}{ ${token}:string; ${keys.map((k) => k + ':' + fields.get(k)!.type).join(';')} }
export const ${replies}=ref<${model}[]>([])
` +
          [...fields]
            .map(
              ([k, { type, seed }]) =>
                `export const ${input(k)}=ref<${type}${seed === 'undefined' ? '|undefined' : ''}>(${seed})`,
            )
            .join('\n'),
      )
      setup.add(
        `import {${sequence},${replies},${keys.map(input).join(',')}} from ${JSON.stringify(spec.startsWith('.') ? spec : './' + spec)}`,
      )
    }
    if (own) {
      connect()
      setup.formInputs = { pattern: route.path, names: keys.map(input) }
      setup.replace(statement)
      const initial = new Map<string, string>()
      for (const d of setup.variables) {
        const init = d.initializer
        if (
          !init ||
          !ts.isCallExpression(init) ||
          !ts.isIdentifier(d.name) ||
          !['computed', 'ref'].includes(init.expression.getText())
        )
          continue
        const getter = init.expression.getText() === 'computed'
        const val = init.arguments[0]
        if (!val) continue
        const body = getter && ts.isArrowFunction(val) ? val.body : val
        const text = initialize(
          body,
          props,
          new Map(keys.map((key) => [key, input(key) + '.value'])),
          initial,
        )
        if (text === body.getText()) continue
        if (getter) initial.set(d.name.text, '(' + text + ')')
        setup.replace(body, text)
      }
      for (const fn of setup.functions)
        for (const s of fn.body?.statements ?? []) {
          if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression)) continue
          const c = s.expression
          if (
            !routerCall(c.expression, 'back') ||
            c.arguments.length !== 1 ||
            !ts.isObjectLiteralExpression(c.arguments[0]!) ||
            c.arguments[0]!.properties.length !== 1
          )
            continue
          const result = field(c.arguments[0], 'result')
          if (
            !result ||
            !ts.isObjectLiteralExpression(result) ||
            result.properties.length !== keys.length ||
            !keys.every((k) => field(result, k))
          )
            continue
          setup.replace(
            s,
            `${sequence}.value++\nconst ${prefix}Key=String(${sequence}.value)\n` +
              `${replies}.value=[...${replies}.value,{${token}:${prefix}Key,${keys.map((k) => k + ':' + field(result, k)!.getText()).join(',')}}]` +
              `\n${c.expression.getText()}({result:${prefix}Key})`,
          )
        }
    }
    for (const fn of setup.functions)
      for (const s of fn.body?.statements ?? []) {
        if (!ts.isVariableStatement(s) || s.declarationList.declarations.length !== 1) continue
        const variable = s.declarationList.declarations[0]!
        const await_ = variable.initializer
        if (!await_ || !ts.isAwaitExpression(await_) || !ts.isCallExpression(await_.expression))
          continue
        const call = await_.expression
        const [path, options] = call.arguments
        if (
          !routerCall(call.expression, 'pushForResult') ||
          call.arguments.length !== 2 ||
          !path ||
          !ts.isStringLiteral(path) ||
          path.text !== route.path ||
          !options ||
          !ts.isObjectLiteralExpression(options) ||
          !(
            options.properties.length === 1 ||
            (options.properties.length === 2 && field(options, 'modal'))
          )
        )
          continue
        const presentation = field(options, 'modal')
        const modal = presentation ? modalOptions(presentation) : route.modal
        if (!modal) continue
        const args = field(options, 'props')
        if (!args || !ts.isObjectLiteralExpression(args)) continue
        const first = args.properties[0]
        const spread =
          first && args.properties.length === 1 && ts.isSpreadAssignment(first)
            ? first.expression
            : undefined
        if (
          !spread &&
          (!args.properties.every(
            (p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && fields.has(p.name.text),
          ) ||
            new Set(args.properties.map((p) => p.name?.getText())).size !== args.properties.length)
        )
          continue
        if (spread && !shape(spread, '$filters.value')) continue
        const name = variable.name.getText()
        const type = call.typeArguments?.[0]?.getText()
        const scalar = type && ['number', 'string', 'boolean'].includes(type) ? type : undefined
        const next = fn.body!.statements[fn.body!.statements.indexOf(s) + 1]
        if (!next || !ts.isIfStatement(next)) continue
        if (scalar) {
          const names = new Map([['$value', name]])
          if (shape(next.expression, "typeof $value==='" + scalar + "'", names))
            setup.replace(next.expression, name + '!==undefined')
          else if (!shape(next.expression, '$value!==undefined', names)) continue
        } else {
          if (next.expression.getText() !== name || !ts.isBlock(next.thenStatement)) continue
          const set = next.thenStatement.statements[0]
          if (
            !set ||
            !shape(set, '()=>{$store.value=$value}', new Map([['$value', name]])) ||
            !ts.isExpressionStatement(set) ||
            !ts.isBinaryExpression(set.expression)
          )
            continue
          setup.replace(
            set,
            `const ${prefix}Answer=${replies}.value.find(row=>row.${token}===${name})
${replies}.value=${replies}.value.filter(row=>row.${token}!==${name})
if(${prefix}Answer)${set.expression.left.getText()}={${keys.map((k) => k + ':' + prefix + 'Answer.' + k).join(',')}}`,
          )
        }
        connect()
        if (presentation) setup.presentations.push({ path: route.path, modal })
        const assign = keys.map(
          (k) =>
            input(k) +
            '.value=' +
            (spread
              ? spread.getText() + '.' + k
              : (field(args, k)?.getText() ?? fields.get(k)!.seed)),
        )
        setup.replace(
          s,
          assign.join('\n') +
            `\nconst ${name}=await ${call.expression.getText()}<${scalar ?? 'string'}>(${path.getText()})`,
        )
      }
  }
}
