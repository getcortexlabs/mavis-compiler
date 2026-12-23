import * as ir from '@getcortexlabs/mavis-compiler-ir'

/** The bound props that running something may read before it assigns them, and may assign. */
interface Summary {
  reads: ReadonlySet<string>
  writes: ReadonlySet<string>
}

/** What is done with a bound prop that is read, assigned before in the same run or not. */
type Reading = (name: string, isAssigned: boolean, span: ir.Span) => void

/**
 * Assigning a bound prop hands the value to the place that whoever shows the component gave it.
 * Vue gives the component the new value once that one is drawn again, a SwiftUI binding at once,
 * so reading a bound prop after it was assigned in one run of statements is refused, through the
 * functions and computed values that read it.
 */
export function staleReads(component: ir.Component): ir.Diagnostic[] {
  const bound = new Set(component.props.filter((prop) => prop.bound).map(({ name }) => name))
  if (bound.size === 0) return []
  const summaries = new Map<string, Summary>()
  const derived = new Map<string, ReadonlySet<string>>()

  const summary = (name: string): Summary => {
    const known = summaries.get(name)
    if (known) return known
    summaries.set(name, { reads: bound, writes: bound })
    const declared = component.functions.find((candidate) => candidate.name === name)
    const reads = new Set<string>()
    const writes = new Set<string>()
    if (declared) {
      run(declared.body, new Set(), writes, (read, isAssigned) => {
        if (!isAssigned) reads.add(read)
      })
    }
    const found = { reads, writes }
    summaries.set(name, found)
    return found
  }

  const computedReads = (name: string): ReadonlySet<string> => {
    const known = derived.get(name)
    if (known) return known
    derived.set(name, new Set())
    const declared = component.computed.find((candidate) => candidate.name === name)
    const reads = new Set<string>()
    if (declared) {
      evaluate(declared.value, new Set(), new Set(), declared.span, (read) => reads.add(read))
    }
    derived.set(name, reads)
    return reads
  }

  /** Reads an expression in the order that JavaScript works it out, noting what it assigns. */
  const evaluate = (
    node: ir.Expression,
    assigned: Set<string>,
    writes: Set<string>,
    span: ir.Span,
    reading: Reading,
  ): void => {
    for (const operand of ir.operands(node)) evaluate(operand, assigned, writes, span, reading)
    if (node.kind === 'prop' && bound.has(node.name)) {
      reading(node.name, assigned.has(node.name), span)
    }
    if (node.kind === 'computed') {
      for (const read of computedReads(node.name)) reading(read, assigned.has(read), span)
    }
    if (node.kind === 'invoke') call(node.function, assigned, writes, span, reading)
  }

  const call = (
    name: string,
    assigned: Set<string>,
    writes: Set<string>,
    span: ir.Span,
    reading: Reading,
  ) => {
    const called = summary(name)
    for (const read of called.reads) reading(read, assigned.has(read), span)
    for (const write of called.writes) {
      assigned.add(write)
      writes.add(write)
    }
  }

  /** What is assigned once a run is over, or nothing when every way through it returns. */
  const run = (
    body: ir.Statement[],
    before: ReadonlySet<string>,
    writes: Set<string>,
    reading: Reading,
  ): Set<string> | undefined => {
    const assigned = new Set(before)
    for (const node of body) {
      const reads = (value: ir.Expression) => evaluate(value, assigned, writes, node.span, reading)
      switch (node.kind) {
        case 'let':
          reads(node.value)
          break
        case 'assign':
          if (node.target.kind === 'member') reads(node.target.of)
          if (node.operator !== '=') reads(node.target)
          reads(node.value)
          if (node.target.kind === 'prop' && bound.has(node.target.name)) {
            assigned.add(node.target.name)
            writes.add(node.target.name)
          }
          break
        case 'append':
          reads(node.target)
          reads(node.value)
          break
        case 'remove':
          reads(node.target)
          reads(node.start)
          reads(node.count)
          break
        case 'put':
          reads(node.target)
          reads(node.key)
          reads(node.value)
          break
        case 'delete':
          reads(node.target)
          reads(node.key)
          break
        case 'together':
          for (const name of run(node.tasks, assigned, writes, reading) ?? []) assigned.add(name)
          break
        case 'call':
          node.arguments.forEach(reads)
          call(node.function, assigned, writes, node.span, reading)
          break
        case 'emit':
          node.arguments.forEach(reads)
          break
        case 'http':
          reads(node.url)
          if (node.query) reads(node.query)
          if (node.body) reads(node.body)
          if (node.headers) reads(node.headers)
          for (const handler of node.handlers) run(handler.body, new Set(), writes, reading)
          break
        case 'if': {
          reads(node.condition)
          const then = run(node.then, assigned, writes, reading)
          const otherwise = run(node.else, assigned, writes, reading)
          if (!then && !otherwise) return undefined
          for (const name of [...(then ?? []), ...(otherwise ?? [])]) assigned.add(name)
          break
        }
        case 'try': {
          const tried = run(node.body, assigned, writes, reading)
          const recovered = node.recover && run(node.recover.body, assigned, writes, reading)
          for (const name of [...(tried ?? []), ...(recovered ?? [])]) assigned.add(name)
          if (node.always && !run(node.always, assigned, writes, reading)) return undefined
          break
        }
        case 'throw':
          reads(node.message)
          return undefined
        case 'log':
          reads(node.message)
          break
        case 'startTimer':
          reads(node.delay)
          run(node.body, new Set(), writes, reading)
          break
        case 'stopTimer':
          reads(node.id)
          break
        case 'sleep':
          reads(node.delay)
          break
        case 'motion':
          run(node.body, new Set(), writes, reading)
          if (node.ended) run(node.ended.body, new Set(), writes, reading)
          break
        case 'animate':
          reads(node.to)
          if (node.curve.kind === 'tween') reads(node.curve.duration)
          break
        case 'atOnce':
          for (const body of node.bodies) run(body, new Set(), writes, reading)
          break
        case 'still':
          break
        case 'send':
          reads(node.url)
          if (node.query) reads(node.query)
          if (node.body) reads(node.body)
          if (node.headers) reads(node.headers)
          if (node.files) reads(node.files)
          break
        case 'while':
          for (let pass = 0; pass < 2; pass++) {
            reads(node.condition)
            for (const name of run(node.body, assigned, writes, reading) ?? []) assigned.add(name)
          }
          break
        case 'loop':
          reads(node.variable.value)
          for (let pass = 0; pass < 2; pass++) {
            reads(node.condition)
            const after = run(node.body, assigned, writes, reading) ?? assigned
            for (const name of run([node.step], after, writes, reading) ?? after) assigned.add(name)
          }
          break
        case 'return':
          if (node.value) reads(node.value)
          return undefined
      }
    }
    return assigned
  }

  const found = new Map<string, ir.Diagnostic>()
  for (const body of ir.bodies(component)) {
    run(body, new Set(), new Set(), (name, isAssigned, span) => {
      if (!isAssigned) return
      found.set(`${span.start.line}:${span.start.column} ${name}`, {
        code: 'unsupported-model',
        message: `${name} is read here after it was assigned, when it still has the value it had before: keep the new value in a variable`,
        span,
      })
    })
  }
  return [...found.values()]
}
