import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import { at, refuse, type Site } from '../site.js'
import { trace } from '@getcortexlabs/mavis-compiler-ir'
import type { Writer } from '@getcortexlabs/mavis-compiler-ir'
import { statements } from './statement.js'
import { together } from './watcher.js'

/**
 * SwiftUI has no effect that finds out what it reads as it runs, so the effect is an `onChange`
 * of everything its body could read. Running more often than needed changes nothing as long as
 * the body neither changes what it reads nor raises an event, and both are refused.
 */
export function effect(node: ir.Effect, component: ir.Component, out: Writer, parent: Site): void {
  const site = at(parent, node.span)
  const { reads, own, unknown, raised } = trace(node.body, component)
  if (unknown) {
    refuse(site, 'unsupported-effect', `What this effect reads cannot be told ahead: ${unknown}`)
  } else if (raised !== undefined) {
    refuse(
      site,
      'unsupported-effect',
      `An effect that raises an event is not supported yet, and this one raises ${raised}: watch what it depends on`,
    )
  } else if (own) {
    refuse(
      site,
      'unsupported-effect',
      `An effect that changes what it reads is not supported yet, and this one changes ${own}`,
    )
  } else if (reads.length === 0) {
    refuse(site, 'unsupported-effect', 'An effect that reads nothing is not supported yet')
  }
  out.block(`.onChange(of: ${together(reads, site)}, initial: true) {`, () =>
    statements(node.body, out, site),
  )
}
