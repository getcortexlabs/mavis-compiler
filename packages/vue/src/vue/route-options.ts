import type { RouteGuard } from '@rafaelaugusto/mavis-compiler-frontend'
import type { RouteModal } from '@rafaelaugusto/mavis-compiler-ir'
import ts from 'typescript'

/** Read only literal settings. Neither the compiler nor the generated app runs router.ts. */
function fields(node: ts.Expression | undefined, keys: string[]) {
  if (!node || !ts.isObjectLiteralExpression(node)) return
  const result = new Map<string, ts.Expression>()
  for (const prop of node.properties) {
    if (
      !ts.isPropertyAssignment(prop) ||
      !ts.isIdentifier(prop.name) ||
      !keys.includes(prop.name.text) ||
      result.has(prop.name.text)
    )
      return
    result.set(prop.name.text, prop.initializer)
  }
  return result
}

export function modalOptions(node: ts.Expression): RouteModal | undefined {
  if (node.kind === ts.SyntaxKind.TrueKeyword) return {}
  const options = fields(node, ['ios', 'android'])
  if (!options) return
  const result: RouteModal = {}
  if (options.has('ios')) {
    const ios = fields(options.get('ios'), ['detents', 'grabber'])
    if (!ios) return
    const detents = ios.get('detents')
    if (detents) {
      if (
        !ts.isArrayLiteralExpression(detents) ||
        !(detents.elements.length === 1 || detents.elements.length === 2) ||
        !detents.elements.every(
          (el, i) =>
            ts.isStringLiteralLike(el) &&
            el.text === (i === detents.elements.length - 1 ? 'large' : 'medium'),
        )
      )
        return
      result.large = true
      if (detents.elements.length === 2) result.medium = true
    }
    const grabber = ios.get('grabber')
    if (grabber) {
      if (grabber.kind !== ts.SyntaxKind.TrueKeyword && grabber.kind !== ts.SyntaxKind.FalseKeyword)
        return
      result.grabber = grabber.kind === ts.SyntaxKind.TrueKeyword
    }
  }
  if (options.has('android')) {
    const android = fields(options.get('android'), ['sheet'])
    const sheet = fields(android?.get('sheet'), ['state', 'skipCollapsed'])
    const state = sheet?.get('state')
    if (
      !state ||
      !ts.isStringLiteralLike(state) ||
      state.text !== 'expanded' ||
      sheet?.get('skipCollapsed')?.kind !== ts.SyntaxKind.TrueKeyword
    )
      return
    result.sheet = true
  }
  return result
}

/** A single unconditional registration, with one declarative redirect. Refuse extra
 * statements and branches instead of compiling a weaker policy than the one written. */
