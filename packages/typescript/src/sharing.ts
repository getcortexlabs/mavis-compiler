import * as ir from '@getcortexlabs/mavis-compiler-ir'

const MESSAGE =
  'An array that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in [...array]'

const DATE =
  'A date that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in new Date(date)'

const RECORD =
  'A record that is already held somewhere else would be shared by both, which is not supported yet: write a new one, as in { ...record }'

const ITERATED =
  'This loop could change the array it goes over, and JavaScript would go over the elements as they change: go over a copy, as in for (const item of [...items])'

type Storing = ir.Let | ir.Assignment | ir.Append | ir.Put

/**
 * In JavaScript two holders of one array see each other's changes, and an array of the IR is a
 * value that each holder has for itself. The two only differ once an array is changed in place.
 * An array goes from one component to another as a prop or with an event, so once any of them
 * changes an array in place, none can store an array that something else already holds.
 */
export function sharedArrays(components: ir.Component[]): ir.Diagnostic[] {
  let changesInPlace = false
  for (const component of components) {
    ir.visit(component, {
      statement(node) {
        changesInPlace ||= changes(node) !== undefined
      },
    })
  }
  if (!changesInPlace) return []
  return components.flatMap((component) => {
    const isNew = fresh(component)
    return [...stored(component, isNew), ...iterated(component, isNew)]
  })
}

/** The array that a statement changes in place, when it changes one. */
function changes(node: ir.Statement): ir.Place | undefined {
  const inPlace =
    node.kind === 'append' ||
    node.kind === 'remove' ||
    node.kind === 'sort' ||
    node.kind === 'put' ||
    node.kind === 'delete' ||
    (node.kind === 'assign' && node.inPlace)
  return inPlace ? node.target : undefined
}

/** Whether an array was made where it is written, so that nothing else holds it. */
function fresh(component: ir.Component): (node: ir.Expression) => boolean {
  const made = new Map<string, boolean>()

  /** Whether an array was made where it is written, so that nothing else holds it. */
  const isNew = (node: ir.Expression): boolean => {
    switch (node.kind) {
      case 'array':
      case 'concat':
      case 'sequence':
      case 'slice':
      case 'sorted':
      case 'split':
      case 'record':
      case 'recordPart':
      case 'makeDate':
      case 'fetch':
        return true
      case 'traverse':
        return node.method === 'filter' || node.method === 'map'
      case 'conditional':
        return isNew(node.then) && isNew(node.else)
      case 'invoke':
        return makes(node.function)
      default:
        return false
    }
  }

  /** Whether a function gives back an array that it made, or that a variable of its own did. */
  const makes = (name: string): boolean => {
    const known = made.get(name)
    if (known !== undefined) return known
    made.set(name, false)
    const body = component.functions.find((declared) => declared.name === name)?.body ?? []
    const own = owned(body, isNew)
    const returned: ir.Expression[] = []
    ir.visitStatements(body, {
      statement(node) {
        if (node.kind === 'return' && node.value) returned.push(node.value)
      },
    })
    const answer = returned.every(
      (value) => isNew(value) || (value.kind === 'local' && own.has(value.name)),
    )
    made.set(name, answer)
    return answer
  }

  return isNew
}

/** Where a component stores an array that was not made there. */
function stored(component: ir.Component, isNew: (node: ir.Expression) => boolean): ir.Diagnostic[] {
  const handed = new Set(ir.bodies(component).flatMap((body) => handedOn(body, isNew)))
  const shared = new Map<ir.Span, string>()
  const store = (value: ir.Expression, span: ir.Span) => {
    if (isNew(value)) return
    if (value.type.kind === 'array') shared.set(span, MESSAGE)
    if (value.type.kind === 'map') shared.set(span, RECORD)
    if (value.type.kind === 'date') shared.set(span, DATE)
  }
  ir.visit(component, {
    statement(node) {
      if (stores(node) && !handed.has(node)) store(node.value, node.span)
    },
    expression(node, span) {
      if (node.kind === 'array') node.elements.forEach((element) => store(element, span))
      if (node.kind === 'object') node.fields.forEach((field) => store(field.value, span))
      if (node.kind === 'record')
        node.entries.forEach((entry) => 'value' in entry && store(entry.value, span))
      if (node.kind === 'traverse' && node.method === 'map') store(node.body, span)
    },
  })
  return [...shared].map(([span, message]) => ({ code: 'unsupported-sharing', message, span }))
}

/**
 * What a change in place may reach: a variable of the body, a state, a field of every object of
 * a model, or, for an event or a model given by a parent, whatever the component that shows
 * this one holds.
 */
type Reach = `local ${string}` | `state ${string}` | `field ${string}` | 'event'

function reach(place: ir.Place): Reach {
  if (place.kind === 'local') return `local ${place.name}`
  if (place.kind === 'state') return `state ${place.name}`
  if (place.kind === 'prop') return 'event'
  return `field ${place.of.type.kind === 'object' ? place.of.type.name : ''}.${place.name}`
}

