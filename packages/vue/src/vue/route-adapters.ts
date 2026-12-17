import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import ts from 'typescript'
import { size } from './route-options.js'

function imported(source: ts.SourceFile, local: string) {
  for (const s of source.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      !ts.isStringLiteral(s.moduleSpecifier) ||
      s.importClause?.isTypeOnly
    )
      continue
    const bindings = s.importClause?.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) continue
    const item = bindings.elements.find((b) => !b.isTypeOnly && b.name.text === local)
    if (item) return { module: s.moduleSpecifier.text, name: (item.propertyName ?? item.name).text }
  }
}

function constant(source: ts.SourceFile, name: string, exported = false) {
  for (const s of source.statements) {
    if (
      !ts.isVariableStatement(s) ||
      !(s.declarationList.flags & ts.NodeFlags.Const) ||
      (exported && !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    )
      continue
    for (const d of s.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.name.text === name) return d.initializer
  }
}
function relativeFile(source: ts.SourceFile, path: string) {
  if (!/^\.\.?\//.test(path)) return
  const file = resolve(dirname(source.fileName), path.replace(/\.ts$/, '') + '.ts')
  if (existsSync(file)) return file
}

/** Only inspect a named export of a local TypeScript module. Never import or execute it. */
function adapter(node: ts.Expression) {
  if (!ts.isIdentifier(node)) return
  const owner = node.getSourceFile()
  const ref = imported(owner, node.text)
  const file = ref && relativeFile(owner, ref.module)
  if (!file || !ref) return
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const value = constant(source, ref.name, true)
  if (value) return { source, value, name: ref.name, file }
}

/** Match a small syntax tree including all operators and statements. $names bind
 * identifiers and '$names' bind string literals. Repeated captures must agree.
 * Ignore types, formatting, comments and optional statement punctuation. */
function shape(actual: ts.Node, pattern: string, names = new Map<string, string>()) {
  const file = ts.createSourceFile(
    'shape.ts',
    'const example = ' + pattern,
    ts.ScriptTarget.Latest,
    true,
  )
  const expression = constant(file, 'example')!
  const sample = ts.isBlock(actual) && ts.isArrowFunction(expression) ? expression.body : expression
  function parts(n: ts.Node) {
    return n
      .getChildren()
      .filter(
        (c) =>
          !(
            ts.isArrowFunction(n) &&
            (c.kind === ts.SyntaxKind.OpenParenToken || c.kind === ts.SyntaxKind.CloseParenToken)
          ) &&
          !ts.isTypeNode(c) &&
          c.kind !== ts.SyntaxKind.SemicolonToken &&
          c.kind !== ts.SyntaxKind.CommaToken &&
          !(
            c.kind === ts.SyntaxKind.ColonToken &&
            (ts.isParameter(n) || ts.isMethodDeclaration(n) || ts.isVariableDeclaration(n))
          ),
      )
  }
  function match(a: ts.Node, b: ts.Node): boolean {
    if (ts.isIdentifier(b) && b.text === '$limit' && ts.isNumericLiteral(a)) {
      names.set(b.text, a.text)
      return true
    }
    if (a.kind !== b.kind) return false
    if (
      (ts.isIdentifier(a) && ts.isIdentifier(b)) ||
      (ts.isStringLiteral(a) && ts.isStringLiteral(b))
    ) {
      if (!b.text.startsWith('$')) return a.text === b.text
      if (names.has(b.text)) return names.get(b.text) === a.text
      names.set(b.text, a.text)
      return true
    }
    const left = parts(a),
      right = parts(b)
    if (!left.length) return !right.length && a.getText() === b.getText()
    return left.length === right.length && right.every((child, i) => match(left[i]!, child))
  }
  return match(actual, sample) ? names : undefined
}

export function restoreOptions(node: ts.Expression) {
  const a = adapter(node)
  if (!a || !ts.isObjectLiteralExpression(a.value)) return
  let maxAge = 30 * 60 * 1000
  let age = false,
    save = false,
    load = false
  const names = new Map<string, string>()
  for (const p of a.value.properties) {
    if (!p.name || !ts.isIdentifier(p.name)) return
    if (p.name.text === 'maxAge' && !age && ts.isPropertyAssignment(p)) {
      age = true
      maxAge = size(p.initializer)
      if (!Number.isSafeInteger(maxAge) || maxAge <= 0) return
    } else if (ts.isMethodDeclaration(p) && !p.modifiers && !p.asteriskToken && p.body) {
      if (p.name.text === 'save' && !save && p.parameters.length === 1) {
        const arg = p.parameters[0]!
        if (!ts.isIdentifier(arg.name) || arg.initializer || arg.dotDotDotToken) return
        names.set('$value', arg.name.text)

        // The method body must only write JSON or remove the same key.
        if (
          !shape(
            p.body,
            `()=>{if ($value) $settings.setString($key,JSON.stringify($value))
                             else $settings.remove($key)}`,
            names,
          )
        )
          return
        save = true
      } else if (p.name.text === 'load' && !load && !p.parameters.length) {
        if (
          !shape(
            p.body,
            `()=>{try {
         const $state = JSON.parse($settings.getString($key,'null'))
         if ($state?.version !== 2 || !Number.isFinite($state.savedAt) || !$state.stacks ||
            typeof $state.stacks !== 'object' || !Object.values($state.stacks).every(
             $paths=>Array.isArray($paths)&&$paths.every($path=>typeof $path==='string')
            )) return null
         return $state
       }catch{return null}}`,
            names,
          )
        )
          return
        load = true
      } else return
    } else return
  }
  const settings = imported(a.source, names.get('$settings') ?? '')
  const key = constant(a.source, names.get('$key') ?? '')
  if (
    save &&
    load &&
    settings?.module === '@nativescript/core' &&
    settings.name === 'ApplicationSettings' &&
    key &&
    ts.isStringLiteralLike(key) &&
    key.text
  )
    return { key: key.text, maxAge }
}

/** A read-only lookup in a statically compiled catalog. No arbitrary loader,
 * authorization callback or effect can be replaced with a synchronous read. */
export function catalogLoader(node: ts.Expression) {
  const a = adapter(node)
  if (
    !a ||
    !ts.isCallExpression(a.value) ||
    !ts.isIdentifier(a.value.expression) ||
    a.value.typeArguments
  )
    return
  const factory = imported(a.source, a.value.expression.text)
  if (factory?.module !== 'vue-router-ns' || factory.name !== 'defineRouteLoader') return
  const [lookup, options] = a.value.arguments
  if (!lookup || a.value.arguments.length > 2) return
  const names = shape(
    lookup,
    `async ({to})=>{
   const {$items}=await import('$module')
   return $items.find(($item)=>$item.$field===String(to.params.$param))??null
 }`,
  )
  if (!names) return
  const data = relativeFile(a.source, names.get('$module')!)
  if (!data) return
  if (options) {
    if (
      !shape(
        options,
        `{preload:{scope:()=>$scope,authorize:({to})=>to.path.startsWith('$prefix')}}`,
        names,
      )
    )
      return
    const scope = constant(a.source, names.get('$scope')!)
    if (
      !scope ||
      !ts.isObjectLiteralExpression(scope) ||
      scope.properties.length ||
      !names.get('$prefix')?.startsWith('/')
    )
      return
  }
  return {
    file: a.file,
    name: a.name,
    data,
    items: names.get('$items')!,
    field: names.get('$field')!,
    param: names.get('$param')!,
    prefix: names.get('$prefix'),
  }
}

/** A small text draft. Check the restore guard and the assignment target together. */
export function pageDraft(
  call: ts.CallExpression,
  stores: import('@rafaelaugusto/mavis-compiler-typescript').Stores,
) {
  const [key, options] = call.arguments
  if (
    call.arguments.length !== 2 ||
    !key ||
    !ts.isStringLiteralLike(key) ||
    !key.text ||
    !options ||
    !ts.isObjectLiteralExpression(options)
  )
    return
  const names = new Map<string, string>()
  const [save, restore] = options.properties
  if (
    !save ||
    !restore ||
    options.properties.length !== 2 ||
    !ts.isPropertyAssignment(save) ||
    !ts.isIdentifier(save.name) ||
    save.name.text !== 'save' ||
    !shape(save.initializer, '()=>({$field:$ref.value})', names)
  )
    return
  if (!restore.name || !ts.isIdentifier(restore.name) || restore.name.text !== 'restore') return
  const fn = ts.isMethodDeclaration(restore)
    ? restore
    : ts.isPropertyAssignment(restore) && ts.isArrowFunction(restore.initializer)
      ? restore.initializer
      : undefined
  if (
    !fn ||
    fn.modifiers ||
    fn.asteriskToken ||
    fn.parameters.length !== 1 ||
    !fn.body ||
    !ts.isBlock(fn.body)
  )
    return
  const arg = fn.parameters[0]!
  if (!ts.isIdentifier(arg.name) || arg.initializer || arg.dotDotDotToken) return
  names.set('$saved', arg.name.text)
  const test = "()=>{if(typeof $saved.$field==='string')$ref.value=$saved.$field"
  let limit = 8192
  let choices: string[] | undefined
  if (
    shape(
      fn.body,
      '()=>{if($items.some(($item)=>$item.$id===$saved.$field))$ref.value=$saved.$field}',
      names,
    )
  ) {
    const first = fn.body.statements[0]
    if (
      !first ||
      !ts.isIfStatement(first) ||
      !ts.isCallExpression(first.expression) ||
      !ts.isPropertyAccessExpression(first.expression.expression)
    )
      return
    const items = first.expression.expression.expression
    if (!ts.isIdentifier(items)) return
    choices = stores.catalogChoices(items, names.get('$id')!)
    if (!choices) return
  } else if (!shape(fn.body, test + '}', names)) {
    if (!shape(fn.body, test + '.slice(0,$limit)}', names)) return
    limit = Number(names.get('$limit'))
    if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 8192) return
  }
  return { ref: names.get('$ref')!, key: key.text, field: names.get('$field')!, limit, choices }
}

/** Recognize the measured-offset composable, including its delay until content
 * is tall enough. Bind the handlers as a group in the template. */
export function pageScroll(call: ts.CallExpression, checker: ts.TypeChecker) {
  if (call.arguments.length || !ts.isIdentifier(call.expression)) return
  const symbol = checker.getSymbolAtLocation(call.expression)
  if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return
  const fn = checker.getAliasedSymbol(symbol).valueDeclaration
  if (
    !fn ||
    !ts.isFunctionDeclaration(fn) ||
    !fn.body ||
    fn.parameters.length ||
    fn.asteriskToken ||
    fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
    fn.getSourceFile().fileName.includes('/node_modules/')
  )
    return
  const names = shape(
    fn.body,
    `() => {
    let $offset=0
    let $pending:number|undefined
    let $view:ScrollView|undefined
    function $layout({object}) {
      $view=object as ScrollView
      if ($pending===undefined||$view.scrollableHeight<$pending) return
      const $target=$pending
      $pending=undefined
      $view.scrollToVerticalOffset($target,false)
      $offset=$target
    }
    function $scroll({object}) {
      if ($pending===undefined) $offset=(object as ScrollView).verticalOffset
    }
    $register('$key',{
      save:()=>({offset:$pending??$offset}),
      restore($value){
        if(!Number.isFinite($value.offset)||$value.offset<0) return
        $pending=$value.offset
        if($view) $layout({object:$view,eventName:'restore'})
      }
    })
    return {$layout,$scroll}
  }`,
  )
  if (!names?.get('$key')) {
    for (const statement of fn.body.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression))
        continue
      const use = statement.expression.expression
      if (!ts.isIdentifier(use)) continue
      const registration = imported(fn.getSourceFile(), use.text)
      if (registration?.module === 'vue-router-ns' && registration.name === 'usePageState')
        return { unsupported: call.expression.text }
    }
    return
  }
  const register = imported(fn.getSourceFile(), names.get('$register')!)
  if (register?.module !== 'vue-router-ns' || register.name !== 'usePageState') return
  return { key: names.get('$key')!, layout: names.get('$layout')!, scroll: names.get('$scroll')! }
}
