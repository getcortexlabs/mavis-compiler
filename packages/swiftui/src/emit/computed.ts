import * as ir from '@getcortexlabs/mavis-compiler-ir'

/**
 * What a computed value is computed from: the state, props and other computed values that it
 * reads, through the functions it calls, and whether it also reads fields of objects, which are
 * observed rather than compared.
 */
export interface Sources {
  roots: ir.Expression[]
  observing: boolean
}

export function computedSources(value: ir.Expression, component: ir.Component): Sources {
  const roots = new Map<string, ir.Expression>()
  const entered = new Set<string>()
  let observing = false
  const enter = (name: string) => {
    if (entered.has(name)) return
    entered.add(name)
    const declared = component.functions.find((candidate) => candidate.name === name)
    if (declared) ir.visitStatements(declared.body, visitor)
  }
  const visitor: ir.Visitor = {
    expression(node) {
      if (node.kind === 'state' || node.kind === 'prop' || node.kind === 'computed')
        roots.set(`${node.kind} ${'store' in node ? (node.store ?? '') : ''} ${node.name}`, node)
      if (node.kind === 'member' && ir.present(node.of.type).kind === 'object') observing = true
      if (node.kind === 'invoke') enter(node.function)
    },
    statement(node) {
      if (node.kind === 'call') enter(node.function)
    },
  }
  ir.visitExpression(value, component.span, visitor)
  return { roots: [...roots.values()], observing }
}

/** What takes about as long to work out again as to tell whether what it reads changed. */
const CHEAP = new Set<ir.Expression['kind']>([
  'literal',
  'state',
  'computed',
  'prop',
  'local',
  'clockPart',
  'subscript',
  'arithmetic',
  'negation',
  'comparison',
  'logical',
  'not',
  'conditional',
  'member',
  'length',
  'convert',
  'isNaN',
  'round',
  'abs',
  'interpolation',
  'rewrite',
  'match',
  'parse',
  'fixed',
])

/**
 * Whether a computed value is worth keeping: one that goes through the elements of an array, or
 * calls a function, which may, and that reads something that can change.
 */
export function isCached(computed: ir.Computed, component: ir.Component): boolean {
  if (computed.dependencies) return false
  let works = false
  ir.visitExpression(computed.value, component.span, {
    expression(node) {
      if (!CHEAP.has(node.kind)) works = true
    },
  })
  if (!works) return false
  const { roots, observing } = computedSources(computed.value, component)
  return roots.length > 0 || observing
}
