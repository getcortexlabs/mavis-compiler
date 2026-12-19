import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { ElementReader } from './reader.js'
import type { Room } from './room.js'

const ROW: Room = { width: 'room', height: 'content' }

export function form(element: ElementReader): ir.Form {
  const children = element.nodes().flatMap((child): ir.View[] => {
    if (child.kind !== 'element' || child.tag !== 'Section') {
      const view = element.place(child, ROW)
      return view ? [view] : []
    }
    const section = element.part(child, ROW)
    const title = section.string('title')
    const children = section.children(ROW)
    const style = section.box()
    section.finish()
    return title ? [{ kind: 'section', title, children, style, span: section.span }] : []
  })
  return { kind: 'form', children, style: element.box(), span: element.span }
}

export function progress(element: ElementReader): ir.Progress | undefined {
  const label = element.string('label', '')
  return label && { kind: 'progress', label, style: element.box(), span: element.span }
}