/** What each function may change in place, itself or through the functions it calls. */
function reachedByFunctions(component: ir.Component): Map<string, Set<Reach>> {
  const reached = new Map<string, Set<Reach>>()
  const calls = new Map<string, Set<string>>()
  for (const { name, body } of component.functions) {
    const own = new Set<Reach>()
    const called = new Set<string>()
    ir.visitStatements(body, {
      statement(node) {
        const target = changes(node)
        if (target && target.kind !== 'local') own.add(reach(target))
        if (node.kind === 'emit') own.add('event')
        if (node.kind === 'call') called.add(node.function)
      },
      expression(node) {
        if (node.kind === 'invoke') called.add(node.function)
      },
    })
    reached.set(name, own)
    calls.set(name, called)
  }
  for (let grew = true; grew;) {
    grew = false
    for (const [name, called] of calls) {
      const own = reached.get(name)!
      for (const other of called) {
        for (const found of reached.get(other) ?? []) {
          if (own.has(found)) continue
          own.add(found)
          grew = true
        }
      }
    }
  }
  return reached
}

/**
 * A `for…of` of the IR goes over the elements its array has when it starts, and JavaScript reads
 * the array as it goes. The two differ once the body changes that array in place. Since no two
 * holders share an array, a variable of the body is only changed by name, a state by its own
 * name, and a field on any object of its model, or by whoever handles an event. An array that
 * the loop made, or that is held where nothing tells, may be changed by any of them.
 */
function iterated(
  component: ir.Component,
  isNew: (node: ir.Expression) => boolean,
): ir.Diagnostic[] {
  const byFunctions = reachedByFunctions(component)
  const found: ir.Diagnostic[] = []

  const mayChange = (of: ir.Expression, variables: ReadonlySet<string>) => {
    if (of.kind === 'local' && variables.has(of.name)) {
      return (found: Reach) => found === `local ${of.name}`
    }
    if (of.kind === 'state') return (found: Reach) => found === `state ${of.name}`
    if (of.kind === 'member') {
      const own = reach(of)
      return (found: Reach) => found === own || found === 'event'
    }
    return (found: Reach) => !found.startsWith('local ') || found === `local ${localName(of)}`
  }

  const check = (node: ir.Iteration, variables: ReadonlySet<string>) => {
    if (isNew(node.of)) return
    const reached = new Set<Reach>()
    ir.visitStatements(node.body, {
      statement(inner) {
        const target = changes(inner)
        if (target) reached.add(reach(target))
        if (inner.kind === 'emit') reached.add('event')
        if (inner.kind === 'call') byFunctions.get(inner.function)?.forEach((r) => reached.add(r))
      },
      expression(inner) {
        if (inner.kind === 'invoke') byFunctions.get(inner.function)?.forEach((r) => reached.add(r))
      },
    })
    const changing = mayChange(node.of, variables)
    if ([...reached].some(changing)) {
      found.push({ code: 'unsupported-loop', message: ITERATED, span: node.span })
    }
  }

  const walk = (body: ir.Statement[], outer: ReadonlySet<string>) => {
    let variables = outer
    for (const node of body) {
      switch (node.kind) {
        case 'let':
          variables = new Set([...variables, node.name])
          break
        case 'if':
          walk(node.then, variables)
          walk(node.else, variables)
          break
        case 'loop':
          walk([node.variable, ...node.body, node.step], variables)
          break
        case 'while':
          walk(node.body, variables)
          break
        case 'try':
          walk(node.body, variables)
          if (node.recover) walk(node.recover.body, without(variables, [node.recover.error]))
          if (node.always) walk(node.always, variables)
          break
        case 'http':
          for (const handler of node.handlers)
            walk(handler.body, without(variables, handler.parameters))
          break
        case 'iterate':
          check(node, variables)
          walk(node.body, without(variables, [node.item, node.index]))
          break
      }
    }
  }
  for (const body of ir.bodies(component)) walk(body, new Set())
  return found
}

function localName(node: ir.Expression): string | undefined {
  return node.kind === 'local' ? node.name : undefined
}

function without(names: ReadonlySet<string>, hidden: (string | undefined)[]): Set<string> {
  const kept = new Set(names)
  for (const name of hidden) if (name !== undefined) kept.delete(name)
  return kept
}

function stores(node: ir.Statement): node is Storing {
  return (
    node.kind === 'let' ||
    node.kind === 'append' ||
    node.kind === 'put' ||
    (node.kind === 'assign' && node.operator === '=' && !node.inPlace)
  )
}

/** The variables of a body that only ever hold what they were given new. */
function owned(body: ir.Statement[], isNew: (node: ir.Expression) => boolean): Set<string> {
  const given = new Map<string, boolean>()
  const give = (name: string, value: ir.Expression) =>
    given.set(name, (given.get(name) ?? true) && isNew(value))
  ir.visitStatements(body, {
    statement(node) {
      if (node.kind === 'let') give(node.name, node.value)
      if (node.kind === 'assign' && node.target.kind === 'local' && !node.inPlace)
        give(node.target.name, node.value)
    },
  })
  return new Set([...given].flatMap(([name, isOwn]) => (isOwn ? [name] : [])))
}

/**
 * The statements that store the array of a variable which made it and is not read again: the
 * array changes hands, and nothing is left to share it with.
 */
function handedOn(body: ir.Statement[], isNew: (node: ir.Expression) => boolean): Storing[] {
  const own = owned(body, isNew)
  const lastRead = new Map<string, ir.Statement>()
  const storing: Storing[] = []
  let current: ir.Statement | undefined
  ir.visitStatements(body, {
    statement(node) {
      current = node
      if (stores(node)) storing.push(node)
    },
    expression(node) {
      if (node.kind === 'local' && current) lastRead.set(node.name, current)
    },
  })
  return storing.filter(
    (node) =>
      node.value.kind === 'local' &&
      own.has(node.value.name) &&
      lastRead.get(node.value.name) === node,
  )
}
