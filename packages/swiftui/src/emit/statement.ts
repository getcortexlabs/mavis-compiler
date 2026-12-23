import { http } from './http.js'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, before, binding, refuse, type Site } from '../site.js'
import { escaped, handlerName, local, owned, typeName } from '../swift.js'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { branches } from './branch.js'
import { comparing, expression, fetched, invocation, nativeCall, primary } from './expression.js'

/** Stops at a `return`: Swift would read a statement on the next line as what is returned. */
export function statements(body: ir.Statement[], out: Writer, site: Site): void {
  let inside = site
  for (const node of body) {
    statement(node, out, at(inside, node.span))
    if (node.kind === 'return') return
    if (node.kind === 'let') inside = binding(inside, [node.name])
    if (node.kind === 'together') inside = binding(inside, results(node))
  }
}

function results(node: ir.Together): string[] {
  return node.tasks.flatMap((task) => (task.kind === 'let' ? [task.name] : []))
}

function statement(node: ir.Statement, out: Writer, site: Site): void {
  switch (node.kind) {
    case 'let': {
      const type = isUntyped(node.value) ? `: ${typeName(node.type)}` : ''
      const name = `${node.mutable ? 'var' : 'let'} ${local(node.name, site)}${type}`
      out.line(`${name} = ${expression(node.value, site)}`)
      break
    }
    case 'assign': {
      const value = expression(node.value, site)
      out.line(`${expression(node.target, site)} ${node.operator} ${value}`)
      break
    }
    case 'append':
      out.line(`${expression(node.target, site)}.append(${expression(node.value, site)})`)
      break
    case 'put':
      out.line(
        `${expression(node.target, site)}[${expression(node.key, site)}] = ${expression(node.value, site)}`,
      )
      break
    case 'delete':
      out.line(`${expression(node.target, site)}[${expression(node.key, site)}] = nil`)
      break
    case 'together':
      together(node, out, site)
      break
    case 'remove': {
      if (node.start.type.kind !== 'integer' || node.count.type.kind !== 'integer') {
        refuse(
          site,
          'unsupported-position',
          'A number that may have a fraction cannot say where elements are taken out, or how many',
        )
      }
      const from = expression(node.start, site)
      const count = expression(node.count, site)
      site.needs.add('splice')
      out.line(`${expression(node.target, site)}.remove(from: ${from}, count: ${count})`)
      break
    }
    case 'sort':
      site.needs.add('sort')
      out.line(`${expression(node.target, site)}.${comparing('mvSort', node.compare, site)}`)
      break
    case 'iterate': {
      const item = local(node.item, site)
      const names = node.index === undefined ? item : `(${local(node.index, site)}, ${item})`
      const condition = before(site, true)
      const elements =
        node.index === undefined
          ? expression(node.of, condition)
          : `${primary(node.of, condition)}.enumerated()`
      const inside = binding(site, [node.item, node.index])
      out.block(`for ${names} in ${elements} {`, () => statements(node.body, out, inside))
      break
    }
    case 'http':
      http(node, out, site)
      break
    case 'call': {
      if (node.native) {
        const native = site.natives?.get(node.function)
        const call = `${node.awaited ? 'await ' : ''}${nativeCall(node.function, node.arguments, site)}`
        out.line(native?.kind === 'function' && native.result ? `_ = ${call}` : call)
        break
      }
      const call = invocation(node.function, node.arguments, site)
      const used = (written: string) =>
        site.results.has(node.function) ? `_ = ${written}` : written
      if (node.awaited) out.line(used(`try await ${call}`))
      else if (node.throws) out.line(used(`try ${call}`))
      else if (site.awaitable?.has(node.function)) {
        site.needs.add('launch')
        out.line(`mvLaunch { ${used(`try await ${call}`)} }`)
      } else out.line(used(call))
      break
    }
    case 'try':
      attempt(node, out, site)
      break
    case 'log':
      out.line(
        `MvLog.${node.level}("${escaped(node.category)}", ${expression(node.message, site)})`,
      )
      break
    case 'startTimer': {
      const delay = milliseconds(node.delay, site)
      const bag = site.component ? ', in: __mvTimers' : ''
      const start = `MvTimers.start(after: ${delay}, repeats: ${node.repeats}${bag}) {`
      const id = node.id
      if (!id) out.line(`_ = ${start}`)
      else {
        const fraction = ir.present(id.type).kind === 'double'
        out.line(`${expression(id, site)} = ${fraction ? 'Double(' : ''}${start}`)
      }
      out.indent(() => statements(node.body, out, site))
      out.line(id && ir.present(id.type).kind === 'double' ? '})' : '}')
      break
    }
    case 'stopTimer':
      out.line(`MvTimers.stop(${expression(node.id, site)})`)
      break
    case 'sleep':
      if (node.moving) {
        const heeded = node.moving.filter(({ name }) => site.moved?.has(name)).map(motionOf)
        const heeding = heeded.length ? `, heeding: [${heeded.join(', ')}]` : ''
        out.line(`try await MvMotion.wait(${milliseconds(node.delay, site)}${heeding})`)
      } else out.line(`await MvTimers.sleep(${milliseconds(node.delay, site)})`)
      break
    case 'motion': {
      out.line('MvMotion.run(in: __mvMotions) {')
      out.indent(() => statements(node.body, out, site))
      const { ended } = node
      if (!ended) {
        out.line('}')
        break
      }
      const finished = ended.finished === undefined ? '_' : local(ended.finished, site)
      out.line(`} ended: { ${finished} in`)
      out.indent(() => statements(ended.body, out, binding(site, [ended.finished])))
      out.line('}')
      break
    }
    case 'animate': {
      const to = expression(node.to, site)
      out.line(`try await ${motionOf(node.target)}.move(to: ${to}, ${curve(node.curve, site)})`)
      break
    }
    case 'atOnce':
      out.line('try await MvMotion.atOnce([')
      out.indent(() => {
        for (const body of node.bodies) {
          out.line('{')
          out.indent(() => statements(body, out, site))
          out.line('},')
        }
      })
      out.line('])')
      break
    case 'still':
      for (const target of node.targets)
        if (site.moved?.has(target.name)) out.line(`${motionOf(target)}.still()`)
      break
    case 'throw':
      site.needs.add('error')
      out.line(`throw MvError(message: ${expression(node.message, site)})`)
      break
    case 'send':
      out.line(`try await MvFetch.send(${fetched(node, site)})`)
      break
    case 'emit': {
      const values = node.arguments.map((value) => expression(value, site))
      out.line(`${owned(handlerName(node.event), site)}(${values.join(', ')})`)
      break
    }
    case 'while':
      if (node.after) {
        out.block('repeat {', () => statements(node.body, out, site))
        out.line(`while ${expression(node.condition, site)}`)
      } else {
        const condition = expression(node.condition, { ...site, beforeBrace: true })
        out.block(`while ${condition} {`, () => statements(node.body, out, site))
      }
      break
    case 'jump':
      out.line(node.to)
      break
    case 'loop':
      out.block('do {', () => {
        statement(node.variable, out, site)
        const inside = binding(site, [node.variable.name])
        out.block(`while ${expression(node.condition, { ...inside, beforeBrace: true })} {`, () => {
          if (ir.continues(node.body)) {
            out.block('defer {', () => statement(node.step, out, inside))
            statements(node.body, out, inside)
            return
          }
          if (ir.loopBodyShadowsStep(node))
            out.block('do {', () => statements(node.body, out, inside))
          else statements(node.body, out, inside)
          statement(node.step, out, inside)
        })
      })
      break
    case 'if':
      branches(
        node,
        out,
        site,
        (nested) => (nested.kind === 'if' ? nested : undefined),
        (body) => statements(body, out, site),
      )
      break
    case 'return':
      out.line(node.value ? `return ${expression(node.value, site)}` : 'return')
      break
  }
}

