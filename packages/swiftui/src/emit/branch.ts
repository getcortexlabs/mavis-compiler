import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, before, type Site } from '../site.js'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { expression } from './expression.js'

interface Branch<Node> {
  condition: ir.Expression
  then: Node[]
  else: Node[]
  span: ir.Span
}

/** What a condition with a transition is animated by: its condition, or those of its chain. */
export function shownBy(node: ir.When, site: Site): string {
  const conditions: string[] = []
  for (let branch: ir.When | undefined = node; branch;) {
    conditions.push(expression(branch.condition, at(site, branch.span)))
    const only: ir.View | undefined = branch.else[0]
    branch = only?.kind === 'when' && branch.else.length === 1 ? only : undefined
  }
  return conditions.length === 1 ? conditions[0]! : `[${conditions.join(', ')}]`
}

/** Writes `if`, with an `else` that holds nothing but another branch as `else if`. */
export function branches<Node>(
  first: Branch<Node>,
  out: Writer,
  site: Site,
  asBranch: (node: Node) => Branch<Node> | undefined,
  body: (nodes: Node[]) => void,
): void {
  out.line(`if ${expression(first.condition, before(site, true))} {`)
  for (let branch = first; ;) {
    out.indent(() => body(branch.then))
    const [only] = branch.else
    const next = only && branch.else.length === 1 ? asBranch(only) : undefined
    if (!next) {
      if (branch.else.length > 0) {
        out.line('} else {')
        out.indent(() => body(branch.else))
      }
      out.line('}')
      return
    }
    out.line(`} else if ${expression(next.condition, before(at(site, next.span), true))} {`)
    branch = next
  }
}
