import { AuthoredFile } from '@rafaelaugusto/mavis-compiler-typescript'
import ts from 'typescript'
import { NodeTypes, type ElementNode, type TemplateChildNode } from '@vue/compiler-dom'
import type { Sfc } from './sfc.js'
import { imported } from './route-adapters.js'

interface Edit {
  start: number
  end: number
  value: string
}

/** Expand a statically recognized native adapter before the Vue checker types the
 * setup and its template together. Keep diagnostics anchored to the authored SFC. */
export class NativeSetup {
  readonly source: ts.SourceFile
  readonly elements: ElementNode[] = []
  draft?: { key: string; ref: string; original: string }
  guard?: import('@rafaelaugusto/mavis-compiler-ir').Component['leaveGuard']
  index?: { key: string; field: string; ref: string; count: number }
  focus?: string
  formInputs?: { pattern: string; names: string[] }
  pageEvents?: { enter?: string; leave?: string }
  menu?: {
    preview: string
    prop: string
    source: string
    open: string
    width: number
    height: number
    link: string
  }
  preparation?: { handler: string; threshold: number; delay: number }
  readonly provides = new Set<string>()
  readonly needs = new Set<string>()
  readonly presentations: {
    path: string
    modal: import('@rafaelaugusto/mavis-compiler-ir').RouteModal
  }[] = []
  readonly modules = new Map<string, string>()
  private readonly edits: Edit[] = []
  private readonly offset: number
  constructor(
    private readonly file: AuthoredFile,
    path: string,
    sfc: Sfc,
  ) {
    this.offset = sfc.script!.start
    this.source = ts.createSourceFile(
      path,
      file.text.slice(this.offset, sfc.script!.end),
      ts.ScriptTarget.Latest,
      true,
    )
    const visit = (children: TemplateChildNode[]) => {
      for (const n of children)
        if (n.type === NodeTypes.ELEMENT) {
          this.elements.push(n)
          visit(n.children)
        }
    }
    visit(sfc.template.children)
  }
  replace(node: ts.Node, value = '') {
    this.edit(this.offset + node.getStart(), this.offset + node.end, value)
  }
  edit(start: number, end: number, value = '') {
    this.edits.push({ start, end, value })
  }
  add(statement: string) {
    this.edit(this.offset, this.offset, statement + '\n')
  }
  uses(local: string, module: string, name: string) {
    const ref = imported(this.source, local)
    return ref?.name === name && ref.module === module
  }
  get variables() {
    return this.source.statements.flatMap((s) =>
      ts.isVariableStatement(s) ? [...s.declarationList.declarations] : [],
    )
  }
  get functions() {
    return this.source.statements.filter(ts.isFunctionDeclaration)
  }
  get calls() {
    return this.source.statements.flatMap((s) =>
      ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) ? [s.expression] : [],
    )
  }
  directives(kind: string, name?: string) {
    return this.elements.flatMap((element) =>
      element.props.flatMap((p) =>
        p.type === NodeTypes.DIRECTIVE &&
        p.name === kind &&
        (!name || p.arg?.loc.source === name) &&
        p.exp
          ? [
              {
                element,
                p,
                value: p.exp.loc.source.trim(),
                start: p.loc.start.offset,
                end: p.loc.end.offset,
              },
            ]
          : [],
      ),
    )
  }
  finish() {
    const original = this.file
    if (!this.edits.length) return original
    let at = 0,
      text = ''
    const ranges: { from: number; to: number; at: number; end: number }[] = []
    for (const { start, end, value } of this.edits.sort(
      (a, b) => a.start - b.start || a.end - b.end,
    )) {
      if (start < at) continue
      text += original.text.slice(at, start)
      ranges.push({ from: text.length, to: text.length + value.length, at: start, end })
      text += value
      at = end
    }
    text += original.text.slice(at)
    function offset(i: number, last = false) {
      const range = ranges.findLast((r) => r.from <= i)
      if (!range) return i
      if (i < range.to) return last ? range.end : range.at
      return range.end + i - range.to
    }
    return new (class extends AuthoredFile {
      override span(start: number, end: number) {
        return original.span(offset(start), offset(end, true))
      }
    })(original.path, text)
  }
}