/**
 * Each call starts in a task of its own on the main actor, which the others run beside while it
 * waits, and the results are waited for in order.
 */
function together(node: ir.Together, out: Writer, site: Site): void {
  const { line, column } = node.span.start
  const task = (position: number) => `mvTask${line}_${column}_${position}`
  node.tasks.forEach((work, position) =>
    out.block(`let ${task(position)} = _Concurrency.Task { [self] in`, () => {
      if (work.kind === 'let') out.line(`return ${expression(work.value, site)}`)
      else statement(work, out, site)
    }),
  )
  node.tasks.forEach((work, position) => {
    const value = `${ir.mayFail([work]) ? 'try ' : ''}await ${task(position)}.value`
    if (work.kind !== 'let') return out.line(value)
    const declared = `${work.mutable ? 'var' : 'let'} ${local(work.name, site)}`
    out.line(`${declared}: ${typeName(work.type)} = ${value}`)
  })
}

/** Whether Swift cannot tell the type of a value from how it is written: an array of nothing. */
function isUntyped(node: ir.Expression): boolean {
  if (node.kind === 'conditional') return isUntyped(node.then) && isUntyped(node.else)
  return node.kind === 'array' && node.elements.every(isUntyped)
}

/**
 * `catch` takes the message of what failed, and `finally` is deferred in a block around it all,
 * so that it runs last however the block is left.
 */