export function readGuard(
  call: ts.CallExpression,
  factory: ts.ObjectLiteralExpression,
): RouteGuard | undefined {
  const router = factory.parent.parent
  if (
    !ts.isVariableDeclaration(router) ||
    !ts.isIdentifier(router.name) ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.name.text !== 'beforeEach' ||
    !ts.isIdentifier(call.expression.expression) ||
    call.expression.expression.text !== router.name.text ||
    !ts.isExpressionStatement(call.parent) ||
    !ts.isSourceFile(call.parent.parent) ||
    call.arguments.length !== 1 ||
    call.getStart() < factory.getEnd()
  )
    return
  const fn = call.arguments[0]!
  if (
    !ts.isArrowFunction(fn) ||
    fn.modifiers?.length ||
    fn.parameters.length !== 1 ||
    !ts.isBlock(fn.body) ||
    fn.body.statements.length !== 1
  )
    return
  const arg = fn.parameters[0]!
  if (!ts.isIdentifier(arg.name) || arg.initializer || arg.dotDotDotToken) return
  const to = arg.name.text
  const test = fn.body.statements[0]!
  if (!ts.isIfStatement(test) || test.elseStatement) return
  const condition = test.expression
  if (
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
  )
    return
  const { left, right } = condition
  if (
    !ts.isPropertyAccessExpression(left) ||
    !ts.isPropertyAccessExpression(left.expression) ||
    left.expression.name.text !== 'meta' ||
    !ts.isIdentifier(left.expression.expression) ||
    left.expression.expression.text !== to ||
    !ts.isPrefixUnaryExpression(right) ||
    right.operator !== ts.SyntaxKind.ExclamationToken ||
    !ts.isPropertyAccessExpression(right.operand) ||
    right.operand.name.text !== 'value' ||
    !ts.isIdentifier(right.operand.expression) ||
    right.operand.expression.text === to
  )
    return
  const branch = test.thenStatement
  const returned =
    ts.isBlock(branch) && branch.statements.length === 1 ? branch.statements[0]! : branch
  if (!ts.isReturnStatement(returned) || !returned.expression) return
  const result = returned.expression
  const obj = fields(result, ['path', 'query'])
  const path = obj?.get('path') ?? result
  if (!ts.isStringLiteralLike(path) || !path.text.startsWith('/') || /[?#:]/.test(path.text)) return
  const guard: RouteGuard = {
    file: call.getSourceFile().fileName,
    ref: right.operand.expression.text,
    meta: left.name.text,
    redirect: path.text,
  }
  if (obj?.has('query')) {
    const query = obj.get('query')!
    if (!ts.isObjectLiteralExpression(query) || query.properties.length !== 1) return
    const field = query.properties[0]!
    if (
      !ts.isPropertyAssignment(field) ||
      !ts.isIdentifier(field.name) ||
      !/^\w+$/.test(field.name.text) ||
      !ts.isPropertyAccessExpression(field.initializer) ||
      field.initializer.name.text !== 'fullPath' ||
      !ts.isIdentifier(field.initializer.expression) ||
      field.initializer.expression.text !== to
    )
      return
    guard.query = field.name.text
  }
  return guard
}

/** Literal limits can include a product, e.g. 512 * 1024. */
export function size(node: ts.Expression): number {
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (ts.isParenthesizedExpression(node)) return size(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken)
    return size(node.left) * size(node.right)
  return NaN
}

export function diagnosticsOptions(node: ts.Expression) {
  const options =
    node.kind === ts.SyntaxKind.TrueKeyword
      ? new Map<string, ts.Expression>()
      : fields(node, ['maxEvents', 'recording'])
  if (!options) return
  const limit = (
    values: Map<string, ts.Expression>,
    key: string,
    fallback: number,
    min: number,
    max: number,
  ) => {
    const expression = values.get(key)
    const value = expression ? size(expression) : fallback
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined
  }
  const maxEvents = limit(options, 'maxEvents', 500, 1, 10000)
  if (!maxEvents) return
  const recording = options.get('recording')
  if (!recording || recording.kind === ts.SyntaxKind.FalseKeyword)
    return { maxEvents, maxRecords: 0, maxBytes: 0 }
  const limits =
    recording.kind === ts.SyntaxKind.TrueKeyword
      ? new Map<string, ts.Expression>()
      : fields(recording, ['maxRecords', 'maxBytes'])
  if (!limits) return
  const maxRecords = limit(limits, 'maxRecords', 500, 1, 10000)
  const maxBytes = limit(limits, 'maxBytes', 1024 * 1024, 1024, 8 * 1024 * 1024)
  if (maxRecords && maxBytes) return { maxEvents, maxRecords, maxBytes }
}

/** The native binary already contains every screen. Preparation only runs on an
 * explicit preload call. Keep independently validated budgets for code and data. */
export function preloadOptions(node: ts.Expression) {
  const options = fields(node, ['concurrency', 'maxEntries', 'ttl'])
  if (!options) return
  const read = (name: string, fallback: number) =>
    options.has(name) ? size(options.get(name)!) : fallback
  const limits = {
    concurrency: read('concurrency', 2),
    maxEntries: read('maxEntries', 16),
    ttl: read('ttl', 30000),
  }
  if (Object.values(limits).every((v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647))
    return limits
}

/** A single custom URL scheme with optional dispatch by first path segment. */
export function linkOptions(
  node: ts.Expression,
): import('@rafaelaugusto/mavis-compiler-ir').RouteLinks | undefined {
  const options = fields(node, ['schemes', 'frame'])
  const schemes = options?.get('schemes')
  if (!schemes || !ts.isArrayLiteralExpression(schemes) || schemes.elements.length !== 1) return
  const literal = schemes.elements[0]!
  if (!ts.isStringLiteralLike(literal)) return
  const scheme = literal.text.toLowerCase()
  if (
    !/^[a-z][a-z0-9+.\-]*$/.test(scheme) ||
    ['http', 'https', 'file', 'data', 'javascript', 'content', 'intent'].includes(scheme)
  )
    return
  const fn = options?.get('frame')
  if (!fn) return { scheme, frames: [] }
  if (!ts.isArrowFunction(fn) || fn.modifiers?.length || fn.parameters.length !== 1) return
  const param = fn.parameters[0]!
  if (!ts.isIdentifier(param.name) || param.initializer || param.dotDotDotToken) return
  if (ts.isStringLiteralLike(fn.body) && fn.body.text)
    return { scheme, frames: [], fallback: fn.body.text }
  if (!ts.isBlock(fn.body) || fn.body.statements.length !== 2) return
  const [first, last] = fn.body.statements
  if (
    !first ||
    !ts.isVariableStatement(first) ||
    !(first.declarationList.flags & ts.NodeFlags.Const) ||
    first.declarationList.declarations.length !== 1 ||
    !last ||
    !ts.isReturnStatement(last) ||
    !last.expression ||
    !ts.isConditionalExpression(last.expression)
  )
    return
  const { name, initializer: read } = first.declarationList.declarations[0]!
  if (
    !ts.isIdentifier(name) ||
    !read ||
    !ts.isElementAccessExpression(read) ||
    !ts.isNumericLiteral(read.argumentExpression) ||
    read.argumentExpression.text !== '1'
  )
    return
  const split = read.expression
  if (
    !ts.isCallExpression(split) ||
    split.arguments.length !== 1 ||
    !ts.isStringLiteralLike(split.arguments[0]!) ||
    split.arguments[0]!.text !== '/' ||
    !ts.isPropertyAccessExpression(split.expression) ||
    split.expression.name.text !== 'split'
  )
    return
  const path = split.expression.expression
  if (
    !ts.isPropertyAccessExpression(path) ||
    path.name.text !== 'path' ||
    !ts.isIdentifier(path.expression) ||
    path.expression.text !== param.name.text
  )
    return
  const { condition, whenTrue, whenFalse } = last.expression
  if (
    !ts.isIdentifier(whenTrue) ||
    whenTrue.text !== name.text ||
    !ts.isStringLiteralLike(whenFalse) ||
    !whenFalse.text ||
    !ts.isCallExpression(condition) ||
    condition.arguments.length !== 1 ||
    !ts.isIdentifier(condition.arguments[0]!) ||
    condition.arguments[0]!.text !== name.text ||
    !ts.isPropertyAccessExpression(condition.expression) ||
    condition.expression.name.text !== 'includes' ||
    !ts.isArrayLiteralExpression(condition.expression.expression)
  )
    return
  const frames: string[] = []
  for (const frame of condition.expression.expression.elements) {
    if (!ts.isStringLiteralLike(frame) || !frame.text || frames.includes(frame.text)) return
    frames.push(frame.text)
  }
  return { scheme, frames, fallback: whenFalse.text }
}