function attempt(node: ir.Attempt, out: Writer, site: Site): void {
  const tried = () => {
    const recover = node.recover
    if (!recover || !ir.mayFail(node.body)) return statements(node.body, out, site)
    out.line('do {')
    out.indent(() => statements(node.body, out, site))
    const caught = recover.error === undefined ? site : binding(site, [recover.error])
    out.line(recover.error === undefined ? '} catch {' : '} catch let __mvError {')
    out.indent(() => {
      if (recover.error !== undefined)
        out.line(`let ${local(recover.error, caught)} = __mvError.localizedDescription`)
      statements(recover.body, out, caught)
    })
    out.line('}')
  }
  if (!node.always) return tried()
  out.block('do {', () => {
    out.block('defer {', () => statements(node.always!, out, site))
    tried()
  })
}

/** A number of milliseconds as the timers take it, which is a Double. */
/** Where a component keeps a state that a motion moves. */
export function motionOf({ name }: { name: string }): string {
  return `__mvMotion_${name}`
}

const SIDES = { in: '.forward', out: '.backward', inOut: '.both' } as const

function curve(node: ir.Curve, site: Site): string {
  if (node.kind === 'spring') {
    const { stiffness, damping, mass, velocity = 0, clamped = false } = node
    return `.spring(stiffness: ${stiffness}, damping: ${damping}, mass: ${mass}, velocity: ${velocity}, clamped: ${clamped})`
  }
  const { shape, side } = node.easing
  const values =
    shape.kind === 'power'
      ? [shape.exponent]
      : shape.kind === 'back'
        ? [shape.overshoot]
        : shape.kind === 'elastic'
          ? [shape.bounciness]
          : shape.kind === 'bezier'
            ? [shape.x1, shape.y1, shape.x2, shape.y2]
            : []
  const drawn = `.${shape.kind}${values.length ? `(${values.join(', ')})` : ''}`
  const eased = side === 'in' ? `MvEasing(${drawn})` : `MvEasing(${drawn}, ${SIDES[side]})`
  return `.tween(${milliseconds(node.duration, site)}, ${eased})`
}

function milliseconds(delay: ir.Expression, site: Site): string {
  if (delay.type.kind !== 'integer' || delay.kind === 'literal') return expression(delay, site)
  return `Double(${expression(delay, site)})`
}
